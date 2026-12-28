from __future__ import annotations

from collections.abc import Callable, Sequence
import os
from threading import Lock
import time

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session, make_transient

from app.core.permisos import permisos_efectivos
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.enums import RolEmpleado
from app.models.personal import Empleado
from app.repositories.usuario_repository import UsuarioRepository

bearer_scheme = HTTPBearer(auto_error=False)

# Caché ligero en memoria (30 s) para evitar golpear Supabase/PostgreSQL en cada request autenticado.
# Se desactiva automáticamente bajo pytest para mantener determinismo absoluto en pruebas.
_AUTH_CACHE_TTL = 30.0
_AUTH_CACHE: dict[int, tuple[float, Empleado, dict[str, list[str]]]] = {}
_AUTH_CACHE_LOCK = Lock()


def invalidate_auth_cache(empleado_id: int | None = None) -> None:
    """Invalida la caché de autenticación de un usuario específico o de todos."""
    with _AUTH_CACHE_LOCK:
        if empleado_id is None:
            _AUTH_CACHE.clear()
        else:
            _AUTH_CACHE.pop(empleado_id, None)


def _snapshot_empleado(empleado: Empleado) -> Empleado:
    """Crea una copia ligera y desacoplada de la sesión SQLAlchemy para lectura segura."""
    snap = Empleado(
        id=empleado.id,
        cine_id=empleado.cine_id,
        nombre=empleado.nombre,
        email=empleado.email,
        rol=empleado.rol,
        password_hash=empleado.password_hash,
        activo=empleado.activo,
        debe_cambiar_password=empleado.debe_cambiar_password,
    )
    make_transient(snap)
    return snap


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Empleado:
    """Valida el JWT Bearer, carga Empleado + overrides y cachea permisos efectivos."""
    unauthorized_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No autenticado o token inválido",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthorized_exc

    try:
        payload = decode_access_token(credentials.credentials)
        sub = payload.get("sub")
        if sub is None:
            raise unauthorized_exc
        empleado_id = int(sub)
    except (ValueError, TypeError):
        raise unauthorized_exc

    use_cache = os.getenv("PYTEST_CURRENT_TEST") is None
    now = time.monotonic()

    if use_cache:
        with _AUTH_CACHE_LOCK:
            cached = _AUTH_CACHE.get(empleado_id)
            if cached is not None and (now - cached[0]) < _AUTH_CACHE_TTL:
                _, cached_emp, cached_permisos = cached
                if not cached_emp.activo:
                    raise unauthorized_exc
                request.state.permisos_efectivos = cached_permisos
                return cached_emp

    empleado = UsuarioRepository(db).get_by_id_with_permisos(empleado_id)
    if empleado is None or not empleado.activo:
        if use_cache:
            invalidate_auth_cache(empleado_id)
        raise unauthorized_exc

    resolved = permisos_efectivos(empleado)
    request.state.permisos_efectivos = resolved

    if use_cache:
        snap = _snapshot_empleado(empleado)
        with _AUTH_CACHE_LOCK:
            _AUTH_CACHE[empleado_id] = (now, snap, resolved)

    return empleado


def get_request_permisos(
    request: Request,
    current_user: Empleado = Depends(get_current_user),
) -> dict[str, list[str]]:
    cached = getattr(request.state, "permisos_efectivos", None)
    if isinstance(cached, dict):
        return cached
    resolved = permisos_efectivos(current_user)
    request.state.permisos_efectivos = resolved
    return resolved


def require_permission(modulo: str, accion: str) -> Callable[[Request, Empleado], Empleado]:
    """Dependency factory granular basada en (modulo, accion) con caché por request."""

    def _permission_checker(
        request: Request,
        current_user: Empleado = Depends(get_current_user),
    ) -> Empleado:
        efectivos = get_request_permisos(request, current_user)
        if accion not in efectivos.get(modulo, []):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permiso requerido: '{modulo}:{accion}'.",
            )
        return current_user

    return _permission_checker


def require_roles(roles: Sequence[RolEmpleado | str]) -> Callable[[Empleado], Empleado]:
    """Dependency factory legacy por rol (mantenida por compatibilidad durante la transición)."""
    allowed = {r.value if isinstance(r, RolEmpleado) else str(r) for r in roles}

    def _role_checker(current_user: Empleado = Depends(get_current_user)) -> Empleado:
        if current_user.rol.value not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tiene permisos suficientes para realizar esta acción.",
            )
        return current_user

    return _role_checker


# --- Alcance multi-sede vs. Corporativo (cine_id = None => Corporativo) ---


def is_corporativo(user: Empleado) -> bool:
    """True si el usuario tiene acceso corporativo (todas las sedes)."""
    return user.cine_id is None


def resolve_cine_scope(user: Empleado, requested_cine_id: int | None) -> int | None:
    """Devuelve el cine_id efectivo para consultas/reportes según el alcance del usuario.

    - Usuario corporativo (`cine_id is None`): respeta el `requested_cine_id` (o `None` para todas).
    - Usuario asignado a una sede (`cine_id is not None`): siempre fuerza su `user.cine_id`.
    """
    if user.cine_id is not None:
        return user.cine_id
    return requested_cine_id


def assert_corporativo(user: Empleado, detail: str | None = None) -> None:
    """Exige acceso corporativo para operaciones globales del circuito."""
    if user.cine_id is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail or "Esta acción está restringida a usuarios con acceso corporativo.",
        )


def assert_cine_access(
    user: Empleado,
    target_cine_id: int | None,
    detail: str | None = None,
) -> None:
    """Valida que un usuario asignado a sede solo opere sobre su propia sede."""
    if user.cine_id is None:
        return
    if target_cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail or "No tiene permisos para acceder o modificar información de otra sede.",
        )


def assert_sala_access(db: Session, user: Empleado, sala_id: int | None) -> None:
    """Valida que la sala pertenezca a la sede del usuario (si el usuario es de sede)."""
    if user.cine_id is None or sala_id is None:
        return
    from app.models.operaciones import Sala

    sala = db.get(Sala, sala_id)
    if sala is not None and sala.cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para operar en salas de otra sede.",
        )


def assert_almacen_access(db: Session, user: Empleado, almacen_id: int | None) -> None:
    """Valida acceso a un almacén físico cuando el usuario está restringido a una sede."""
    if user.cine_id is None or almacen_id is None:
        return
    from app.models.inventario import Almacen

    almacen = db.get(Almacen, almacen_id)
    if (
        almacen is not None
        and not almacen.es_virtual
        and not almacen.es_transito
        and almacen.cine_id is not None
        and almacen.cine_id != user.cine_id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para operar en almacenes de otra sede.",
        )


def assert_producto_access(db: Session, user: Empleado, producto_id: int) -> None:
    """Valida que un producto asignado a sede pertenezca a la sede del usuario."""
    if user.cine_id is None:
        return
    from app.models.inventario import Producto

    producto = db.get(Producto, producto_id)
    if producto is not None and producto.cine_id is not None and producto.cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a productos de otra sede.",
        )


def assert_incidencia_access(db: Session, user: Empleado, incidencia_id: int) -> None:
    """Valida que la incidencia pertenezca a una sala de la sede del usuario."""
    if user.cine_id is None:
        return
    from app.models.operaciones import Incidencia, Sala

    incidencia = db.get(Incidencia, incidencia_id)
    if incidencia is None:
        return
    sala = db.get(Sala, incidencia.sala_id)
    if sala is not None and sala.cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a incidencias de otra sede.",
        )


def assert_activo_access(db: Session, user: Empleado, activo_id: int) -> None:
    """Valida que el activo pertenezca a una sala de la sede del usuario."""
    if user.cine_id is None:
        return
    from app.models.mantenimiento import Activo
    from app.models.operaciones import Sala

    activo = db.get(Activo, activo_id)
    if activo is None:
        return
    sala = db.get(Sala, activo.sala_id)
    if sala is not None and sala.cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a equipos de otra sede.",
        )


def assert_orden_access(db: Session, user: Empleado, orden_id: int) -> None:
    """Valida que la orden de trabajo corresponda a un activo de la sede del usuario."""
    if user.cine_id is None:
        return
    from app.models.mantenimiento import Activo, OrdenDeTrabajo
    from app.models.operaciones import Sala

    orden = db.get(OrdenDeTrabajo, orden_id)
    if orden is None:
        return
    activo = db.get(Activo, orden.activo_id)
    if activo is None:
        return
    sala = db.get(Sala, activo.sala_id)
    if sala is not None and sala.cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a órdenes de otra sede.",
        )


def assert_documento_access(db: Session, user: Empleado, documento_id: int) -> None:
    """Valida que el documento de inventario involucre al menos un almacén de la sede del usuario."""
    if user.cine_id is None:
        return
    from app.models.inventario import Almacen, DocumentoInventario

    doc = db.get(DocumentoInventario, documento_id)
    if doc is None:
        return
    almacen_origen = db.get(Almacen, doc.almacen_origen_id) if doc.almacen_origen_id else None
    almacen_destino = db.get(Almacen, doc.almacen_destino_id) if doc.almacen_destino_id else None
    cines_involucrados = {
        a.cine_id
        for a in (almacen_origen, almacen_destino)
        if a is not None and a.cine_id is not None
    }
    if cines_involucrados and user.cine_id not in cines_involucrados:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a documentos de inventario de otra sede.",
        )


def assert_record_cine_access(
    db: Session,
    user: Empleado,
    model_cls: type,
    record_id: int,
    *,
    cine_attr: str = "cine_id",
) -> None:
    """Valida que un registro con atributo `cine_id` pertenezca a la sede del usuario."""
    if user.cine_id is None:
        return
    record = db.get(model_cls, record_id)
    if record is None:
        return
    target_cine_id = getattr(record, cine_attr, None)
    if target_cine_id is not None and target_cine_id != user.cine_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder o modificar información de otra sede.",
        )
