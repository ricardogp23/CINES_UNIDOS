from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.cache import catalog_cache, dashboard_cache
from app.models.enums import CategoriaProducto, EstadoIncidencia
from app.models.inventario import Producto
from app.models.operaciones import Cine, Incidencia, Sala
from app.models.personal import Empleado
from app.models.pos import FuncionVista, RegistroVentaPOS


def test_resumen_dashboard_consolidado_y_cache(
    client: TestClient,
    db_session: Session,
    cine_base: Cine,
    sala_base: Sala,
    empleado_gerente: Empleado,
) -> None:
    """Valida que /v1/resumen/dashboard consolida los 10 orígenes en SQL GROUP BY y cachea/invalida."""
    ahora_utc = datetime.now(timezone.utc).replace(minute=15, second=0, microsecond=0)
    hoy_vet = (ahora_utc - timedelta(hours=4)).date()

    # Sembrar 2 funciones en formatos oficiales VE
    db_session.add_all(
        [
            FuncionVista(
                vista_session_id="RES-001",
                cine_id=cine_base.id,
                sala_id=sala_base.id,
                pelicula_titulo="Misión Imposible: Sentencia Final",
                formato="4DX",
                idioma="SUB",
                inicio_utc=ahora_utc,
                fin_utc=ahora_utc + timedelta(hours=2),
                capacidad_sala=100,
                boletos_vendidos=80,
                recaudacion_usd=Decimal("960.00"),
                recaudacion_bs=Decimal("0.00"),
                estado="programada",
            ),
            FuncionVista(
                vista_session_id="RES-002",
                cine_id=cine_base.id,
                sala_id=sala_base.id,
                pelicula_titulo="Avatar: Fuego y Ceniza",
                formato="2D",
                idioma="DOB",
                inicio_utc=ahora_utc - timedelta(days=1),
                fin_utc=ahora_utc - timedelta(days=1) + timedelta(hours=2),
                capacidad_sala=100,
                boletos_vendidos=60,
                recaudacion_usd=Decimal("360.00"),
                recaudacion_bs=Decimal("0.00"),
                estado="programada",
            ),
        ]
    )

    # Venta de caramelería POS
    db_session.add(
        RegistroVentaPOS(
            external_id="POS-RES-001",
            fecha=ahora_utc,
            monto=Decimal("240.00"),
            producto_sku="SKU-COTUFA",
            cine_id=cine_base.id,
            cantidad=15,
            tipo_transaccion="venta",
        )
    )

    # Producto bajo stock + incidencia abierta
    db_session.add(
        Producto(
            cine_id=cine_base.id,
            nombre="Cotufa Grande",
            precio=Decimal("8.00"),
            stock_actual=2,
            stock_minimo=10,
            categoria=CategoriaProducto.COTUFAS,
        )
    )
    db_session.add(
        Incidencia(
            sala_id=sala_base.id,
            empleado_reporta_id=empleado_gerente.id,
            asunto="Aire acondicionado sala",
            descripcion="Baja temperatura en sala 1",
            prioridad="media",
            estado=EstadoIncidencia.ABIERTA,
        )
    )
    db_session.commit()

    f_desde = (hoy_vet - timedelta(days=6)).isoformat()
    f_hasta = hoy_vet.isoformat()

    # 1. Cold call -> agrega todo en SQL y llena cache
    r1 = client.get(f"/v1/resumen/dashboard?fecha_desde={f_desde}&fecha_hasta={f_hasta}")
    assert r1.status_code == 200, r1.text
    data = r1.json()

    kpis = data["kpis"]
    assert Decimal(str(kpis["taquilla_usd"])) == Decimal("1320.00")
    assert Decimal(str(kpis["barra_usd"])) == Decimal("240.00")
    assert Decimal(str(kpis["ventas_totales_usd"])) == Decimal("1560.00")
    assert kpis["boletos_vendidos"] == 140
    assert kpis["funciones_hoy"] == 1
    assert kpis["incidencias_abiertas"] == 1
    assert kpis["bajo_stock_count"] == 1
    assert kpis["salas_totales"] == 1
    assert kpis["salas_operativas"] == 0
    assert kpis["pelicula_lider"] == "Misión Imposible: Sentencia Final"
    assert len(data["ranking_complejos"]) == 1
    assert len(data["ranking_peliculas"]) == 2
    assert {f["formato"] for f in data["ranking_formatos"]} == {"4DX", "2D"}
    assert len(data["horarios_taquilla"]) >= 13
    assert len(data["dias_taquilla"]) == 7

    # 2. Warm call -> debe servirse desde dashboard_cache
    assert dashboard_cache.size >= 1
    assert catalog_cache.size >= 1
    r2 = client.get(f"/v1/resumen/dashboard?fecha_desde={f_desde}&fecha_hasta={f_hasta}")
    assert r2.status_code == 200
    assert r2.json()["kpis"]["ventas_totales_usd"] == data["kpis"]["ventas_totales_usd"]

    # 3. Mutación POST -> AuditLogASGIMiddleware invalida dashboard_cache automáticamente
    r_mut = client.post(
        "/v1/incidencias",
        json={
            "sala_id": sala_base.id,
            "empleado_reporta_id": empleado_gerente.id,
            "asunto": "Falla sonido",
            "descripcion": "Canal izquierdo mudo",
            "prioridad": "alta",
        },
    )
    assert r_mut.status_code in (200, 201), r_mut.text

    r3 = client.get(f"/v1/resumen/dashboard?fecha_desde={f_desde}&fecha_hasta={f_hasta}")
    assert r3.status_code == 200
    assert r3.json()["kpis"]["incidencias_abiertas"] == 2
