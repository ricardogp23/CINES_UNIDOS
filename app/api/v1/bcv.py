from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.personal import Empleado
from app.services.bcv_service import get_tasa_bcv_from_db, listar_historico_bcv

router = APIRouter(prefix="/tasa-bcv", tags=["Indicadores Financieros (BCV)"])


class TasaBcvRead(BaseModel):
    fecha: str
    tasa_usd: float
    tasa_eur: float | None = None
    fuente: str
    actualizado_en: str
    en_vivo: bool


@router.get("", response_model=TasaBcvRead)
def obtener_tasa_bcv(
    refresh: bool = Query(default=False, description="Forzar actualización en vivo desde BCV"),
    _: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TasaBcvRead:
    """Devuelve la tasa oficial USD/EUR del BCV (persiste en histórico diario de PostgreSQL)."""
    snap = get_tasa_bcv_from_db(db, force_refresh=refresh)
    return TasaBcvRead(
        fecha=snap.fecha,
        tasa_usd=snap.tasa_usd,
        tasa_eur=snap.tasa_eur,
        fuente=snap.fuente,
        actualizado_en=snap.actualizado_en,
        en_vivo=snap.en_vivo,
    )


@router.get("/historico", response_model=list[TasaBcvRead])
def obtener_historico_bcv(
    limit: int = Query(default=30, ge=1, le=365, description="Máximo de días a retornar"),
    _: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TasaBcvRead]:
    """Devuelve el histórico diario almacenado en la tabla tasa_cambio_bcv."""
    registros = listar_historico_bcv(db, limit=limit)
    return [
        TasaBcvRead(
            fecha=r.fecha,
            tasa_usd=r.tasa_usd,
            tasa_eur=r.tasa_eur,
            fuente=r.fuente,
            actualizado_en=r.actualizado_en,
            en_vivo=r.en_vivo,
        )
        for r in registros
    ]
