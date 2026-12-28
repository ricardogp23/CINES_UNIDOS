from datetime import datetime, timedelta, timezone
import hmac

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import require_permission, resolve_cine_scope
from app.core.config import settings
from app.db.session import get_db
from app.integration.vista.base import VistaConfigError, VistaFetchError
from app.integration.vista.sync_service import VistaSyncService
from app.models.personal import Empleado
from app.schemas.pos import (
    IngestaFuncionesRequest,
    IngestaFuncionesResponse,
    IngestaPOSRequest,
    IngestaPOSResponse,
    PendientesPOSResponse,
    ProcesarPOSErpRequest,
    ProcesarPOSErpResultado,
    TaquillaResumenCreate,
    VistaEstadoConexionResponse,
    VistaPushBatchRequest,
    VistaPushBatchResponse,
)
from app.services.ingesta_pos_service import IngestaPOSService
from app.services.pos_erp_processor import VistaOperacionesService

router = APIRouter(
    prefix="/integracion/pos",
    tags=["Módulo 4 - Integración POS / VISTA (Cines Unidos)"],
)


class VistaSyncRequest(BaseModel):
    since: datetime | None = None
    until: datetime | None = None
    procesar_erp: bool = False


def get_ingesta_pos_service(db: Session = Depends(get_db)) -> IngestaPOSService:
    return IngestaPOSService.from_session(db)


def get_vista_sync_service(db: Session = Depends(get_db)) -> VistaSyncService:
    return VistaSyncService.from_session(db)


def get_vista_ops_service(db: Session = Depends(get_db)) -> VistaOperacionesService:
    return VistaOperacionesService.from_session(db)


def _verify_push_secret(x_cron_secret: str | None = Header(default=None, alias="X-Cron-Secret")) -> None:
    expected = (settings.cron_secret or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="CRON_SECRET no está configurado en el servidor para recibir lotes del Vista Sync Agent.",
        )
    if not x_cron_secret or not hmac.compare_digest(x_cron_secret.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Cron-Secret inválido o ausente.",
        )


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
    """Ingesta idempotente de ventas POS (VISTA) con trazabilidad de estado ERP."""
    return service.procesar_ingesta(payload)


@router.post(
    "/sync",
    response_model=IngestaPOSResponse,
    status_code=status.HTTP_200_OK,
)
def sincronizar_vista(
    payload: VistaSyncRequest | None = Body(default=None),
    actor: Empleado = Depends(require_permission("ingesta_pos", "sync")),
    service: VistaSyncService = Depends(get_vista_sync_service),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> IngestaPOSResponse:
    """Dispara manualmente la sincronización de ventas desde el adapter VISTA configurado."""
    now = datetime.now(timezone.utc)
    until = payload.until if payload and payload.until is not None else now
    since = payload.since if payload and payload.since is not None else until - timedelta(hours=24)

    try:
        res = service.sync(since=since, until=until)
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

    if payload and payload.procesar_erp and res.insertados > 0:
        vista_ops.procesar_pendientes_erp(ProcesarPOSErpRequest(), actor=actor)
    return res


@router.post(
    "/procesar-erp",
    response_model=ProcesarPOSErpResultado,
    status_code=status.HTTP_200_OK,
)
def procesar_ventas_pos_a_erp(
    payload: ProcesarPOSErpRequest = Body(default_factory=ProcesarPOSErpRequest),
    actor: Empleado = Depends(require_permission("ingesta_pos", "sync")),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> ProcesarPOSErpResultado:
    """Convierte ventas POS pendientes en documentos ERP 261 (Salida POS) / 701 (Anulación) con explosión BOM."""
    return vista_ops.procesar_pendientes_erp(payload, actor=actor)


@router.get(
    "/pendientes",
    response_model=PendientesPOSResponse,
    status_code=status.HTTP_200_OK,
)
def listar_pendientes_pos(
    cine_id: int | None = Query(default=None, gt=0),
    estado_erp: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: Empleado = Depends(require_permission("movimientos", "ver")),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> PendientesPOSResponse:
    """Lista transacciones recibidas de VISTA con su estado de conciliación ERP y errores de stock/SKU."""
    return vista_ops.listar_pendientes(
        cine_id=resolve_cine_scope(current_user, cine_id),
        estado_erp=estado_erp,
        limit=limit,
    )


@router.post(
    "/funciones/ingesta",
    response_model=IngestaFuncionesResponse,
    status_code=status.HTTP_200_OK,
)
def ingestar_funciones_vista(
    payload: IngestaFuncionesRequest,
    _: Empleado = Depends(require_permission("ingesta_pos", "ingestar")),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> IngestaFuncionesResponse:
    """Ingesta idempotente de cartelera, horarios y ocupación por sala provenientes de VISTA."""
    return vista_ops.ingestar_funciones(payload)


@router.post(
    "/taquilla/ingesta",
    status_code=status.HTTP_200_OK,
)
def ingestar_taquilla_vista(
    payload: list[TaquillaResumenCreate],
    _: Empleado = Depends(require_permission("ingesta_pos", "ingestar")),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> dict[str, int]:
    """Ingesta diaria de resumen de taquilla VISTA y recálculo automático de SPH y Strike Rate."""
    actualizadas = vista_ops.ingestar_taquilla(payload)
    return {"actualizadas": actualizadas}


@router.post(
    "/push",
    response_model=VistaPushBatchResponse,
    status_code=status.HTTP_200_OK,
)
def recibir_push_agente_vista(
    payload: VistaPushBatchRequest,
    _: None = Depends(_verify_push_secret),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> VistaPushBatchResponse:
    """Endpoint HTTPS firmado (X-Cron-Secret) para el Vista Sync Agent on-premise de TI Cines Unidos."""
    return vista_ops.ejecutar_push_batch(payload)


@router.get(
    "/estado-conexion",
    response_model=VistaEstadoConexionResponse,
    status_code=status.HTTP_200_OK,
)
def estado_conexion_vista(
    _: Empleado = Depends(require_permission("movimientos", "ver")),
    vista_ops: VistaOperacionesService = Depends(get_vista_ops_service),
) -> VistaEstadoConexionResponse:
    """Diagnóstico en vivo del conector VISTA, cobertura de homologación y cola de conciliación ERP."""
    return vista_ops.obtener_estado_conexion()
