from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import (
    assert_cine_access,
    require_permission,
    resolve_cine_scope,
)
from app.db.session import get_db
from app.models.personal import Empleado
from app.models.pos import FuncionVista
from app.schemas.cartelera import (
    CarteleraRentabilidadResponse,
    FuncionEstadoUpdate,
    FuncionProgramadaRead,
    FuncionProgramadaUpdate,
    PeliculaCarteleraCreate,
    PeliculaCarteleraRead,
    PeliculaCarteleraUpdate,
    ProgramacionCarteleraResponse,
    ProgramarFuncionCreate,
    TarifaFormatoVERead,
    TarifaFormatoVEUpdate,
)
from app.services.cartelera_service import CarteleraService

VET_TZ = timezone(timedelta(hours=-4))

router = APIRouter(
    prefix="/cartelera",
    tags=["Módulo Programación de Cartelera y Rentabilidad por Formato"],
)


def _hoy_vet() -> date:
    return datetime.now(VET_TZ).date()


@router.get("/rentabilidad", response_model=CarteleraRentabilidadResponse)
def obtener_rentabilidad_cartelera(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    formato: str | None = Query(default=None),
    umbral_ocupacion_baja: Decimal = Query(default=Decimal("25.00"), ge=Decimal("5"), le=Decimal("80")),
    current_user: Empleado = Depends(require_permission("cartelera", "ver")),
    db: Session = Depends(get_db),
) -> CarteleraRentabilidadResponse:
    """Rentabilidad por formato oficial VE (RevPAS, ticket promedio, ocupación, meta) y decisiones de cartelera."""
    hoy = _hoy_vet()
    f_hasta = fecha_hasta or hoy
    f_desde = fecha_desde or date(f_hasta.year, f_hasta.month, 1)
    scoped_cine = resolve_cine_scope(current_user, cine_id)
    return CarteleraService(db).rentabilidad(
        fecha_desde=f_desde,
        fecha_hasta=f_hasta,
        cine_id=scoped_cine,
        formato=formato,
        umbral_ocupacion_baja=umbral_ocupacion_baja,
    )


@router.get("/programacion", response_model=ProgramacionCarteleraResponse)
def obtener_programacion_cartelera(
    fecha: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    sala_id: int | None = Query(default=None, gt=0),
    formato: str | None = Query(default=None),
    estado: str | None = Query(default=None),
    pelicula: str | None = Query(default=None),
    limit: int = Query(default=250, ge=1, le=500),
    current_user: Empleado = Depends(require_permission("cartelera", "ver")),
    db: Session = Depends(get_db),
) -> ProgramacionCarteleraResponse:
    """Parrilla diaria de funciones programadas por sede, sala, formato oficial VE e idioma."""
    scoped_cine = resolve_cine_scope(current_user, cine_id)
    return CarteleraService(db).programacion(
        fecha=fecha or _hoy_vet(),
        cine_id=scoped_cine,
        sala_id=sala_id,
        formato=formato,
        estado=estado,
        pelicula=pelicula,
        limit=limit,
    )


@router.post(
    "/funciones",
    response_model=FuncionProgramadaRead,
    status_code=status.HTTP_201_CREATED,
)
def programar_funcion(
    payload: ProgramarFuncionCreate,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> FuncionProgramadaRead:
    """Programa una nueva función validando sala activa, buffer de aseo y choques con funciones o eventos B2B."""
    assert_cine_access(current_user, payload.cine_id)
    return CarteleraService(db).programar_funcion(payload, creado_por_id=current_user.id)


@router.put("/funciones/{funcion_id}", response_model=FuncionProgramadaRead)
def actualizar_funcion(
    funcion_id: int,
    payload: FuncionProgramadaUpdate,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> FuncionProgramadaRead:
    """Reprograma o edita una función no finalizada validando disponibilidad de sala."""
    func_row = db.get(FuncionVista, funcion_id)
    if func_row is not None:
        assert_cine_access(current_user, func_row.cine_id)
    return CarteleraService(db).actualizar_funcion(funcion_id, payload)


@router.patch("/funciones/{funcion_id}/estado", response_model=FuncionProgramadaRead)
def cambiar_estado_funcion(
    funcion_id: int,
    payload: FuncionEstadoUpdate,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> FuncionProgramadaRead:
    """Cancela o reactiva una función programada validando alcance de sede y cero choques al reactivar."""
    func_row = db.get(FuncionVista, funcion_id)
    if func_row is not None:
        assert_cine_access(current_user, func_row.cine_id)
    return CarteleraService(db).actualizar_estado_funcion(funcion_id, payload)


@router.delete("/funciones/{funcion_id}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_funcion(
    funcion_id: int,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> Response:
    """Elimina una función creada manualmente desde CRM que no tenga boletos vendidos."""
    func_row = db.get(FuncionVista, funcion_id)
    if func_row is not None:
        assert_cine_access(current_user, func_row.cine_id)
    CarteleraService(db).eliminar_funcion(funcion_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/peliculas", response_model=list[PeliculaCarteleraRead])
def listar_peliculas_cartelera(
    estado: str | None = Query(default=None),
    q: str | None = Query(default=None),
    solo_activas: bool = Query(default=True),
    current_user: Empleado = Depends(require_permission("cartelera", "ver")),
    db: Session = Depends(get_db),
) -> list[PeliculaCarteleraRead]:
    """Catálogo maestro de películas en cartelera con duración oficial, clasificación VE y distribuidora."""
    return CarteleraService(db).listar_peliculas(estado=estado, q=q, solo_activas=solo_activas)


@router.post(
    "/peliculas",
    response_model=PeliculaCarteleraRead,
    status_code=status.HTTP_201_CREATED,
)
def crear_pelicula_cartelera(
    payload: PeliculaCarteleraCreate,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> PeliculaCarteleraRead:
    """Registra una nueva película en el catálogo maestro de cartelera."""
    return CarteleraService(db).crear_pelicula(payload)


@router.patch("/peliculas/{pelicula_id}", response_model=PeliculaCarteleraRead)
def actualizar_pelicula_cartelera(
    pelicula_id: int,
    payload: PeliculaCarteleraUpdate,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> PeliculaCarteleraRead:
    """Actualiza metadatos de una película del catálogo maestro."""
    return CarteleraService(db).actualizar_pelicula(pelicula_id, payload)


@router.get("/formatos-config", response_model=list[TarifaFormatoVERead])
def listar_formatos_config(
    current_user: Empleado = Depends(require_permission("cartelera", "ver")),
    db: Session = Depends(get_db),
) -> list[TarifaFormatoVERead]:
    """Consulta tarifas referencia, metas RevPAS/ocupación y tiempos de aseo por formato oficial VE."""
    return CarteleraService(db).listar_tarifas_formatos()


@router.put("/formatos-config/{formato}", response_model=TarifaFormatoVERead)
def actualizar_formato_config(
    formato: str,
    payload: TarifaFormatoVEUpdate,
    current_user: Empleado = Depends(require_permission("cartelera", "programar")),
    db: Session = Depends(get_db),
) -> TarifaFormatoVERead:
    """Actualiza las metas de RevPAS, ocupación o margen de aseo de un formato oficial VE."""
    return CarteleraService(db).actualizar_tarifa_formato(formato, payload)


@router.get("/export/excel")
def exportar_cartelera_excel(
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    cine_id: int | None = Query(default=None, gt=0),
    formato: str | None = Query(default=None),
    current_user: Empleado = Depends(require_permission("cartelera", "exportar")),
    db: Session = Depends(get_db),
) -> Response:
    """Exporta rentabilidad por formato y decisiones de cartelera a Excel (.xlsx)."""
    hoy = _hoy_vet()
    f_hasta = fecha_hasta or hoy
    f_desde = fecha_desde or date(f_hasta.year, f_hasta.month, 1)
    scoped_cine = resolve_cine_scope(current_user, cine_id)
    content = CarteleraService(db).exportar_excel(
        fecha_desde=f_desde,
        fecha_hasta=f_hasta,
        cine_id=scoped_cine,
        formato=formato,
    )
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="cartelera_rentabilidad_{stamp}.xlsx"'
        },
    )
