from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, settings as default_settings
from app.integration.vista.api_adapter import VistaApiAdapter
from app.integration.vista.base import (
    VistaConfigError,
    VistaSource,
    parse_vista_datetime,
)
from app.integration.vista.connect_adapter import VistaConnectAdapter
from app.integration.vista.csv_adapter import VistaCsvAdapter
from app.integration.vista.db_adapter import VistaDbAdapter
from app.models.operaciones import Cine
from app.schemas.pos import IngestaPOSRequest, IngestaPOSResponse, RegistroVentaPOSCreate
from app.services.ingesta_pos_service import IngestaPOSService


def build_vista_adapter(
    cfg: Settings | None = None,
    *,
    cinema_code_to_id: dict[str, int] | None = None,
) -> VistaSource:
    """Instancia el adapter VISTA configurado vía VISTA_SOURCE (csv | db | api | connect)."""
    active = cfg or default_settings
    source = active.vista_source.strip().lower()

    if not source:
        raise VistaConfigError(
            "VISTA_SOURCE no está configurado en .env. Defina VISTA_SOURCE=csv|db|api|connect."
        )

    if source == "csv":
        return VistaCsvAdapter(
            csv_path=active.vista_csv_path,
            processed_dir=active.vista_csv_processed_dir or None,
        )

    if source == "db":
        return VistaDbAdapter(
            host=active.vista_db_host,
            port=active.vista_db_port,
            database=active.vista_db_name,
            user=active.vista_db_user,
            password=active.vista_db_password,
            query=active.vista_db_query,
            dialect=active.vista_db_dialect,
            odbc_driver=active.vista_db_odbc_driver,
        )

    if source == "api":
        return VistaApiAdapter(
            api_url=active.vista_api_url,
            auth_type=active.vista_api_auth_type,
            token=active.vista_api_token,
            api_key_header=active.vista_api_key_header,
            timeout_seconds=active.vista_api_timeout_seconds,
        )

    if source == "connect":
        return VistaConnectAdapter(
            base_url=active.vista_connect_base_url,
            connect_token=active.vista_connect_token,
            tenant_id=active.vista_connect_tenant_id,
            cinema_code_to_id=cinema_code_to_id,
            timeout_seconds=active.vista_connect_timeout_seconds,
        )

    raise VistaConfigError(
        f"VISTA_SOURCE inválido: '{source}'. Valores soportados: csv, db, api, connect."
    )


class VistaSyncService:
    """Orquestador que extrae ventas desde el adapter VISTA y alimenta IngestaPOSService."""

    def __init__(
        self,
        *,
        ingesta_service: IngestaPOSService,
        adapter: VistaSource | None = None,
        cfg: Settings | None = None,
        db: Session | None = None,
    ) -> None:
        self._ingesta_service = ingesta_service
        self._adapter = adapter
        self._cfg = cfg or default_settings
        self._db = db

    @classmethod
    def from_session(cls, db: Session, cfg: Settings | None = None) -> VistaSyncService:
        return cls(
            ingesta_service=IngestaPOSService.from_session(db),
            cfg=cfg,
            db=db,
        )

    def _build_cinema_map(self) -> dict[str, int]:
        if self._db is None:
            return {}
        rows = self._db.execute(
            select(Cine.codigo_externo, Cine.id).where(Cine.codigo_externo.is_not(None))
        ).all()
        return {str(code).strip().upper(): int(cid) for code, cid in rows if code}

    def sync(self, since: datetime, until: datetime) -> IngestaPOSResponse:
        since_utc = parse_vista_datetime(since)
        until_utc = parse_vista_datetime(until)
        if until_utc < since_utc:
            raise VistaConfigError("El parámetro 'until' debe ser mayor o igual a 'since'.")

        adapter = self._adapter or build_vista_adapter(
            self._cfg,
            cinema_code_to_id=self._build_cinema_map(),
        )
        ventas = adapter.fetch_sales(since_utc, until_utc)

        registros = [
            RegistroVentaPOSCreate(
                external_id=v.external_id,
                fecha=v.fecha,
                monto=v.monto,
                producto_sku=v.producto_sku,
                cine_id=v.cine_id,
                cantidad=v.cantidad,
                moneda=v.moneda,
                tipo_transaccion="anulacion" if v.tipo_transaccion == "anulacion" else "venta",
                vista_order_id=v.vista_order_id,
            )
            for v in ventas
        ]
        payload = IngestaPOSRequest(registros)
        return self._ingesta_service.procesar_ingesta(payload)
