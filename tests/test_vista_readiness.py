from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import settings
from app.integration.vista.base import VistaConfigError
from app.integration.vista.connect_adapter import VistaConnectAdapter
from app.integration.vista.db_adapter import VistaDbAdapter
from app.models.enums import CategoriaProducto, TipoAlmacen
from app.models.inventario import Almacen, Producto, StockAlmacen
from app.models.operaciones import Cine, Incidencia, Sala
from app.models.personal import Empleado


def _seed_almacenes_base(db: Session, cine: Cine) -> dict[str, Almacen]:
    almacenes: dict[str, Almacen] = {}
    specs = [
        ("VIR-PROVEEDOR", "Proveedores", TipoAlmacen.VIRTUAL, True, False, None),
        ("VIR-POS", "Ventas POS", TipoAlmacen.VIRTUAL, True, False, None),
        ("VIR-MERMA", "Mermas", TipoAlmacen.VIRTUAL, True, False, None),
        ("VIR-CONSUMO", "Consumo Interno", TipoAlmacen.VIRTUAL, True, False, None),
        ("VIR-AJUSTE", "Ajustes Físicos", TipoAlmacen.VIRTUAL, True, False, None),
        ("TRN-CIRCUITO", "Tránsito Circuito", TipoAlmacen.TRANSITO, False, True, None),
        (f"DEP-{cine.id}", f"Depósito Principal — {cine.nombre}", TipoAlmacen.DEPOSITO, False, False, cine.id),
        (f"CAR-{cine.id}", f"Barra Caramelería — {cine.nombre}", TipoAlmacen.CARAMELERIA, False, False, cine.id),
        (f"FRI-{cine.id}", f"Cuarto Frío — {cine.nombre}", TipoAlmacen.CUARTO_FRIO, False, False, cine.id),
    ]
    for cod, nom, tipo, virt, trn, cid in specs:
        alm = Almacen(
            cine_id=cid,
            codigo=cod,
            nombre=nom,
            tipo=tipo,
            es_virtual=virt,
            es_transito=trn,
            activo=True,
        )
        db.add(alm)
        almacenes[cod] = alm
    db.commit()
    for alm in almacenes.values():
        db.refresh(alm)
    return almacenes


def test_vista_connect_adapter_parses_sales_sessions_and_items() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("connectApiToken") == "secret-connect-tok"
        assert request.headers.get("tenantId") == "cines-unidos-ve"
        assert request.headers.get("correlationId")

        if request.url.path.endswith("/concessions/sales"):
            return httpx.Response(
                200,
                json={
                    "orders": [
                        {
                            "TransactionId": "TX-9001",
                            "TransactionTime": "2026-12-19T18:30:00Z",
                            "CinemaId": "CU-01",
                            "ItemId": "VST-CMB-01",
                            "Quantity": 2,
                            "PriceInCents": 1850,
                            "CurrencyCode": "USD",
                            "OrderId": "ORD-771",
                        }
                    ]
                },
            )
        if request.url.path.endswith("/sessions"):
            return httpx.Response(
                200,
                json={
                    "sessions": [
                        {
                            "ID": "SESS-101",
                            "CinemaId": "CU-01",
                            "ScreenNumber": "4",
                            "FilmId": "F-AVTR3",
                            "FilmTitle": "Avatar 3",
                            "FormatCode": "Infinity Vision",
                            "Showtime": "2026-12-19T20:00:00Z",
                            "TotalSeats": 200,
                            "SeatsAvailable": 50,
                            "BoxOfficeInCents": 97500,
                        }
                    ]
                },
            )
        if request.url.path.endswith("/concessions/items"):
            return httpx.Response(
                200,
                json={
                    "ConcessionItems": [
                        {
                            "Id": "VST-CMB-01",
                            "Description": "Combo Pareja",
                            "PriceInCents": 925,
                            "IsPackage": True,
                            "CinemaId": "CU-01",
                        }
                    ]
                },
            )
        return httpx.Response(404)

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    adapter = VistaConnectAdapter(
        base_url="https://vista.cinesunidos.internal/api",
        connect_token="secret-connect-tok",
        tenant_id="cines-unidos-ve",
        cinema_code_to_id={"CU-01": 7},
        client=mock_client,
    )

    since = datetime(2026, 12, 19, 0, 0, tzinfo=timezone.utc)
    until = datetime(2026, 12, 19, 23, 59, tzinfo=timezone.utc)

    sales = adapter.fetch_sales(since, until)
    assert len(sales) == 1
    assert sales[0].external_id == "TX-9001"
    assert sales[0].cine_id == 7
    assert sales[0].cantidad == 2
    assert sales[0].monto == Decimal("18.50")
    assert sales[0].vista_order_id == "ORD-771"

    sessions = adapter.fetch_sessions(since, until)
    assert len(sessions) == 1
    assert sessions[0].vista_session_id == "SESS-101"
    assert sessions[0].boletos_vendidos == 150
    assert sessions[0].recaudacion_usd == Decimal("975.00")

    items = adapter.fetch_concession_items()
    assert len(items) == 1
    assert items[0].es_combo is True
    assert items[0].precio_usd == Decimal("9.25")


def test_vista_db_adapter_mssql_dialect_and_readonly_guard() -> None:
    with pytest.raises(VistaConfigError):
        VistaDbAdapter(
            host="sql.cinesunidos.local",
            port=1433,
            database="VISTAHO",
            user="ro_user",
            password="secret",
            query="EXEC dbo.sp_delete_sales",
            dialect="mssql_pyodbc",
        )

    with pytest.raises(VistaConfigError):
        VistaDbAdapter(
            host="sql.cinesunidos.local",
            port=1433,
            database="VISTAHO",
            user="ro_user",
            password="secret",
            query="SELECT 1",
            dialect="oracle_invalid",
        )


def test_pos_erp_bom_conciliation_and_discrepancies(
    client: TestClient,
    db_session: Session,
    cine_base: Cine,
) -> None:
    almacenes = _seed_almacenes_base(db_session, cine_base)

    # Crear combo + 2 insumos (Cotufa en CAR y Bebida en FRI)
    combo = Producto(
        cine_id=cine_base.id,
        nombre="Combo Pareja",
        categoria=CategoriaProducto.COMBO,
        precio=Decimal("12.00"),
        stock_actual=0,
        stock_minimo=0,
        vista_item_code="VST-CMB-01",
        es_combo=True,
    )
    cotufa = Producto(
        cine_id=cine_base.id,
        nombre="Cotufa Grande",
        categoria=CategoriaProducto.COTUFAS,
        precio=Decimal("5.00"),
        stock_actual=20,
        stock_minimo=5,
        vista_item_code="VST-COT-01",
    )
    bebida = Producto(
        cine_id=cine_base.id,
        nombre="Bebida 32oz",
        categoria=CategoriaProducto.BEBIDA,
        precio=Decimal("3.00"),
        stock_actual=20,
        stock_minimo=5,
        vista_item_code="VST-BEB-01",
    )
    db_session.add_all([combo, cotufa, bebida])
    db_session.commit()
    for p in (combo, cotufa, bebida):
        db_session.refresh(p)

    # Cargar existencias reales en CAR y FRI
    db_session.add_all(
        [
            StockAlmacen(
                almacen_id=almacenes[f"CAR-{cine_base.id}"].id,
                producto_id=cotufa.id,
                lote="GENERAL",
                cantidad_disponible=10,
                costo_promedio_usd=Decimal("1.5000"),
            ),
            StockAlmacen(
                almacen_id=almacenes[f"FRI-{cine_base.id}"].id,
                producto_id=bebida.id,
                lote="GENERAL",
                cantidad_disponible=10,
                costo_promedio_usd=Decimal("0.8000"),
            ),
        ]
    )
    db_session.commit()

    # Registrar BOM vía API: 1 Combo = 1 Cotufa (CAR) + 2 Bebidas (FRI)
    r1 = client.post(
        "/v1/vista/recetas",
        json={
            "producto_padre_id": combo.id,
            "producto_insumo_id": cotufa.id,
            "cantidad_insumo": 1,
            "almacen_origen_tipo": "carameleria",
        },
    )
    assert r1.status_code == 201
    r2 = client.post(
        "/v1/vista/recetas",
        json={
            "producto_padre_id": combo.id,
            "producto_insumo_id": bebida.id,
            "cantidad_insumo": 2,
            "almacen_origen_tipo": "cuarto_frio",
        },
    )
    assert r2.status_code == 201

    # Ingestar 3 registros: 1 combo válido (qty=2 -> rebaja 2 cotufas de CAR y 4 bebidas de FRI),
    # 1 SKU sin homologar (discrepancia) y 1 venta que excede stock (discrepancia)
    now_iso = datetime.now(timezone.utc).isoformat()
    ing = client.post(
        "/v1/integracion/pos/ingesta",
        json=[
            {
                "external_id": "V-BOM-1",
                "fecha": now_iso,
                "monto": "24.00",
                "producto_sku": "VST-CMB-01",
                "cine_id": cine_base.id,
                "cantidad": 2,
                "vista_order_id": "ORD-100",
            },
            {
                "external_id": "V-UNMAPPED-2",
                "fecha": now_iso,
                "monto": "5.00",
                "producto_sku": "SKU-NO-EXISTE",
                "cine_id": cine_base.id,
                "cantidad": 1,
            },
            {
                "external_id": "V-NOSTOCK-3",
                "fecha": now_iso,
                "monto": "100.00",
                "producto_sku": "VST-COT-01",
                "cine_id": cine_base.id,
                "cantidad": 50,
            },
        ],
    )
    assert ing.status_code == 200
    assert ing.json()["insertados"] == 3

    # Procesar hacia ERP (Doc 261)
    proc = client.post("/v1/integracion/pos/procesar-erp", json={"cine_id": cine_base.id})
    assert proc.status_code == 200
    body = proc.json()
    assert body["evaluados"] == 3
    assert body["aplicados"] == 1
    assert body["discrepancias"] == 2
    assert body["documentos_generados"] == 2  # 1 Doc 261 en CAR y 1 Doc 261 en FRI

    # Verificar saldos exactos tras explosión BOM: Cotufa 10-2=8, Bebida 10-4=6
    db_session.expire_all()
    stock_cot = (
        db_session.query(StockAlmacen)
        .filter_by(almacen_id=almacenes[f"CAR-{cine_base.id}"].id, producto_id=cotufa.id)
        .one()
    )
    stock_beb = (
        db_session.query(StockAlmacen)
        .filter_by(almacen_id=almacenes[f"FRI-{cine_base.id}"].id, producto_id=bebida.id)
        .one()
    )
    assert stock_cot.cantidad_disponible == 8
    assert stock_beb.cantidad_disponible == 6

    # Verificar bandeja /pendientes
    pend = client.get("/v1/integracion/pos/pendientes")
    assert pend.status_code == 200
    assert pend.json()["aplicados"] == 1
    assert pend.json()["discrepancias"] == 2


def test_vista_funciones_cmms_cross_alert_and_taquilla_sph(
    client: TestClient,
    raw_client: TestClient,
    db_session: Session,
    cine_base: Cine,
    sala_base: Sala,
    empleado_gerente: Empleado,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cine_base.codigo_externo = "CU-01"
    sala_base.vista_screen_number = "1"
    db_session.commit()

    # Crear incidencia CMMS abierta en sala_base
    inc = Incidencia(
        sala_id=sala_base.id,
        empleado_reporta_id=empleado_gerente.id,
        asunto="Falla lámpara proyector Barco",
        prioridad="alta",
        descripcion="Lámpara con parpadeo previo a función estelar",
        estado="abierta",
    )
    db_session.add(inc)
    db_session.commit()

    # Probar seguridad del endpoint /push (401 sin secreto)
    monkeypatch.setattr(settings, "cron_secret", "super-secret-agent-key")
    unauth = raw_client.post("/v1/integracion/pos/push", json={"ventas": [], "funciones": [], "taquilla": []})
    assert unauth.status_code == 401

    now = datetime.now(timezone.utc)
    push_resp = raw_client.post(
        "/v1/integracion/pos/push",
        headers={"X-Cron-Secret": "super-secret-agent-key"},
        json={
            "procesar_erp": False,
            "ventas": [],
            "funciones": [
                {
                    "vista_session_id": "SESS-TEST-01",
                    "vista_cinema_code": "CU-01",
                    "vista_screen_number": "1",
                    "vista_film_code": "F-DUNE3",
                    "pelicula_titulo": "Duna: Mesías",
                    "formato": "Infinity Vision",
                    "idioma": "SUB",
                    "inicio_utc": now.isoformat(),
                    "capacidad_sala": 200,
                    "boletos_vendidos": 160,
                    "recaudacion_usd": "1040.00",
                }
            ],
            "taquilla": [
                {
                    "vista_cinema_code": "CU-01",
                    "fecha": now.date().isoformat(),
                    "funciones_programadas": 1,
                    "boletos_vendidos": 160,
                    "capacidad_total": 200,
                    "recaudacion_taquilla_usd": "1040.00",
                    "ventas_carameleria_usd": "640.00",
                    "transacciones_carameleria": 80,
                }
            ],
        },
    )
    assert push_resp.status_code == 200
    assert push_resp.json()["funciones"]["insertadas"] == 1
    assert push_resp.json()["taquilla_actualizadas"] == 1

    # Validar cruce CMMS en /v1/vista/funciones
    funcs = client.get("/v1/vista/funciones")
    assert funcs.status_code == 200
    rows = funcs.json()
    assert len(rows) == 1
    assert rows[0]["tiene_incidencia_activa"] is True
    assert rows[0]["incidencias_activas_count"] == 1
    assert "Falla lámpara proyector Barco" in rows[0]["incidencia_alerta"]

    # Validar KPIs de Taquilla: SPH = 640 / 160 = 4.0000 USD, Strike Rate = 80 / 160 = 50.00%
    kpi = client.get("/v1/vista/taquilla-kpi")
    assert kpi.status_code == 200
    data = kpi.json()
    assert data["total_boletos"] == 160
    assert Decimal(str(data["sph_circuito_usd"])) == Decimal("4.0000")
    assert Decimal(str(data["strike_rate_circuito_pct"])) == Decimal("50.00")
