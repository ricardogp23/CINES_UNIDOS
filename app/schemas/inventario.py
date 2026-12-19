from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.models.enums import CategoriaProducto, TipoMovimiento
from app.schemas.common import ORMBaseSchema

EstadoStock = Literal["agotado", "critico", "proximo", "normal"]


class ProductoBase(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    nombre: str = Field(..., min_length=1, max_length=120)
    descripcion: str | None = Field(default=None, max_length=255)
    foto_url: str | None = Field(default=None, max_length=500)
    categoria: CategoriaProducto
    precio: Decimal = Field(..., gt=Decimal("0.00"), max_digits=10, decimal_places=2)
    precio_bs: Decimal | None = Field(default=None, ge=Decimal("0.00"), max_digits=14, decimal_places=2)
    stock_actual: int = Field(default=0, ge=0)
    stock_minimo: int = Field(default=0, ge=0)
    vista_item_code: str | None = Field(default=None, max_length=64)
    es_combo: bool = False


class ProductoCreate(ProductoBase):
    pass


class ProductoUpdate(BaseModel):
    cine_id: int | None = Field(default=None, gt=0)
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    descripcion: str | None = Field(default=None, max_length=255)
    foto_url: str | None = Field(default=None, max_length=500)
    categoria: CategoriaProducto | None = None
    precio: Decimal | None = Field(default=None, gt=Decimal("0.00"), max_digits=10, decimal_places=2)
    precio_bs: Decimal | None = Field(default=None, ge=Decimal("0.00"), max_digits=14, decimal_places=2)
    stock_actual: int | None = Field(default=None, ge=0)
    stock_minimo: int | None = Field(default=None, ge=0)
    vista_item_code: str | None = Field(default=None, max_length=64)
    es_combo: bool | None = None


class ProductoRead(ProductoBase, ORMBaseSchema):
    id: int


class ProductoSedeStockRead(BaseModel):
    producto_id: int
    cine_id: int | None = None
    sede_nombre: str
    sede_ciudad: str | None = None
    precio: Decimal
    precio_bs: Decimal | None = None
    stock_actual: int
    stock_minimo: int
    stock_deposito: int = 0
    stock_carameleria: int = 0
    stock_cuarto_frio: int = 0
    stock_en_transito: int = 0
    estado_stock: EstadoStock


class ProductoConsolidadoRead(BaseModel):
    clave: str
    nombre: str
    descripcion: str | None = None
    foto_url: str | None = None
    categoria: CategoriaProducto
    precio_min: Decimal
    precio_max: Decimal
    precio_bs_min: Decimal | None = None
    precio_bs_max: Decimal | None = None
    stock_total: int
    stock_minimo_total: int
    stock_en_transito_red: int = 0
    estado_general: EstadoStock
    total_sedes: int
    sedes_agotado: int
    sedes_critico: int
    sedes_proximo: int
    sedes_normal: int
    sedes: list[ProductoSedeStockRead] = Field(default_factory=list)


class ProductoConsolidadoResponse(BaseModel):
    total_productos_unicos: int
    total_registros_sede: int
    stock_total_red: int
    stock_en_transito_total: int = 0
    productos_con_critico: int
    productos_agotados: int
    productos_proximo: int
    productos_normales: int
    items: list[ProductoConsolidadoRead] = Field(default_factory=list)


class MovimientoBase(BaseModel):
    producto_id: int = Field(..., gt=0)
    empleado_id: int = Field(..., gt=0)
    tipo: TipoMovimiento
    cantidad: int


class MovimientoCreate(MovimientoBase):
    pass


class MovimientoRead(MovimientoBase, ORMBaseSchema):
    id: int
    created_at: datetime
    cine_id: int | None = None
    sede_nombre: str | None = None
    producto_nombre: str | None = None


# Alias de compatibilidad con el esqueleto inicial
MovimientoInventarioBase = MovimientoBase
MovimientoInventarioCreate = MovimientoCreate
MovimientoInventarioRead = MovimientoRead
