from __future__ import annotations

from fastapi.testclient import TestClient

from app.models.operaciones import Cine, Sala


def test_checklist_apertura_flujo_completo_y_reportes(
    client: TestClient,
    cine_base: Cine,
    sala_base: Sala,
) -> None:
    # 1. Catálogo plantilla (10 apertura + 10 cierre)
    pl_resp = client.get("/v1/checklists/plantilla")
    assert pl_resp.status_code == 200
    plantilla = pl_resp.json()
    assert len(plantilla) == 20

    # 2. Iniciar auditoría de apertura para sede base
    init_resp = client.post(
        "/v1/checklists/auditorias",
        json={"cine_id": cine_base.id, "tipo_turno": "apertura"},
    )
    assert init_resp.status_code == 200
    aud = init_resp.json()
    aud_id = aud["id"]
    assert len(aud["respuestas"]) == 10
    assert aud["estado"] == "en_progreso"

    # 3. Responder todos los ítems; el cuarto frío principal fuera de rango (5.8 °C > 4.0 °C) debe marcar falla
    updates = []
    for r in aud["respuestas"]:
        if r["codigo"] == "AP-FRI-01":
            updates.append(
                {
                    "respuesta_id": r["id"],
                    "estado": "ok",  # el backend debe convertirlo a falla por fuera_de_rango
                    "valor_medido": 5.8,
                    "observacion": "Puerta de cuarto frío desajustada",
                    "crear_incidencia": False,
                }
            )
        else:
            updates.append(
                {
                    "respuesta_id": r["id"],
                    "estado": "ok",
                    "valor_medido": -15.5 if r["codigo"] == "AP-FRI-02" else None,
                }
            )

    upd_resp = client.patch(
        f"/v1/checklists/auditorias/{aud_id}/respuestas",
        json={"respuestas": updates, "observaciones_generales": "Apertura con alerta de cuarto frío"},
    )
    assert upd_resp.status_code == 200
    aud_upd = upd_resp.json()
    assert aud_upd["items_falla"] == 1
    assert aud_upd["items_criticos_falla"] == 1
    assert float(aud_upd["score_cumplimiento"]) == 90.0

    # 4. Completar auditoría con generación automática de incidencia crítica
    comp_resp = client.post(
        f"/v1/checklists/auditorias/{aud_id}/completar",
        json={"auto_crear_incidencias_criticas": True},
    )
    assert comp_resp.status_code == 200
    aud_done = comp_resp.json()
    assert aud_done["estado"] == "con_hallazgos"
    fri_item = next(x for x in aud_done["respuestas"] if x["codigo"] == "AP-FRI-01")
    assert fri_item["fuera_de_rango"] is True
    assert fri_item["estado"] == "falla"
    assert fri_item["incidencia_generada_id"] is not None

    # 5. Dashboard Resumen + filtros por fecha y sede
    res_resp = client.get(f"/v1/checklists/resumen?cine_id={cine_base.id}&tipo_turno=apertura")
    assert res_resp.status_code == 200
    res_data = res_resp.json()
    assert res_data["auditorias_totales"] >= 1
    assert res_data["hallazgos_criticos_totales"] >= 1
    assert res_data["incidencias_auto_generadas"] >= 1

    # 6. Reportería PDF y Excel con filtros
    pdf_resp = client.get(f"/v1/checklists/reportes/pdf?cine_id={cine_base.id}&tipo_turno=apertura")
    assert pdf_resp.status_code == 200
    assert pdf_resp.headers["content-type"].startswith("application/pdf")
    assert pdf_resp.content.startswith(b"%PDF-")
    assert len(pdf_resp.content) > 2000

    xls_resp = client.get(f"/v1/checklists/reportes/excel?cine_id={cine_base.id}&tipo_turno=apertura")
    assert xls_resp.status_code == 200
    assert "spreadsheetml" in xls_resp.headers["content-type"]
    assert xls_resp.content.startswith(b"PK")
