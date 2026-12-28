from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_almacen_access,
    assert_documento_access,
    get_current_user,
    require_permission,
    require_roles,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.enums import (
    EstadoDocumentoInventario,
    RolEmpleado,
    TipoMovimiento,
    TipoOperacionInventario,
)
from app.models.personal import Empleado
from app.schemas.common import PaginatedResponse
from app.schemas.inventario_erp import (
    AlmacenCreate,
    AlmacenRead,
    AlmacenUpdate,
    AprovisionarAlmacenesResultado,
    AuditoriaTransitoERP,
    ConteoFisicoRequest,
    ConteoFisicoResultado,
    DocumentoInventarioCreate,
    DocumentoInventarioRead,
    KardexMovimientoRead,
    RecepcionTransitoRequest,
    ResumenInventarioERP,
    ReversoDocumentoRequest,
    StockAlmacenRead,
)
from app.services.inventario_erp_service import InventarioERPService

router = APIRouter(prefix="/inventario", tags=["Inventario ERP (Almacenes, Doble Partida y Tránsito)"])


def get_erp_service(db: Session = Depends(get_db)) -> InventarioERPService:
    return InventarioERPService.from_session(db)


# --- Almacenes por sede (escritura EXCLUSIVA de superusuario 'sistema') ---

@router.get("/almacenes", response_model=list[AlmacenRead])
def listar_almacenes(
    cine_id: int | None = Query(default=None, gt=0),
    incluir_virtuales: bool = Query(default=False),
    incluir_transito: bool = Query(default=True),
    solo_activos: bool = Query(default=True),
    current_user: Empleado = Depends(get_current_user),
    service: InventarioERPService = Depends(get_erp_service),
) -> list[AlmacenRead]:
    """Lista almacenes por sede con stock y valorización USD/Bs."""
    return service.listar_almacenes(
        cine_id=resolve_cine_scope(current_user, cine_id),
        incluir_virtuales=incluir_virtuales,
        incluir_transito=incluir_transito,
        solo_activos=solo_activos,
    )


@router.post("/almacenes", response_model=AlmacenRead, status_code=status.HTTP_201_CREATED)
def crear_almacen(
    payload: AlmacenCreate,
    current_user: Empleado = Depends(require_roles([RolEmpleado.SISTEMA])),
    service: InventarioERPService = Depends(get_erp_service),
) -> AlmacenRead:
    """Crea un almacén físico en una sede (EXCLUSIVO superusuario 'sistema')."""
    return service.crear_almacen(payload, actor=current_user)


@router.patch("/almacenes/{almacen_id}", response_model=AlmacenRead)
def actualizar_almacen(
    almacen_id: int,
    payload: AlmacenUpdate,
    current_user: Empleado = Depends(require_roles([RolEmpleado.SISTEMA])),
    service: InventarioERPService = Depends(get_erp_service),
) -> AlmacenRead:
    """Renombra o desactiva un almacén (EXCLUSIVO superusuario 'sistema')."""
    return service.actualizar_almacen(almacen_id, payload, actor=current_user)


@router.post("/almacenes/aprovisionar-faltantes", response_model=AprovisionarAlmacenesResultado)
def aprovisionar_almacenes_faltantes(
    current_user: Empleado = Depends(require_roles([RolEmpleado.SISTEMA])),
    service: InventarioERPService = Depends(get_erp_service),
) -> AprovisionarAlmacenesResultado:
    """Verifica todas las sedes y crea los almacenes físicos base faltantes (DEP/CAR/FRI). EXCLUSIVO superusuario."""
    return service.aprovisionar_almacenes_faltantes(actor=current_user)


@router.get("/transito/auditoria", response_model=AuditoriaTransitoERP)
def obtener_auditoria_transito(
    _: Empleado = Depends(get_current_user),
    service: InventarioERPService = Depends(get_erp_service),
) -> AuditoriaTransitoERP:
    """Devuelve diagnóstico e integridad contable del almacén de tránsito TRN-CIRCUITO y ubicaciones de sistema."""
    return service.obtener_auditoria_transito()


# --- Resumen valorizado + Control de Inventario en Tránsito ---

@router.get("/resumen", response_model=ResumenInventarioERP)
def obtener_resumen_inventario(
    cine_id: int | None = Query(default=None, gt=0),
    current_user: Empleado = Depends(get_current_user),
    service: InventarioERPService = Depends(get_erp_service),
) -> ResumenInventarioERP:
    """Devuelve la valorización exacta en sedes, inventario en tránsito y total empresa (USD y Bs.)."""
    return service.obtener_resumen_erp(cine_id=resolve_cine_scope(current_user, cine_id))


# --- Existencias por Almacén (Quants) ---

@router.get("/existencias", response_model=PaginatedResponse[StockAlmacenRead])
def listar_existencias(
    cine_id: int | None = Query(default=None, gt=0),
    almacen_id: int | None = Query(default=None, gt=0),
    q: str | None = Query(default=None),
    solo_con_stock: bool = Query(default=True),
    solo_bajo_minimo: bool = Query(default=False),
    incluir_transito: bool = Query(default=True),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> PaginatedResponse[StockAlmacenRead]:
    """Lista existencias exactas por almacén, producto y lote."""
    assert_almacen_access(db, current_user, almacen_id)
    return service.listar_existencias(
        cine_id=resolve_cine_scope(current_user, cine_id),
        almacen_id=almacen_id,
        q=q,
        solo_con_stock=solo_con_stock,
        solo_bajo_minimo=solo_bajo_minimo,
        incluir_transito=incluir_transito,
        limit=limit,
        offset=offset,
    )


# --- Documentos ERP (Recepción, Transferencias con Tránsito, Salidas, Reversos) ---

@router.get("/documentos", response_model=PaginatedResponse[DocumentoInventarioRead])
def listar_documentos(
    cine_id: int | None = Query(default=None, gt=0),
    almacen_id: int | None = Query(default=None, gt=0),
    tipo_operacion: TipoOperacionInventario | None = Query(default=None),
    estado: EstadoDocumentoInventario | None = Query(default=None),
    q: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> PaginatedResponse[DocumentoInventarioRead]:
    """Lista documentos de inventario con filtros por sede, almacén, tipo y estado."""
    assert_almacen_access(db, current_user, almacen_id)
    return service.listar_documentos(
        cine_id=resolve_cine_scope(current_user, cine_id),
        almacen_id=almacen_id,
        tipo_operacion=tipo_operacion,
        estado=estado,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.get("/documentos/{documento_id}", response_model=DocumentoInventarioRead)
def obtener_documento(
    documento_id: int,
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> DocumentoInventarioRead:
    """Obtiene el detalle completo de un documento de inventario y sus líneas."""
    assert_documento_access(db, current_user, documento_id)
    return service.obtener_documento(documento_id)


@router.post("/documentos", response_model=DocumentoInventarioRead, status_code=status.HTTP_201_CREATED)
def crear_documento(
    payload: DocumentoInventarioCreate,
    current_user: Empleado = Depends(require_permission("movimientos", "crear")),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> DocumentoInventarioRead:
    """Crea y opcionalmente valida/despacha a tránsito un documento multi-producto."""
    if current_user.cine_id is not None:
        if payload.tipo_operacion != TipoOperacionInventario.TRANSFERENCIA:
            assert_almacen_access(db, current_user, payload.almacen_origen_id)
            assert_almacen_access(db, current_user, payload.almacen_destino_id)
        else:
            # En transferencia inter-sede, al menos el almacén origen debe ser de su sede
            assert_almacen_access(db, current_user, payload.almacen_origen_id)
    return service.crear_documento(payload, actor=current_user)


@router.post("/documentos/{documento_id}/validar", response_model=DocumentoInventarioRead)
def validar_documento(
    documento_id: int,
    current_user: Empleado = Depends(require_permission("movimientos", "crear")),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> DocumentoInventarioRead:
    """Valida un documento en borrador (afecta stock o despacha a inventario en tránsito)."""
    assert_documento_access(db, current_user, documento_id)
    return service.validar_documento(documento_id, actor=current_user)


@router.post("/documentos/{documento_id}/recibir", response_model=DocumentoInventarioRead)
def recibir_transito(
    documento_id: int,
    payload: RecepcionTransitoRequest,
    current_user: Empleado = Depends(require_permission("movimientos", "crear")),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> DocumentoInventarioRead:
    """Confirma recepción física desde TRN-CIRCUITO al almacén destino (con soporte de mermas en ruta)."""
    assert_documento_access(db, current_user, documento_id)
    return service.recibir_transito(documento_id, payload, actor=current_user)


@router.post("/documentos/{documento_id}/reversar", response_model=DocumentoInventarioRead)
def reversar_documento(
    documento_id: int,
    payload: ReversoDocumentoRequest,
    current_user: Empleado = Depends(
        require_roles([
            RolEmpleado.GERENTE_CORPORATIVO,
            RolEmpleado.INVENTARIO_COMPRAS,
            RolEmpleado.GERENTE,
            RolEmpleado.SISTEMA,
        ])
    ),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> DocumentoInventarioRead:
    """Anula un documento mediante contra-asiento inmutable (código SAP 102)."""
    assert_documento_access(db, current_user, documento_id)
    return service.reversar_documento(documento_id, payload, actor=current_user)


# --- Conteo Físico / Toma de Inventario (701/702) ---

@router.post("/conteo-fisico", response_model=ConteoFisicoResultado)
def aplicar_conteo_fisico(
    payload: ConteoFisicoRequest,
    current_user: Empleado = Depends(
        require_roles([
            RolEmpleado.SUPERVISOR,
            RolEmpleado.GERENTE_SEDE,
            RolEmpleado.GERENTE_CORPORATIVO,
            RolEmpleado.INVENTARIO_COMPRAS,
            RolEmpleado.GERENTE,
            RolEmpleado.SISTEMA,
        ])
    ),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> ConteoFisicoResultado:
    """Aplica un conteo físico por almacén y genera el documento de ajuste 701/702."""
    assert_almacen_access(db, current_user, payload.almacen_id)
    return service.aplicar_conteo_fisico(payload, actor=current_user)


# --- Kardex Inmutable (Doble Partida) ---

@router.get("/kardex", response_model=PaginatedResponse[KardexMovimientoRead])
def listar_kardex(
    cine_id: int | None = Query(default=None, gt=0),
    almacen_id: int | None = Query(default=None, gt=0),
    producto_id: int | None = Query(default=None, gt=0),
    codigo_movimiento: str | None = Query(default=None),
    tipo: TipoMovimiento | None = Query(default=None),
    fecha_desde: datetime | None = Query(default=None),
    fecha_hasta: datetime | None = Query(default=None),
    q: str | None = Query(default=None),
    limit: int = Query(default=80, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Empleado = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: InventarioERPService = Depends(get_erp_service),
) -> PaginatedResponse[KardexMovimientoRead]:
    """Consulta el libro mayor (Kardex) inmutable con saldos antes y después por almacén."""
    assert_almacen_access(db, current_user, almacen_id)
    return service.listar_kardex(
        cine_id=resolve_cine_scope(current_user, cine_id),
        almacen_id=almacen_id,
        producto_id=producto_id,
        codigo_movimiento=codigo_movimiento,
        tipo=tipo,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        q=q,
        limit=limit,
        offset=offset,
    )
