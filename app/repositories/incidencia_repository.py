from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.enums import EstadoOrdenTrabajo, TipoActivo
from app.models.mantenimiento import Activo, OrdenDeTrabajo
from app.models.operaciones import Cine, Incidencia, IncidenciaBitacora, IncidenciaEstado, Sala
from app.models.personal import Empleado
from app.repositories.base import BaseRepository


class IncidenciaRepository(BaseRepository[Incidencia]):
    """Capa de acceso a datos para Incidencias, estatus configurables y bitácora operativa."""

    def __init__(self, db: Session) -> None:
        super().__init__(db=db, model=Incidencia)

    @staticmethod
    def _detail_options():
        return (
            selectinload(Incidencia.ordenes_de_trabajo).selectinload(OrdenDeTrabajo.activo),
            selectinload(Incidencia.sala).selectinload(Sala.cine),
            selectinload(Incidencia.empleado_reporta),
            selectinload(Incidencia.responsable),
            selectinload(Incidencia.bitacora),
        )

    # --- Estatus configurables (equivalente a ticket_estados en Venelectronics) ---

    def list_estados(self, *, include_inactive: bool = False) -> list[IncidenciaEstado]:
        stmt = select(IncidenciaEstado)
        if not include_inactive:
            stmt = stmt.where(IncidenciaEstado.activo.is_(True))
        stmt = stmt.order_by(IncidenciaEstado.orden.asc(), IncidenciaEstado.id.asc())
        return list(self._db.scalars(stmt).all())

    def get_estado_by_codigo(self, codigo: str) -> IncidenciaEstado | None:
        stmt = select(IncidenciaEstado).where(IncidenciaEstado.codigo == codigo.strip().lower())
        return self._db.scalar(stmt)

    def get_estado_by_id(self, estado_id: int) -> IncidenciaEstado | None:
        return self._db.get(IncidenciaEstado, estado_id)

    def create_estado(
        self,
        *,
        codigo: str,
        nombre: str,
        color: str,
        es_cierre: bool,
        orden: int,
    ) -> IncidenciaEstado:
        estado = IncidenciaEstado(
            codigo=codigo,
            nombre=nombre,
            color=color,
            es_cierre=es_cierre,
            orden=orden,
            activo=True,
        )
        self._db.add(estado)
        self._db.commit()
        self._db.refresh(estado)
        return estado

    def update_estado_config(
        self,
        estado_obj: IncidenciaEstado,
        *,
        nombre: str | None = None,
        color: str | None = None,
        es_cierre: bool | None = None,
        orden: int | None = None,
        activo: bool | None = None,
    ) -> IncidenciaEstado:
        if nombre is not None:
            estado_obj.nombre = nombre
        if color is not None:
            estado_obj.color = color
        if es_cierre is not None:
            estado_obj.es_cierre = es_cierre
        if orden is not None:
            estado_obj.orden = orden
        if activo is not None:
            estado_obj.activo = activo
        self._db.add(estado_obj)
        self._db.commit()
        self._db.refresh(estado_obj)
        return estado_obj

    # --- Incidencias ---

    def create(
        self,
        *,
        sala_id: int,
        empleado_reporta_id: int,
        asunto: str,
        descripcion: str,
        prioridad: str = "media",
        responsable_id: int | None = None,
        responsable_nombre: str | None = None,
        estado: str = "abierta",
        equipos_afectados: list[dict[str, Any]] | None = None,
        commit: bool = True,
    ) -> Incidencia:
        incidencia = Incidencia(
            sala_id=sala_id,
            empleado_reporta_id=empleado_reporta_id,
            asunto=asunto,
            prioridad=prioridad,
            responsable_id=responsable_id,
            responsable_nombre=responsable_nombre,
            descripcion=descripcion,
            estado=estado,
            equipos_afectados=equipos_afectados or [],
        )
        self._db.add(incidencia)
        if commit:
            self._db.commit()
            self._db.refresh(incidencia)
        else:
            self._db.flush()
        return incidencia

    def get_by_id(self, entity_id: int) -> Incidencia | None:
        stmt = (
            select(Incidencia)
            .options(*self._detail_options())
            .where(Incidencia.id == entity_id)
            .execution_options(populate_existing=True)
        )
        return self._db.scalar(stmt)

    def list_by_sala(
        self,
        sala_id: int,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Incidencia], int]:
        return self.list_with_filters(sala_id=sala_id, limit=limit, offset=offset)

    def list_with_filters(
        self,
        *,
        cine_id: int | None = None,
        sala_id: int | None = None,
        estado: str | None = None,
        prioridad: str | None = None,
        q: str | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Incidencia], int]:
        filters = []
        if cine_id is not None:
            filters.append(Sala.cine_id == cine_id)
        if sala_id is not None:
            filters.append(Incidencia.sala_id == sala_id)
        if estado and estado.strip():
            filters.append(Incidencia.estado == estado.strip().lower())
        if prioridad and prioridad.strip():
            filters.append(Incidencia.prioridad == prioridad.strip().lower())
        if fecha_desde is not None:
            filters.append(Incidencia.created_at >= fecha_desde)
        if fecha_hasta is not None:
            filters.append(Incidencia.created_at <= fecha_hasta)
        if q and q.strip():
            raw = q.strip().lstrip("#")
            patron = f"%{raw}%"
            search_clauses = [
                Incidencia.asunto.ilike(patron),
                Incidencia.descripcion.ilike(patron),
                Incidencia.responsable_nombre.ilike(patron),
                Sala.nombre.ilike(patron),
                Cine.nombre.ilike(patron),
                cast(Incidencia.id, String).ilike(patron),
            ]
            if raw.isdigit():
                search_clauses.append(Incidencia.id == int(raw))
            filters.append(or_(*search_clauses))

        base_from = (
            select(Incidencia.id)
            .join(Sala, Incidencia.sala_id == Sala.id)
            .join(Cine, Sala.cine_id == Cine.id)
            .where(*filters)
        )
        count_stmt = select(func.count()).select_from(base_from.subquery())
        total = int(self._db.scalar(count_stmt) or 0)

        items_stmt = (
            select(Incidencia)
            .join(Sala, Incidencia.sala_id == Sala.id)
            .join(Cine, Sala.cine_id == Cine.id)
            .options(*self._detail_options())
            .where(*filters)
            .order_by(Incidencia.created_at.desc(), Incidencia.id.desc())
            .limit(limit)
            .offset(offset)
        )
        items = list(self._db.scalars(items_stmt).all())
        return items, total

    def update_fields(
        self,
        incidencia: Incidencia,
        *,
        estado: str | None = None,
        prioridad: str | None = None,
        responsable_id: int | None = None,
        responsable_nombre: str | None = None,
        update_responsable: bool = False,
        asunto: str | None = None,
        descripcion: str | None = None,
        commit: bool = True,
    ) -> Incidencia:
        if estado is not None:
            incidencia.estado = estado
        if prioridad is not None:
            incidencia.prioridad = prioridad
        if update_responsable:
            incidencia.responsable_id = responsable_id
            incidencia.responsable_nombre = responsable_nombre
        if asunto is not None:
            incidencia.asunto = asunto
        if descripcion is not None:
            incidencia.descripcion = descripcion
        self._db.add(incidencia)
        if commit:
            self._db.commit()
            self._db.refresh(incidencia)
        else:
            self._db.flush()
        return incidencia

    def delete_incidencia(self, incidencia: Incidencia) -> None:
        self._db.delete(incidencia)
        self._db.commit()

    def add_bitacora(
        self,
        *,
        incidencia_id: int,
        autor_id: int | None,
        autor_nombre: str,
        autor_rol: str | None,
        tipo_evento: str,
        mensaje: str,
        estado_anterior: str | None = None,
        estado_nuevo: str | None = None,
        commit: bool = True,
    ) -> IncidenciaBitacora:
        entry = IncidenciaBitacora(
            incidencia_id=incidencia_id,
            autor_id=autor_id,
            autor_nombre=autor_nombre,
            autor_rol=autor_rol,
            tipo_evento=tipo_evento,
            estado_anterior=estado_anterior,
            estado_nuevo=estado_nuevo,
            mensaje=mensaje,
        )
        self._db.add(entry)
        if commit:
            self._db.commit()
            self._db.refresh(entry)
        else:
            self._db.flush()
        return entry

    # --- Consultas auxiliares ---

    def get_sala(self, sala_id: int) -> Sala | None:
        return self._db.get(Sala, sala_id)

    def get_cine(self, cine_id: int) -> Cine | None:
        return self._db.get(Cine, cine_id)

    def get_empleado(self, empleado_id: int) -> Empleado | None:
        return self._db.get(Empleado, empleado_id)

    def get_activo_by_id(self, activo_id: int) -> Activo | None:
        return self._db.get(Activo, activo_id)

    def get_activo_by_sala_and_tipo(self, sala_id: int, tipo: TipoActivo) -> Activo | None:
        stmt = (
            select(Activo)
            .where(Activo.sala_id == sala_id, Activo.tipo == tipo)
            .order_by(Activo.id.asc())
            .limit(1)
        )
        return self._db.scalar(stmt)

    def create_orden_de_trabajo(
        self,
        *,
        activo_id: int,
        incidencia_id: int,
        descripcion: str,
        fecha_programada: datetime,
        estado: EstadoOrdenTrabajo = EstadoOrdenTrabajo.PENDIENTE,
        commit: bool = False,
    ) -> OrdenDeTrabajo:
        orden = OrdenDeTrabajo(
            activo_id=activo_id,
            incidencia_id=incidencia_id,
            tecnico_id=None,
            descripcion=descripcion,
            estado=estado,
            fecha_programada=fecha_programada,
        )
        self._db.add(orden)
        if commit:
            self._db.commit()
            self._db.refresh(orden)
        else:
            self._db.flush()
        return orden

    def commit(self) -> None:
        self._db.commit()

    def refresh(self, instance: Incidencia) -> None:
        self._db.refresh(instance)
