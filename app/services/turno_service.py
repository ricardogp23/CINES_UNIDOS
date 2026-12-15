from __future__ import annotations

from datetime import datetime, time, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import AreaTurno, EstadoTurno
from app.models.operaciones import Sala
from app.repositories.turno_repository import TurnoRepository
from app.schemas.common import PaginatedResponse
from app.schemas.personal import (
    CopiarSemanaPayload,
    CopiarSemanaResultado,
    TurnoCreate,
    TurnoLoteCreate,
    TurnoLoteError,
    TurnoLoteResultado,
    TurnoRead,
    TurnoUpdate,
    TurnoUpdateEstado,
)

ALLOWED_TURNO_TRANSITIONS: dict[EstadoTurno, set[EstadoTurno]] = {
    EstadoTurno.PROGRAMADO: {EstadoTurno.EN_CURSO, EstadoTurno.CANCELADO},
    EstadoTurno.EN_CURSO: {EstadoTurno.FINALIZADO, EstadoTurno.CANCELADO},
    EstadoTurno.FINALIZADO: set(),
    EstadoTurno.CANCELADO: set(),
}


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class TurnoService:
    """Capa de servicio para gestión de turnos RRHH con validación estricta anti-solapamiento en UTC."""

    def __init__(self, repository: TurnoRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> TurnoService:
        return cls(repository=TurnoRepository(db))

    def _validar_y_resolver_ubicacion(
        self,
        *,
        cine_id: int | None,
        sala_id: int | None,
        sala_ids: list[int] | None,
        area: AreaTurno,
    ) -> tuple[int | None, int | None, list[Sala]]:
        resolved_cine_id = cine_id

        # Combinar sala_ids y sala_id preservando orden y sin duplicados
        ids_solicitados: list[int] = []
        if sala_ids:
            for sid in sala_ids:
                if sid not in ids_solicitados:
                    ids_solicitados.append(sid)
        if sala_id is not None and sala_id not in ids_solicitados:
            ids_solicitados.insert(0, sala_id)

        # Administración cubre toda la sede (no requiere salas fijas)
        if area == AreaTurno.ADMINISTRACION and not ids_solicitados:
            if resolved_cine_id is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Debe seleccionar una sede para un turno de Administración.",
                )

        salas_objs: list[Sala] = []
        for sid in ids_solicitados:
            sala = self._repository.get_sala(sid)
            if sala is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Sala {sid} no encontrada.",
                )
            if resolved_cine_id is not None and sala.cine_id is not None and sala.cine_id != resolved_cine_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"La sala '{sala.nombre}' no pertenece a la sede indicada.",
                )
            if resolved_cine_id is None:
                resolved_cine_id = sala.cine_id
            salas_objs.append(sala)

        if resolved_cine_id is not None:
            cine = self._repository.get_cine(resolved_cine_id)
            if cine is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Sede {resolved_cine_id} no encontrada.",
                )

        if resolved_cine_id is None and not salas_objs:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe indicar al menos una sede o una sala para asignar el turno.",
            )

        resolved_sala_id = salas_objs[0].id if salas_objs else None
        return resolved_cine_id, resolved_sala_id, salas_objs

    def crear_turno(self, payload: TurnoCreate) -> TurnoRead:
        inicio_utc = _to_utc(payload.fecha_inicio)
        fin_utc = _to_utc(payload.fecha_fin)

        if fin_utc <= inicio_utc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="fecha_fin debe ser posterior a fecha_inicio.",
            )

        empleado = self._repository.get_empleado(payload.empleado_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {payload.empleado_id} no encontrado.",
            )
        if not empleado.activo:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El empleado {payload.empleado_id} está inactivo y no puede asignarse a un turno.",
            )

        resolved_cine_id, resolved_sala_id, salas_objs = self._validar_y_resolver_ubicacion(
            cine_id=payload.cine_id,
            sala_id=payload.sala_id,
            sala_ids=payload.sala_ids,
            area=payload.area,
        )

        if self._repository.has_overlapping_turno(
            empleado_id=payload.empleado_id,
            fecha_inicio=inicio_utc,
            fecha_fin=fin_utc,
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Conflicto de horario: el empleado {payload.empleado_id} ya tiene un turno "
                    f"solapado entre {inicio_utc.isoformat()} y {fin_utc.isoformat()}."
                ),
            )

        turno = self._repository.create(
            empleado_id=payload.empleado_id,
            cine_id=resolved_cine_id,
            sala_id=resolved_sala_id,
            salas_asignadas=salas_objs,
            area=payload.area,
            notas=payload.notas.strip() if payload.notas else None,
            fecha_inicio=inicio_utc,
            fecha_fin=fin_utc,
            estado=payload.estado,
        )
        return TurnoRead.model_validate(turno)

    def crear_turnos_lote(self, payload: TurnoLoteCreate) -> TurnoLoteResultado:
        """Crea múltiples turnos (ej. semana completa de un empleado) reportando conflictos sin abortar los válidos."""
        creados: list[TurnoRead] = []
        errores: list[TurnoLoteError] = []

        for idx, item in enumerate(payload.turnos):
            try:
                creado = self.crear_turno(item)
                creados.append(creado)
            except HTTPException as exc:
                errores.append(
                    TurnoLoteError(
                        indice=idx,
                        fecha_inicio=item.fecha_inicio,
                        empleado_id=item.empleado_id,
                        motivo=str(exc.detail),
                    )
                )

        return TurnoLoteResultado(creados=creados, errores=errores)

    def actualizar_turno(self, turno_id: int, payload: TurnoUpdate) -> TurnoRead:
        """Actualiza horario, sede/sala, área, empleado o notas validando cero solapamiento."""
        turno = self._repository.get_by_id(turno_id)
        if turno is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Turno {turno_id} no encontrado.",
            )

        if turno.estado in {EstadoTurno.FINALIZADO, EstadoTurno.CANCELADO}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"No se puede editar un turno en estado '{turno.estado.value}'.",
            )

        nuevo_empleado_id = payload.empleado_id if payload.empleado_id is not None else turno.empleado_id
        if payload.empleado_id is not None:
            empleado = self._repository.get_empleado(nuevo_empleado_id)
            if empleado is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Empleado {nuevo_empleado_id} no encontrado.",
                )
            if not empleado.activo:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"El empleado {nuevo_empleado_id} está inactivo.",
                )

        nueva_area = payload.area if payload.area is not None else turno.area
        fields_set = payload.model_fields_set
        nuevo_cine_id = payload.cine_id if "cine_id" in fields_set else turno.cine_id

        if "sala_ids" in fields_set:
            nuevos_sala_ids = payload.sala_ids or []
            nueva_sala_id = nuevos_sala_ids[0] if nuevos_sala_ids else None
        elif "sala_id" in fields_set:
            nueva_sala_id = payload.sala_id
            nuevos_sala_ids = [payload.sala_id] if payload.sala_id is not None else []
        elif "cine_id" in fields_set and payload.cine_id != turno.cine_id:
            nueva_sala_id = None
            nuevos_sala_ids = []
        else:
            nueva_sala_id = turno.sala_id
            nuevos_sala_ids = turno.sala_ids

        resolved_cine_id, resolved_sala_id, salas_objs = self._validar_y_resolver_ubicacion(
            cine_id=nuevo_cine_id,
            sala_id=nueva_sala_id,
            sala_ids=nuevos_sala_ids,
            area=nueva_area,
        )

        nuevo_inicio = _to_utc(payload.fecha_inicio) if payload.fecha_inicio is not None else _to_utc(turno.fecha_inicio)
        nuevo_fin = _to_utc(payload.fecha_fin) if payload.fecha_fin is not None else _to_utc(turno.fecha_fin)

        if nuevo_fin <= nuevo_inicio:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="fecha_fin debe ser posterior a fecha_inicio.",
            )

        if self._repository.has_overlapping_turno(
            empleado_id=nuevo_empleado_id,
            fecha_inicio=nuevo_inicio,
            fecha_fin=nuevo_fin,
            exclude_turno_id=turno.id,
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Conflicto de horario: el empleado ya tiene otro turno solapado en esa franja.",
            )

        turno.empleado_id = nuevo_empleado_id
        turno.cine_id = resolved_cine_id
        turno.sala_id = resolved_sala_id
        turno.salas_asignadas = salas_objs
        turno.area = nueva_area
        if "notas" in fields_set:
            turno.notas = payload.notas.strip() if payload.notas else None
        turno.fecha_inicio = nuevo_inicio
        turno.fecha_fin = nuevo_fin

        if payload.estado is not None and payload.estado != turno.estado:
            permitidos = ALLOWED_TURNO_TRANSITIONS.get(turno.estado, set())
            if payload.estado not in permitidos:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Transición de estado inválida: '{turno.estado.value}' → '{payload.estado.value}'.",
                )
            turno.estado = payload.estado

        actualizado = self._repository.update(turno)
        return TurnoRead.model_validate(actualizado)

    def copiar_semana(self, payload: CopiarSemanaPayload) -> CopiarSemanaResultado:
        """Clona los turnos no cancelados de una semana de una sede hacia otra semana."""
        cine = self._repository.get_cine(payload.cine_id)
        if cine is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sede {payload.cine_id} no encontrada.",
            )

        delta_dias = (payload.semana_destino_inicio - payload.semana_origen_inicio).days
        if delta_dias == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La semana destino debe ser distinta a la semana origen.",
            )

        origen_desde = datetime.combine(payload.semana_origen_inicio, time.min, tzinfo=timezone.utc)
        origen_hasta = origen_desde + timedelta(days=7)

        turnos_origen, _ = self._repository.list_with_filters(
            cine_id=payload.cine_id,
            empleado_id=payload.empleado_id,
            fecha_desde=origen_desde,
            fecha_hasta=origen_hasta - timedelta(seconds=1),
            limit=500,
            offset=0,
        )

        creados: list[TurnoRead] = []
        omitidos = 0
        delta = timedelta(days=delta_dias)

        for t in turnos_origen:
            if t.estado == EstadoTurno.CANCELADO:
                continue
            empleado = self._repository.get_empleado(t.empleado_id)
            if empleado is None or not empleado.activo:
                omitidos += 1
                continue

            nuevo_inicio = _to_utc(t.fecha_inicio) + delta
            nuevo_fin = _to_utc(t.fecha_fin) + delta

            if self._repository.has_overlapping_turno(
                empleado_id=t.empleado_id,
                fecha_inicio=nuevo_inicio,
                fecha_fin=nuevo_fin,
            ):
                omitidos += 1
                continue

            nuevo = self._repository.create(
                empleado_id=t.empleado_id,
                cine_id=t.cine_id or payload.cine_id,
                sala_id=t.sala_id,
                salas_asignadas=list(t.salas_asignadas),
                area=t.area,
                notas=t.notas,
                fecha_inicio=nuevo_inicio,
                fecha_fin=nuevo_fin,
                estado=EstadoTurno.PROGRAMADO,
            )
            creados.append(TurnoRead.model_validate(nuevo))

        return CopiarSemanaResultado(
            creados=len(creados),
            omitidos_solapamiento=omitidos,
            turnos=creados,
        )

    def listar_turnos(
        self,
        *,
        empleado_id: int | None = None,
        cine_id: int | None = None,
        sala_id: int | None = None,
        area: AreaTurno | None = None,
        estado: EstadoTurno | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[TurnoRead]:
        desde_utc = _to_utc(fecha_desde) if fecha_desde is not None else None
        hasta_utc = _to_utc(fecha_hasta) if fecha_hasta is not None else None

        if desde_utc is not None and hasta_utc is not None and hasta_utc < desde_utc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="fecha_hasta debe ser mayor o igual a fecha_desde.",
            )

        turnos, total = self._repository.list_with_filters(
            empleado_id=empleado_id,
            cine_id=cine_id,
            sala_id=sala_id,
            area=area,
            estado=estado,
            fecha_desde=desde_utc,
            fecha_hasta=hasta_utc,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[TurnoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[TurnoRead.model_validate(t) for t in turnos],
        )

    def obtener_turno(self, turno_id: int) -> TurnoRead:
        turno = self._repository.get_by_id(turno_id)
        if turno is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Turno {turno_id} no encontrado.",
            )
        return TurnoRead.model_validate(turno)

    def listar_agenda_empleado(
        self,
        empleado_id: int,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[TurnoRead]:
        empleado = self._repository.get_empleado(empleado_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {empleado_id} no encontrado.",
            )

        turnos, total = self._repository.list_by_empleado(
            empleado_id=empleado_id,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[TurnoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[TurnoRead.model_validate(t) for t in turnos],
        )

    def cambiar_estado(
        self,
        turno_id: int,
        payload: TurnoUpdateEstado,
    ) -> TurnoRead:
        turno = self._repository.get_by_id(turno_id)
        if turno is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Turno {turno_id} no encontrado.",
            )

        permitidos = ALLOWED_TURNO_TRANSITIONS.get(turno.estado, set())
        if payload.estado not in permitidos:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Transición de estado inválida: '{turno.estado.value}' → "
                    f"'{payload.estado.value}'. Flujo permitido: "
                    "programado → en_curso → finalizado (o cancelado desde programado/en_curso)."
                ),
            )

        actualizado = self._repository.update_estado(turno, payload.estado)
        return TurnoRead.model_validate(actualizado)
