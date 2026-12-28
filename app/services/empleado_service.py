from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import RolEmpleado
from app.repositories.empleado_repository import EmpleadoRepository
from app.schemas.common import PaginatedResponse
from app.schemas.personal import EmpleadoCreate, EmpleadoRead, EmpleadoUpdate


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class EmpleadoService:
    """Capa de servicio para gestión de empleados y disponibilidad (Módulo 3)."""

    def __init__(self, repository: EmpleadoRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> EmpleadoService:
        return cls(repository=EmpleadoRepository(db))

    def crear_empleado(self, payload: EmpleadoCreate) -> EmpleadoRead:
        email_normalizado = str(payload.email).strip().lower()
        existente = self._repository.get_by_email(email_normalizado)
        if existente is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Ya existe un empleado registrado con el email '{email_normalizado}'.",
            )

        empleado = self._repository.create(
            nombre=payload.nombre.strip(),
            email=email_normalizado,
            rol=payload.rol,
            cine_id=payload.cine_id,
            password_hash=hash_password(payload.password),
            activo=payload.activo,
        )
        return EmpleadoRead.model_validate(empleado)

    def listar_empleados(
        self,
        *,
        rol: RolEmpleado | None = None,
        activo: bool | None = None,
        cine_id: int | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[EmpleadoRead]:
        empleados, total = self._repository.list_with_filters(
            rol=rol,
            activo=activo,
            cine_id=cine_id,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[EmpleadoRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[EmpleadoRead.model_validate(e) for e in empleados],
        )

    def obtener_empleado(self, empleado_id: int) -> EmpleadoRead:
        empleado = self._repository.get_by_id(empleado_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {empleado_id} no encontrado.",
            )
        return EmpleadoRead.model_validate(empleado)

    def actualizar_empleado(
        self,
        empleado_id: int,
        payload: EmpleadoUpdate,
    ) -> EmpleadoRead:
        empleado = self._repository.get_by_id(empleado_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {empleado_id} no encontrado.",
            )

        email_normalizado: str | None = None
        if payload.email is not None:
            email_normalizado = str(payload.email).strip().lower()
            existente = self._repository.get_by_email(email_normalizado)
            if existente is not None and existente.id != empleado.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Ya existe otro empleado registrado con el email '{email_normalizado}'.",
                )

        actualizado = self._repository.update(
            empleado,
            nombre=payload.nombre.strip() if payload.nombre is not None else None,
            email=email_normalizado,
            rol=payload.rol,
            activo=payload.activo,
            cine_id=payload.cine_id,
            update_cine_id="cine_id" in payload.model_fields_set,
        )
        return EmpleadoRead.model_validate(actualizado)

    def desactivar_empleado(self, empleado_id: int) -> EmpleadoRead:
        """Soft delete: marca activo=False sin borrar el registro."""
        empleado = self._repository.get_by_id(empleado_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {empleado_id} no encontrado.",
            )
        desactivado = self._repository.deactivate(empleado)
        return EmpleadoRead.model_validate(desactivado)

    def listar_disponibles(
        self,
        *,
        fecha_inicio: datetime,
        fecha_fin: datetime,
        rol: RolEmpleado | None = None,
        cine_id: int | None = None,
    ) -> list[EmpleadoRead]:
        """Devuelve empleados activos con el rol/sede indicados sin turnos solapados en UTC."""
        inicio_utc = _to_utc(fecha_inicio)
        fin_utc = _to_utc(fecha_fin)
        if fin_utc <= inicio_utc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="fecha_fin debe ser posterior a fecha_inicio.",
            )

        disponibles = self._repository.list_disponibles(
            fecha_inicio=inicio_utc,
            fecha_fin=fin_utc,
            rol=rol,
            cine_id=cine_id,
        )
        return [EmpleadoRead.model_validate(e) for e in disponibles]
