from __future__ import annotations

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.enums import CategoriaProducto
from app.models.inventario import Producto
from app.models.operaciones import Cine, Sala


def test_facturacion_taquilla_carameleria_peliculas_y_pdf(
    client: TestClient,
    db_session: Session,
    cine_base: Cine,
    sala_base: Sala,
) -> None:
    # Sembrar 2 productos para que demo-semana genere también ventas POS de Caramelería
    db_session.add_all(
        [
            Producto(
                cine_id=cine_base.id,
                nombre="Combo Cotufa Grande",
                categoria=CategoriaProducto.COMBO,
                precio=Decimal("11.60"),
                stock_actual=100,
                stock_minimo=10,
                vista_item_code="VST-CMB-99",
                es_combo=True,
            ),
            Producto(
                cine_id=cine_base.id,
                nombre="Bebida Grande 32oz",
                categoria=CategoriaProducto.BEBIDA,
                precio=Decimal("3.48"),
                stock_actual=100,
                stock_minimo=10,
                vista_item_code="VST-BEB-99",
            ),
        ]
    )
    db_session.commit()

    # 1. Poblar semana demo (7 días L-D)
    demo = client.post("/v1/facturacion/demo-semana")
    assert demo.status_code == 200
    demo_body = demo.json()
    assert demo_body["dias_generados"] == 7
    assert demo_body["funciones_insertadas"] > 0
    assert demo_body["ventas_carameleria_insertadas"] > 0

    f_desde = demo_body["fecha_desde"]
    f_hasta = demo_body["fecha_hasta"]

    # 2. Facturación Taquilla + verificación matemática IVA 16% + 7 días L-D
    taq = client.get(f"/v1/facturacion/taquilla?fecha_desde={f_desde}&fecha_hasta={f_hasta}")
    assert taq.status_code == 200
    t_data = taq.json()
    ins = t_data["insights"]
    base_u = Decimal(str(ins["base_sin_iva_usd"]))
    iva_u = Decimal(str(ins["iva_usd"]))
    tot_u = Decimal(str(ins["total_con_iva_usd"]))
    assert tot_u > Decimal("0.00")
    assert base_u + iva_u == tot_u
    assert len(t_data["por_dia_semana"]) == 7
    assert [d["letra"] for d in t_data["por_dia_semana"]] == ["L", "M", "M", "J", "V", "S", "D"]
    assert any(d["es_pico"] for d in t_data["por_dia_semana"])
    assert len(t_data["por_horario"]) >= 13
    assert len(t_data["por_tienda"]) == 1

    # 3. Facturación Caramelería + top productos
    car = client.get(f"/v1/facturacion/carameleria?fecha_desde={f_desde}&fecha_hasta={f_hasta}")
    assert car.status_code == 200
    c_data = car.json()
    assert Decimal(str(c_data["insights"]["total_con_iva_usd"])) > Decimal("0.00")
    assert len(c_data["por_dia_semana"]) == 7
    assert len(c_data["top_productos"]) >= 1

    # 4. Taquilla por Película
    pel = client.get(f"/v1/facturacion/peliculas?fecha_desde={f_desde}&fecha_hasta={f_hasta}")
    assert pel.status_code == 200
    p_data = pel.json()
    assert p_data["total_peliculas"] >= 1
    assert p_data["pelicula_lider"] is not None

    # 5. Descarga de PDFs (taquilla, carameleria, peliculas, consolidado y resumen_ejecutivo)
    for vista in ("taquilla", "carameleria", "peliculas", "consolidado", "resumen_ejecutivo"):
        pdf_resp = client.get(
            f"/v1/facturacion/pdf?vista={vista}&fecha_desde={f_desde}&fecha_hasta={f_hasta}"
        )
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"].startswith("application/pdf")
        assert pdf_resp.content.startswith(b"%PDF-")
        assert len(pdf_resp.content) > 2000
        if vista == "resumen_ejecutivo":
            assert "Resumen_Ejecutivo_Facturacion_" in pdf_resp.headers.get("content-disposition", "")

    # 6. Verificar correo ejecutivo 6:00 AM: resumen HTML de Facturación (Taquilla + Caramelería) + 2do PDF adjunto
    from app.models.enums import TipoAlmacen
    from app.models.inventario import Almacen
    from app.services.report_mailer import render_executive_email_html
    from app.services.reportes.ejecutivo_diario_pdf import build_reporte_ejecutivo_diario

    db_session.add(
        Almacen(
            cine_id=None,
            codigo="TRN-CIRCUITO",
            nombre="Inventario en Tránsito del Circuito",
            tipo=TipoAlmacen.TRANSITO,
            es_virtual=False,
            es_transito=True,
            activo=True,
        )
    )
    db_session.commit()

    bundle = build_reporte_ejecutivo_diario(db_session)
    assert len(bundle.extra_attachments) == 1
    fac_fn, fac_bytes = bundle.extra_attachments[0]
    assert fac_fn.startswith("Facturacion_consolidado_")
    assert fac_fn.endswith(".pdf")
    assert fac_bytes.startswith(b"%PDF-")
    assert bundle.facturacion_resumen is not None

    html_body = render_executive_email_html(bundle)
    assert "Resumen Ejecutivo de Facturación" in html_body
    assert "Taquilla" in html_body
    assert "Caramelería" in html_body
    assert "TOTAL FACTURADO" in html_body
    assert fac_fn in html_body
    assert bundle.pdf_filename in html_body
