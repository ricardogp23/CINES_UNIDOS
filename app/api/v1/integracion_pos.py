from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.integration.vista.base import VistaConfigError, VistaFetchError
from app.integration.vista.sync_service import VistaSyncService
from app.models.personal import Empleado
from app.schemas.pos import IngestaPOSRequest, IngestaPOSResponse
from app.services.ingesta_pos_service import IngestaPOSService

router = APIRouter(
    prefix="/integracion/pos",
    tags=["Módulo 4 - Integración POS (Cines Unidos)"],
)


class VistaSyncRequest(BaseModel):
    since: datetime | None = None
    until: datetime | None = None


def get_ingesta_pos_service(db: Session = Depends(get_db)) -> IngestaPOSService:
    return IngestaPOSService.from_session(db)


def get_vista_sync_service(db: Session = Depends(get_db)) -> VistaSyncService:
    return VistaSyncService.from_session(db)


@router.post(
    "/ingesta",
    response_model=IngestaPOSResponse,
    status_code=status.HTTP_200_OK,
)
def ingestar_ventas_pos(
    payload: IngestaPOSRequest,
    _: Empleado = Depends(require_permission("ingesta_pos", "ingestar")),
    service: IngestaPOSService = Depends(get_ingesta_pos_service),
) -> IngestaPOSResponse:
    """Ingesta idempotente de ventas POS sin modificar inventario."""
    return service.procesar_ingesta(payload)


@router.post(
    "/sync",
    response_model=IngestaPOSResponse,
    status_code=status.HTTP_200_OK,
)
def sincronizar_vista(
    payload: VistaSyncRequest | None = Body(default=None),
    _: Empleado = Depends(require_permission("ingesta_pos", "sync")),
    service: VistaSyncService = Depends(get_vista_sync_service),
) -> IngestaPOSResponse:
    """Dispara manualmente la sincronización de ventas desde el adapter VISTA configurado."""
    now = datetime.now(timezone.utc)
    until = payload.until if payload and payload.until is not None else now
    since = payload.since if payload and payload.since is not None else until - timedelta(hours=24)

    try:
        return service.sync(since=since, until=until)
    except VistaConfigError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except VistaFetchError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
