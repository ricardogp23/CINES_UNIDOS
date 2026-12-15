from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.operaciones import Cine
from app.models.pos import RegistroVentaPOS


def test_ingesta_pos_idempotente_no_duplica_registros(
    client: TestClient,
    db_session: Session,
    cine_base: Cine,
) -> None:
    payload = [
        {
            "external_id": "POS-TEST-001",
            "fecha": "2026-12-01T14:00:00Z",
            "monto": "17.00",
            "producto_sku": "COT-GDE-01",
            "cine_id": cine_base.id,
        },
        {
            "external_id": "POS-TEST-002",
            "fecha": "2026-12-01T14:05:00Z",
            "monto": "6.50",
            "producto_sku": "BEB-GDE-01",
            "cine_id": cine_base.id,
        },
    ]

    r1 = client.post("/v1/integracion/pos/ingesta", json=payload)
    assert r1.status_code == 200
    assert r1.json() == {"insertados": 2, "duplicados": 0, "errores": 0}

    r2 = client.post("/v1/integracion/pos/ingesta", json=payload)
    assert r2.status_code == 200
    assert r2.json() == {"insertados": 0, "duplicados": 2, "errores": 0}

    total_pos = db_session.scalar(
        select(func.count()).select_from(RegistroVentaPOS)
    )
    assert total_pos == 2
