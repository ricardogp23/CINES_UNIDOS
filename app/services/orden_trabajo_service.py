from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import EstadoOrdenTrabajo, RolEmpleado
from app.repositories.activo_repository import ActivoRepository
from app.repositories.orden_trabajo_repository import OrdenTrabajoRepository
from app.schemas.common import PaginatedResponse
from app.schemas.mantenimiento import (
    AsignarTecnicoRequest,
    GenerarPreventivasResponse,
    OrdenTrabajoRead,
    OrdenTrabajoUpdate,
)

DIAS_PROXIMO_MANTENIMIENTO_DEFAULT = 90
VENTANA_GENERACION_PREVENTIVA_DIAS = 7
DESCRIPCION_PREVENTIVA_DEFAULT = "Mantenimiento preventivo programado"

ALLOWED_ORDER_TRANSITIONS: dict[EstadoOrdenTrabajo, set[EstadoOrdenTrabajo]] = {
    EstadoOrdenTrabajo.PENDIENTE: {
        EstadoOrdenTrabajo.ASIGNADA,
        EstadoOrdenTrabajo.CANCELADA,
    },
    EstadoOrdenTrabajo.ASIGNADA: {
        EstadoOrdenTrabajo.EN_PROCESO,
        EstadoOrdenTrabajo.CANCELADA,
    },
    EstadoOrdenTrabajo.EN_PROCESO: {
        EstadoOrdenTrabajo.COMPLETADA,
        EstadoOrdenTrabajo.CANCELADA,
    },
    EstadoOrdenTrabajo.COMPLETADA: set(),
    EstadoOrdenTrabajo.CANCELADA: set(),
}


class OrdenTrabajoService:
    """Capa de servicio con lógica de negocio CMMS para Órdenes de Trabajo."""

    def __init__(
        self,
        repository: OrdenTrabajoRepository,
        activo_repository: ActivoRepository,
    ) -> None:
        self._repository = repository
        self._activo_repository = activo_repository

    @classmethod
    def from_session(cls, db: Session) -> OrdenTrabajoService:
        return cls(
            repository=OrdenTrabajoRepository(db),
            activo_repository=ActivoRepository(db),
        )

    def listar_ordenes(
        self,
        *,
        cine_id: int | None = None,
        estado: EstadoOrdenTrabajo | None = None,
        activo_id: int | None = None,
        tecnico_id: int | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[OrdenTrabajoRead]:
        if fecha_desde is not None and fecha_hasta is not None and fecha_hasta < fecha_desde:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="fecha_hasta debe ser mayor o igual a fecha_desde.",
            )

        ordenes, total = self._repository.list_with_filters(
            cine_id=cine_id,
            estado=estado,
            activo_id=activo_id,
            tecnico_id=tecnico_id,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[OrdenTrabajoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[OrdenTrabajoRead.model_validate(o) for o in ordenes],
        )

    def obtener_orden(self, orden_id: int) -> OrdenTrabajoRead:
        orden = self._repository.get_by_id(orden_id)
        if orden is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Orden de trabajo {orden_id} no encontrada.",
            )
        return OrdenTrabajoRead.model_validate(orden)

    def asignar_tecnico(
        self,
        orden_id: int,
        payload: AsignarTecnicoRequest,
    ) -> OrdenTrabajoRead:
        """Asigna un técnico validando que el empleado tenga rol 'tecnico' (HTTP 400 si no)."""
        orden = self._repository.get_by_id(orden_id)
        if orden is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Orden de trabajo {orden_id} no encontrada.",
            )

        if orden.estado in {EstadoOrdenTrabajo.COMPLETADA, EstadoOrdenTrabajo.CANCELADA}:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"No se puede asignar técnico a una orden en estado '{orden.estado.value}'."
                ),
            )

        empleado = self._repository.get_empleado(payload.tecnico_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {payload.tecnico_id} no encontrado.",
            )
        if not empleado.activo:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El empleado {payload.tecnico_id} está inactivo y no puede asignarse.",
            )
        if empleado.rol != RolEmpleado.TECNICO:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"El empleado '{empleado.nombre}' tiene rol '{empleado.rol.value}'. "
                    "Solo empleados con rol 'tecnico' pueden asignarse a una orden de trabajo."
                ),
            )

        nuevo_estado = (
            EstadoOrdenTrabajo.ASIGNADA
            if orden.estado == EstadoOrdenTrabajo.PENDIENTE
            else orden.estado
        )
        actualizada = self._repository.assign_tecnico(
            orden,
            tecnico_id=empleado.id,
            nuevo_estado=nuevo_estado,
        )
        return OrdenTrabajoRead.model_validate(actualizada)

    def cambiar_estado(
        self,
        orden_id: int,
        payload: OrdenTrabajoUpdate,
    ) -> OrdenTrabajoRead:
        """Aplica la máquina de estados CMMS y recalcula el mantenimiento preventivo al completar."""
        orden = self._repository.get_by_id(orden_id)
        if orden is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Orden de trabajo {orden_id} no encontrada.",
            )

        permitidos = ALLOWED_ORDER_TRANSITIONS.get(orden.estado, set())
        if payload.estado not in permitidos:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Transición de estado inválida: '{orden.estado.value}' → "
                    f"'{payload.estado.value}'. Flujo permitido: "
                    "pendiente → asignada → en_proceso → completada (o cancelada)."
                ),
            )

        if payload.estado == EstadoOrdenTrabajo.ASIGNADA and orden.tecnico_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe asignar un técnico antes de pasar la orden a estado 'asignada'.",
            )

        actualizada = self._repository.update_estado(
            orden,
            nuevo_estado=payload.estado,
            descripcion=payload.descripcion,
            commit=False,
        )

        if payload.estado == EstadoOrdenTrabajo.COMPLETADA:
            activo = self._repository.get_activo(orden.activo_id)
            if activo is not None:
                nuevas_horas = activo.horas_uso + (payload.horas_adicionales or 0)
                proximo_mtto = datetime.now(timezone.utc) + timedelta(
                    days=DIAS_PROXIMO_MANTENIMIENTO_DEFAULT
                )
                self._repository.update_activo_mantenimiento(
                    activo,
                    horas_uso=nuevas_horas,
                    proximo_mantenimiento=proximo_mtto,
                )

        self._repository.commit()
        self._repository.refresh(actualizada)
        return OrdenTrabajoRead.model_validate(actualizada)

    def generar_ordenes_preventivas(self, *, cine_id: int | None = None) -> GenerarPreventivasResponse:
        """Crea órdenes preventivas pendientes para activos vencidos o próximos (<= 7 días) sin duplicar."""
        ahora = datetime.now(timezone.utc)
        limite = ahora + timedelta(days=VENTANA_GENERACION_PREVENTIVA_DIAS)
        activos = self._activo_repository.list_vencidos_o_proximos(hasta=limite, cine_id=cine_id)

        creadas: list[OrdenTrabajoRead] = []
        omitidos = 0

        for activo in activos:
            if self._repository.has_pending_preventiva(activo.id):
                omitidos += 1
                continue

            fecha_prog = activo.proximo_mantenimiento or ahora
            orden = self._repository.create_preventiva(
                activo_id=activo.id,
                descripcion=DESCRIPCION_PREVENTIVA_DEFAULT,
                fecha_programada=fecha_prog,
                commit=False,
            )
            creadas.append(OrdenTrabajoRead.model_validate(orden))

        self._repository.commit()
        return GenerarPreventivasResponse(
            ordenes_creadas=len(creadas),
            activos_omitidos=omitidos,
            ordenes=creadas,
        )
