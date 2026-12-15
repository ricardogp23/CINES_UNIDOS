from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field, RootModel

from app.schemas.common import ORMBaseSchema


class RegistroVentaPOSBase(BaseModel):
    external_id: str = Field(..., min_length=1, max_length=120)
    fecha: datetime
    monto: Decimal = Field(..., ge=Decimal("0.00"), max_digits=12, decimal_places=2)
    producto_sku: str = Field(..., min_length=1, max_length=64)
    cine_id: int = Field(..., gt=0)


class RegistroVentaPOSCreate(RegistroVentaPOSBase):
    pass


class RegistroVentaPOSRead(RegistroVentaPOSBase, ORMBaseSchema):
    id: int


class IngestaPOSRequest(RootModel[list[RegistroVentaPOSCreate]]):
    """Recibe una lista JSON directa de registros POS: [{external_id, fecha, monto, producto_sku, cine_id}]."""


class IngestaPOSResponse(BaseModel):
    insertados: int
    duplicados: int
    errores: int
