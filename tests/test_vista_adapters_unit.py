from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import pytest
from sqlalchemy.exc import OperationalError

from app.core.config import Settings
from app.integration.vista.api_adapter import VistaApiAdapter
from app.integration.vista.base import VentaCruda, VistaConfigError, VistaFetchError, VistaSource
from app.integration.vista.csv_adapter import VistaCsvAdapter
from app.integration.vista.db_adapter import VistaDbAdapter
from app.integration.vista.sync_service import VistaSyncService, build_vista_adapter
from app.schemas.pos import IngestaPOSRequest, IngestaPOSResponse

SINCE = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
UNTIL = datetime(2026, 12, 1, 23, 59, tzinfo=timezone.utc)


# --- 1. VistaCsvAdapter ---


def test_csv_adapter_lee_ventas_y_archiva_en_processed(tmp_path: Path) -> None:
    csv_file = tmp_path / "ventas.csv"
    csv_file.write_text(
        "external_id,fecha,monto,producto_sku,cine_id\n"
        "CSV-001,2026-12-01T10:00:00Z,12.50,COT-GDE,1\n"
        "CSV-002,2026-12-01T11:30:00Z,5.00,BEB-MED,1\n",
        encoding="utf-8",
    )
    processed_dir = tmp_path / "processed"

    adapter = VistaCsvAdapter(csv_path=csv_file, processed_dir=processed_dir)
    ventas = adapter.fetch_sales(SINCE, UNTIL)

    assert len(ventas) == 2
    assert ventas[0].external_id == "CSV-001"
    assert ventas[0].monto == Decimal("12.50")
    assert not csv_file.exists()
    archived = list(processed_dir.glob("ventas_*.csv"))
    assert len(archived) == 1


def test_csv_adapter_rechaza_duplicados_en_mismo_archivo(tmp_path: Path) -> None:
    csv_file = tmp_path / "duplicados.csv"
    csv_file.write_text(
        "external_id,fecha,monto,producto_sku,cine_id\n"
        "CSV-DUP,2026-12-01T10:00:00Z,12.50,COT-GDE,1\n"
        "CSV-DUP,2026-12-01T10:05:00Z,12.50,COT-GDE,1\n",
        encoding="utf-8",
    )

    adapter = VistaCsvAdapter(csv_path=csv_file)
    with pytest.raises(VistaFetchError, match="Duplicado detectado"):
        adapter.fetch_sales(SINCE, UNTIL)
    assert csv_file.exists()


def test_csv_adapter_sin_ruta_lanza_config_error() -> None:
    with pytest.raises(VistaConfigError, match="VISTA_CSV_PATH"):
        VistaCsvAdapter(csv_path="")


# --- 2. VistaDbAdapter ---


def test_db_adapter_ejecuta_query_solo_lectura_mockeada() -> None:
    fake_rows = [
        {
            "external_id": "DB-100",
            "fecha": datetime(2026, 12, 1, 14, 0, tzinfo=timezone.utc),
            "monto": Decimal("18.00"),
            "producto_sku": "COMBO-1",
            "cine_id": 1,
        }
    ]
    mock_result = MagicMock()
    mock_result.mappings.return_value.all.return_value = fake_rows

    mock_conn = MagicMock()
    mock_conn.execute.return_value = mock_result

    mock_ctx = MagicMock()
    mock_ctx.__enter__.return_value = mock_conn
    mock_ctx.__exit__.return_value = False

    mock_engine = MagicMock()
    mock_engine.connect.return_value.execution_options.return_value = mock_ctx

    adapter = VistaDbAdapter(
        host="localhost",
        port=5432,
        database="vista",
        user="ro_user",
        password="secret",
        query="SELECT external_id, fecha, monto, producto_sku, cine_id FROM vista_sales",
        engine=mock_engine,
    )
    ventas = adapter.fetch_sales(SINCE, UNTIL)

    assert len(ventas) == 1
    assert ventas[0].external_id == "DB-100"
    mock_engine.connect.return_value.execution_options.assert_called_once_with(
        postgresql_readonly=True
    )


def test_db_adapter_rechaza_query_de_escritura() -> None:
    with pytest.raises(VistaConfigError, match="solo lectura"):
        VistaDbAdapter(
            host="localhost",
            port=5432,
            database="vista",
            user="ro_user",
            password="secret",
            query="DELETE FROM vista_sales",
        )


def test_db_adapter_error_sql_lanza_vista_fetch_error() -> None:
    mock_conn = MagicMock()
    mock_conn.execute.side_effect = OperationalError("SELECT 1", {}, Exception("conn lost"))

    mock_ctx = MagicMock()
    mock_ctx.__enter__.return_value = mock_conn
    mock_ctx.__exit__.return_value = False

    mock_engine = MagicMock()
    mock_engine.connect.return_value.execution_options.return_value = mock_ctx

    adapter = VistaDbAdapter(
        host="localhost",
        port=5432,
        database="vista",
        user="ro_user",
        password="secret",
        query="SELECT * FROM vista_sales",
        engine=mock_engine,
    )
    with pytest.raises(VistaFetchError, match="Error consultando BD VISTA"):
        adapter.fetch_sales(SINCE, UNTIL)


# --- 3. VistaApiAdapter ---


def test_api_adapter_reintenta_con_backoff_ante_500_y_recupera() -> None:
    attempts = {"count": 0}
    sleeps: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        assert request.headers["Authorization"] == "Bearer secret-token"
        if attempts["count"] < 3:
            return httpx.Response(500, json={"error": "temporary"})
        return httpx.Response(
            200,
            json=[
                {
                    "external_id": "API-777",
                    "fecha": "2026-12-01T15:00:00Z",
                    "monto": "9.75",
                    "producto_sku": "COT-MED",
                    "cine_id": 1,
                }
            ],
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    adapter = VistaApiAdapter(
        api_url="https://vista.mock/sales",
        auth_type="bearer",
        token="secret-token",
        max_retries=3,
        client=client,
        sleep_fn=sleeps.append,
    )

    ventas = adapter.fetch_sales(SINCE, UNTIL)
    assert len(ventas) == 1
    assert ventas[0].external_id == "API-777"
    assert attempts["count"] == 3
    assert sleeps == [1.0, 2.0]


def test_api_adapter_401_falla_sin_reintentar() -> None:
    attempts = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        assert request.headers["X-API-Key"] == "bad-key"
        return httpx.Response(401, json={"detail": "unauthorized"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    adapter = VistaApiAdapter(
        api_url="https://vista.mock/sales",
        auth_type="api_key",
        token="bad-key",
        max_retries=3,
        client=client,
        sleep_fn=lambda _: None,
    )

    with pytest.raises(VistaFetchError, match="HTTP 401"):
        adapter.fetch_sales(SINCE, UNTIL)
    assert attempts["count"] == 1


# --- 4. VistaSyncService y Factory ---


class _FakeVistaSource(VistaSource):
    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        return [
            VentaCruda(
                external_id="SYNC-01",
                fecha=datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc),
                monto=Decimal("15.00"),
                producto_sku="COMBO-DUO",
                cine_id=1,
            )
        ]


def test_sync_service_orquesta_adapter_e_ingesta_sin_http() -> None:
    mock_ingesta = MagicMock()
    mock_ingesta.procesar_ingesta.return_value = IngestaPOSResponse(
        insertados=1, duplicados=0, errores=0
    )

    service = VistaSyncService(
        ingesta_service=mock_ingesta,
        adapter=_FakeVistaSource(),
    )
    resumen = service.sync(SINCE, UNTIL)

    assert resumen == IngestaPOSResponse(insertados=1, duplicados=0, errores=0)
    mock_ingesta.procesar_ingesta.assert_called_once()
    arg = mock_ingesta.procesar_ingesta.call_args[0][0]
    assert isinstance(arg, IngestaPOSRequest)
    assert len(arg.root) == 1
    assert arg.root[0].external_id == "SYNC-01"


def test_build_vista_adapter_sin_source_lanza_error_claro() -> None:
    cfg = Settings(vista_source="")
    with pytest.raises(VistaConfigError, match="VISTA_SOURCE"):
        build_vista_adapter(cfg)
