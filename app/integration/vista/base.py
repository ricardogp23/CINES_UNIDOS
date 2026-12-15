from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal


class VistaConfigError(RuntimeError):
    """Error lanzado cuando el adapter VISTA no está configurado correctamente."""


class VistaFetchError(RuntimeError):
    """Error lanzado cuando falla la lectura o extracción de ventas desde VISTA."""


@dataclass(frozen=True, slots=True)
class VentaCruda:
    """Representación canónica e inmutable de una venta extraída desde cualquier fuente VISTA."""

    external_id: str
    fecha: datetime
    monto: Decimal
    producto_sku: str
    cine_id: int


def parse_vista_datetime(value: str | datetime) -> datetime:
    """Normaliza fechas ISO 8601 o 'YYYY-MM-DD HH:MM:SS' a datetime timezone-aware UTC."""
    if isinstance(value, datetime):
        dt = value
    else:
        raw = value.strip()
        if raw.endswith("Z"):
            raw = f"{raw[:-1]}+00:00"
        dt = datetime.fromisoformat(raw)

    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class VistaSource(ABC):
    """Interfaz del Adapter Pattern para fuentes intercambiables de ventas VISTA."""

    @abstractmethod
    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        """Obtiene las ventas registradas en el rango [since, until] en UTC."""
