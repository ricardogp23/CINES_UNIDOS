from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient

from app.models.operaciones import Cine, Sala


def test_eventos_b2b_disponibilidad_cotizador_pagos_seguimiento_y_pdfs(
    client: TestClient,
    cine_base: Cine,
    sala_base: Sala,
) -> None:
    fecha_ev = (date.today() + timedelta(days=5)).isoformat()

    # 1. Consultar disponibilidad inicial (sala debe estar disponible)
    disp = client.get(
        f"/v1/eventos/disponibilidad?cine_id={cine_base.id}&fecha_evento={fecha_ev}&hora_inicio=10:00&hora_fin=13:00"
    )
    assert disp.status_code == 200
    d_body = disp.json()
    assert d_body["salas_disponibles"] >= 1
    assert any(s["sala_id"] == sala_base.id and s["disponible"] is True for s in d_body["salas"])

    # 2. Crear evento B2B con tarifa de sala + combo caramelería (verificar IVA 16% + BCV)
    create_resp = client.post(
        "/v1/eventos",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "tipo_evento": "corporativo",
            "estado": "cotizado",
            "titulo_evento": "Convención Ejecutiva Prueba",
            "cliente_nombre": "Ana Pérez",
            "cliente_empresa": "Corporación Test C.A.",
            "cliente_rif": "J-12345678-9",
            "fecha_evento": fecha_ev,
            "hora_inicio": "10:00",
            "hora_fin": "13:00",
            "asistentes_estimados": 100,
            "pelicula_o_contenido": "Presentación Anual (HDMI)",
            "formato_proyeccion": "HDMI",
            "tarifa_sala_sin_iva_usd": 500.00,
            "anticipo_requerido_pct": 50.0,
            "items": [
                {
                    "categoria": "carameleria",
                    "descripcion": "Combo Corporativo Cotufa + Refresco",
                    "cantidad": 100,
                    "precio_unitario_sin_iva_usd": 5.00,
                }
            ],
        },
    )
    assert create_resp.status_code == 201
    ev = create_resp.json()
    ev_id = ev["id"]
    assert ev["codigo"].startswith("EVT-")
    # Base = 500 + 500 = 1000; IVA 16% = 160; Total = 1160
    assert Decimal(str(ev["base_sin_iva_usd"])) == Decimal("1000.00")
    assert Decimal(str(ev["iva_usd"])) == Decimal("160.00")
    assert Decimal(str(ev["total_con_iva_usd"])) == Decimal("1160.00")
    assert len(ev["seguimientos"]) == 1

    # 3. Verificar que el mismo horario ahora detecta conflicto de sala
    conflict = client.post(
        "/v1/eventos",
        json={
            "cine_id": cine_base.id,
            "sala_id": sala_base.id,
            "tipo_evento": "cumpleanos",
            "titulo_evento": "Evento Solapado",
            "cliente_nombre": "Luis Gómez",
            "fecha_evento": fecha_ev,
            "hora_inicio": "11:00",
            "hora_fin": "14:00",
            "asistentes_estimados": 50,
            "tarifa_sala_sin_iva_usd": 350.00,
        },
    )
    assert conflict.status_code == 400
    assert "reservada" in conflict.json()["detail"].lower()

    # 4. Registrar gestión comercial en la bitácora
    seg_resp = client.post(
        f"/v1/eventos/{ev_id}/seguimientos",
        json={"tipo": "llamada", "comentario": "Cliente aprobó combos de caramelería y solicita datos Zelle."},
    )
    assert seg_resp.status_code == 201
    assert len(seg_resp.json()["seguimientos"]) == 2

    # 5. Registrar anticipo del 50% ($580) -> auto-promueve a anticipo_recibido
    pago1 = client.post(
        f"/v1/eventos/{ev_id}/pagos",
        json={"monto_usd": 580.00, "metodo_pago": "zelle", "referencia": "ZLL-1001"},
    )
    assert pago1.status_code == 201
    p1_data = pago1.json()
    assert p1_data["estado"] == "anticipo_recibido"
    assert Decimal(str(p1_data["saldo_pendiente_usd"])) == Decimal("580.00")

    # 6. Registrar saldo restante ($580) -> auto-promueve a confirmado
    pago2 = client.post(
        f"/v1/eventos/{ev_id}/pagos",
        json={"monto_usd": 580.00, "metodo_pago": "transferencia_usd", "referencia": "TRF-2002"},
    )
    assert pago2.status_code == 201
    p2_data = pago2.json()
    assert p2_data["estado"] == "confirmado"
    assert Decimal(str(p2_data["saldo_pendiente_usd"])) == Decimal("0.00")

    # 7. Descargar PDFs corporativos: Presupuesto y Orden de Servicio para Sede
    for tipo_pdf in ("presupuesto", "orden_servicio"):
        r_pdf = client.get(f"/v1/eventos/{ev_id}/pdf?tipo={tipo_pdf}")
        assert r_pdf.status_code == 200
        assert r_pdf.headers["content-type"].startswith("application/pdf")
        assert r_pdf.content.startswith(b"%PDF-")
        assert len(r_pdf.content) > 2000

    # 8. Resumen Pipeline + Reportes PDF y Excel
    res_pipe = client.get("/v1/eventos/resumen")
    assert res_pipe.status_code == 200
    assert res_pipe.json()["total_eventos"] >= 1

    r_pipe_pdf = client.get("/v1/eventos/reportes/pdf")
    assert r_pipe_pdf.status_code == 200
    assert r_pipe_pdf.content.startswith(b"%PDF-")

    r_pipe_xls = client.get("/v1/eventos/reportes/excel")
    assert r_pipe_xls.status_code == 200
    assert r_pipe_xls.content.startswith(b"PK")
