from datetime import date, datetime

from pydantic import BaseModel, EmailStr, Field

from app.models.enums import AreaTurno, EstadoTurno, RolEmpleado
from app.schemas.common import ORMBaseSchema


class EmpleadoBase(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    nombre: str = Field(..., min_length=1, max_length=120)
    email: EmailStr
    rol: RolEmpleado
    activo: bool = True


class EmpleadoCreate(EmpleadoBase):
    password: str = Field(..., min_length=6, max_length=128)


class EmpleadoUpdate(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    email: EmailStr | None = None
    rol: RolEmpleado | None = None
    activo: bool | None = None


class EmpleadoRead(ORMBaseSchema):
    id: int
    cine_id: int | None = None
    nombre: str
    email: str
    rol: RolEmpleado
    activo: bool


class TurnoBase(BaseModel):
    empleado_id: int = Field(..., gt=0)
    cine_id: int | None = Field(default=None, gt=0)
    sala_id: int | None = Field(default=None, gt=0)
    sala_ids: list[int] = Field(default_factory=list)
    area: AreaTurno = AreaTurno.SALA
    notas: str | None = Field(default=None, max_length=255)
    fecha_inicio: datetime
    fecha_fin: datetime
    estado: EstadoTurno = EstadoTurno.PROGRAMADO


class TurnoCreate(TurnoBase):
    pass


class TurnoUpdateEstado(BaseModel):
    estado: EstadoTurno = Field(
        ...,
        description="Flujo permitido: programado → en_curso → finalizado (o cancelado desde programado/en_curso).",
    )


class TurnoUpdate(BaseModel):
    empleado_id: int | None = Field(default=None, gt=0)
    cine_id: int | None = Field(default=None, gt=0)
    sala_id: int | None = Field(default=None, gt=0)
    sala_ids: list[int] | None = None
    area: AreaTurno | None = None
    notas: str | None = Field(default=None, max_length=255)
    fecha_inicio: datetime | None = None
    fecha_fin: datetime | None = None
    estado: EstadoTurno | None = None


class TurnoRead(TurnoBase, ORMBaseSchema):
    id: int


class TurnoLoteCreate(BaseModel):
    turnos: list[TurnoCreate] = Field(..., min_length=1, max_length=100)


class TurnoLoteError(BaseModel):
    indice: int
    fecha_inicio: datetime
    empleado_id: int
    motivo: str


class TurnoLoteResultado(BaseModel):
    creados: list[TurnoRead]
    errores: list[TurnoLoteError]


class CopiarSemanaPayload(BaseModel):
    cine_id: int = Field(..., gt=0)
    semana_origen_inicio: date
    semana_destino_inicio: date
    empleado_id: int | None = Field(default=None, gt=0)


class CopiarSemanaResultado(BaseModel):
    creados: int
    omitidos_solapamiento: int
    turnos: list[TurnoRead]
