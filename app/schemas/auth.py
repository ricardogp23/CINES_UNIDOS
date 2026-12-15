from pydantic import BaseModel, Field

from app.models.enums import RolEmpleado


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    rol: RolEmpleado
    nombre: str
    debe_cambiar_password: bool = False
    permisos_efectivos: dict[str, list[str]] = Field(default_factory=dict)


class CambiarPasswordRequest(BaseModel):
    password_actual: str = Field(..., min_length=1, max_length=128)
    password_nueva: str = Field(..., min_length=6, max_length=128)


class CambiarPasswordObligatorioRequest(BaseModel):
    password_nueva: str = Field(..., min_length=6, max_length=128)
