from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal


class VistaConfigError(RuntimeError):
    """Error lanzado cuando el adapter VISTA no está configurado correctamente."""


class VistaFetchError(RuntimeError):
    """Error lanzado cuando falla la lectura o extracción de datos desde VISTA."""


@dataclass(frozen=True, slots=True)
class VentaCruda:
    """Representación canónica e inmutable de una venta extraída desde cualquier fuente VISTA."""

    external_id: str
    fecha: datetime
    monto: Decimal
    producto_sku: str
    cine_id: int
    cantidad: int = 1
    moneda: str = "USD"
    tipo_transaccion: str = "venta"
    vista_order_id: str | None = None


@dataclass(frozen=True, slots=True)
class FuncionVistaCruda:
    """Representación canónica de una función/sesión de cartelera extraída de VISTA."""

    vista_session_id: str
    pelicula_titulo: str
    inicio_utc: datetime
    cine_id: int | None = None
    vista_cinema_code: str | None = None
    vista_screen_number: str | None = None
    vista_film_code: str | None = None
    formato: str | None = None
    idioma: str | None = None
    fin_utc: datetime | None = None
    capacidad_sala: int = 0
    boletos_vendidos: int = 0
    recaudacion_usd: Decimal = Decimal("0.00")
    recaudacion_bs: Decimal = Decimal("0.00")
    estado: str = "programada"


@dataclass(frozen=True, slots=True)
class ItemCatalogoVistaCrudo:
    """Ítem de caramelería/concesiones obtenido desde el catálogo de VISTA."""

    vista_item_code: str
    nombre: str
    precio_usd: Decimal
    vista_cinema_code: str | None = None
    es_combo: bool = False
    categoria_vista: str | None = None


@dataclass(frozen=True, slots=True)
class ResumenTaquillaVistaCrudo:
    """Consolidado diario de taquilla y asistencia por sede proveniente de VISTA."""

    fecha: date
    cine_id: int | None = None
    vista_cinema_code: str | None = None
    funciones_programadas: int = 0
    boletos_vendidos: int = 0
    capacidad_total: int = 0
    recaudacion_taquilla_usd: Decimal = Decimal("0.00")
    recaudacion_taquilla_bs: Decimal = Decimal("0.00")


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
    """Interfaz del Adapter Pattern para fuentes intercambiables de datos VISTA."""

    @abstractmethod
    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        """Obtiene las ventas de caramelería registradas en el rango [since, until] en UTC."""

    def fetch_sessions(self, since: datetime, until: datetime) -> list[FuncionVistaCruda]:
        """Opcional: obtiene cartelera, horarios y ocupación por sala desde VISTA."""
        return []

    def fetch_concession_items(self) -> list[ItemCatalogoVistaCrudo]:
        """Opcional: obtiene catálogo de ítems/combos de caramelería desde VISTA."""
        return []

    def fetch_box_office(self, fecha: date) -> list[ResumenTaquillaVistaCrudo]:
        """Opcional: obtiene resumen diario de taquilla por sede desde VISTA."""
        return []
