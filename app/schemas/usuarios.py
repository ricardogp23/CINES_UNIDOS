from pydantic import BaseModel, Field

from app.models.enums import RolEmpleado
from app.schemas.common import ORMBaseSchema


class PermisoOverrideInput(BaseModel):
    modulo: str = Field(..., min_length=1, max_length=50)
    accion: str = Field(..., min_length=1, max_length=50)
    permitido: bool


class PermisoOverrideRead(PermisoOverrideInput, ORMBaseSchema):
    id: int


class UsuarioCreate(BaseModel):
    nombre: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=255)
    rol: RolEmpleado
    cine_id: int | None = Field(default=None, gt=0)
    password: str | None = Field(
        default=None,
        min_length=6,
        max_length=128,
        description="Si se omite, se genera una contraseña temporal y se activa debe_cambiar_password=True.",
    )
    permisos: list[PermisoOverrideInput] = Field(default_factory=list)


class UsuarioUpdate(BaseModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    rol: RolEmpleado | None = None
    cine_id: int | None = Field(default=None, gt=0)


class UsuarioEstadoUpdate(BaseModel):
    activo: bool


class UsuarioRead(ORMBaseSchema):
    id: int
    cine_id: int | None = None
    nombre: str
    email: str
    rol: RolEmpleado
    activo: bool
    debe_cambiar_password: bool


class UsuarioCreateResponse(UsuarioRead):
    password_temporal: str | None = None
    permisos_efectivos: dict[str, list[str]]


class UsuarioDetalleRead(UsuarioRead):
    permisos_efectivos: dict[str, list[str]]
    overrides: list[PermisoOverrideRead]


class ResetPasswordResponse(BaseModel):
    empleado_id: int
    email: str
    password_temporal: str
    debe_cambiar_password: bool = True


class UsuarioPermisosRead(BaseModel):
    empleado_id: int
    rol: RolEmpleado
    permisos_efectivos: dict[str, list[str]]
    overrides: list[PermisoOverrideRead]


class UsuarioPermisosUpdate(BaseModel):
    overrides: list[PermisoOverrideInput]
