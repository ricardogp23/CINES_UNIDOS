from __future__ import annotations

import logging
import time
import uuid
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

import httpx

from app.integration.vista.base import (
    FuncionVistaCruda,
    ItemCatalogoVistaCrudo,
    ResumenTaquillaVistaCrudo,
    VentaCruda,
    VistaConfigError,
    VistaFetchError,
    VistaSource,
    parse_vista_datetime,
)

logger = logging.getLogger(__name__)


class VistaConnectAdapter(VistaSource):
    """Adapter nativo de SOLO LECTURA para Vista Connect API / Vista Cloud OCAPI.

    Usa cabeceras estándar de Vista (`connectApiToken`, `tenantId`, `correlationId`)
    para consumir cartelera/funciones, catálogo de caramelería, ventas POS y resumen de taquilla
    sin interferir con la facturación ni las cajas de VISTA.
    """

    def __init__(
        self,
        *,
        base_url: str,
        connect_token: str,
        tenant_id: str = "",
        cinema_code_to_id: dict[str, int] | None = None,
        timeout_seconds: float = 20.0,
        max_retries: int = 3,
        client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self._base_url = base_url.strip().rstrip("/")
        if not self._base_url:
            raise VistaConfigError("VISTA_CONNECT_BASE_URL no está configurado para VistaConnectAdapter.")
        self._token = connect_token.strip()
        if not self._token:
            raise VistaConfigError("VISTA_CONNECT_TOKEN no está configurado para VistaConnectAdapter.")
        self._tenant_id = tenant_id.strip()
        self._cinema_map = {k.strip().upper(): v for k, v in (cinema_code_to_id or {}).items()}
        self._timeout = timeout_seconds
        self._max_retries = max(1, max_retries)
        self._external_client = client
        self._sleep = sleep_fn

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/json",
            "connectApiToken": self._token,
            "Authorization": f"Bearer {self._token}",
            "correlationId": str(uuid.uuid4()),
        }
        if self._tenant_id:
            headers["tenantId"] = self._tenant_id
        return headers

    def _get_json(self, path: str, params: dict[str, str] | None = None) -> Any:
        url = f"{self._base_url}/{path.lstrip('/')}"
        headers = self._headers()
        last_error: Exception | None = None

        for attempt in range(1, self._max_retries + 1):
            try:
                if self._external_client is not None:
                    resp = self._external_client.get(
                        url, params=params, headers=headers, timeout=self._timeout
                    )
                else:
                    with httpx.Client(timeout=self._timeout) as client:
                        resp = client.get(url, params=params, headers=headers)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_error = exc
                if attempt < self._max_retries:
                    self._sleep(float(2 ** (attempt - 1)))
                    continue
                raise VistaFetchError(
                    f"Error de red/timeout consultando Vista Connect ({path}): {exc}"
                ) from exc

            if resp.status_code in {401, 403}:
                raise VistaFetchError(
                    f"Credenciales rechazadas por Vista Connect (HTTP {resp.status_code} en {path})."
                )
            if resp.status_code >= 500:
                last_error = RuntimeError(f"HTTP {resp.status_code}")
                if attempt < self._max_retries:
                    self._sleep(float(2 ** (attempt - 1)))
                    continue
                raise VistaFetchError(
                    f"Vista Connect devolvió HTTP {resp.status_code} en {path}."
                )
            if resp.status_code >= 400:
                raise VistaFetchError(
                    f"Error cliente HTTP {resp.status_code} en Vista Connect ({path}): {resp.text[:300]}"
                )
            return resp.json()

        raise VistaFetchError(f"No se pudo consultar Vista Connect ({path}): {last_error}")

    def _resolve_cine_id(self, raw_cinema_id: Any) -> int:
        if raw_cinema_id is None:
            return 0
        key = str(raw_cinema_id).strip().upper()
        if key in self._cinema_map:
            return self._cinema_map[key]
        try:
            return int(key)
        except ValueError:
            return 0

    @staticmethod
    def _extract_money(item: dict[str, Any], *keys: str) -> Decimal:
        for k in keys:
            if k in item and item[k] is not None:
                val = Decimal(str(item[k]))
                if "Cents" in k or "cents" in k:
                    return (val / Decimal("100")).quantize(Decimal("0.01"))
                return val.quantize(Decimal("0.01"))
        return Decimal("0.00")

    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        since_utc = parse_vista_datetime(since)
        until_utc = parse_vista_datetime(until)
        payload = self._get_json(
            "/concessions/sales",
            params={"since": since_utc.isoformat(), "until": until_utc.isoformat()},
        )
        raw_items = (
            payload.get("value")
            or payload.get("items")
            or payload.get("orders")
            or payload.get("sales")
            or payload.get("data")
            if isinstance(payload, dict)
            else payload
        )
        if not isinstance(raw_items, list):
            raise VistaFetchError("Vista Connect no devolvió una lista válida de ventas de caramelería.")

        ventas: list[VentaCruda] = []
        for idx, item in enumerate(raw_items, start=1):
            if not isinstance(item, dict):
                continue
            ext_id = str(
                item.get("external_id")
                or item.get("TransactionId")
                or item.get("OrderItemId")
                or f"VST-{idx}"
            ).strip()
            fecha_raw = (
                item.get("fecha")
                or item.get("TransactionTime")
                or item.get("BusinessDate")
                or since_utc
            )
            sku = str(
                item.get("producto_sku")
                or item.get("ItemId")
                or item.get("VistaItemCode")
                or ""
            ).strip()
            if not sku:
                continue
            cine_id = self._resolve_cine_id(item.get("cine_id") or item.get("CinemaId"))
            if cine_id <= 0:
                continue
            monto = self._extract_money(item, "monto", "TotalAmount", "PriceInCents", "Amount")
            qty = max(1, int(item.get("cantidad") or item.get("Quantity") or 1))
            is_refund = bool(item.get("IsRefund") or item.get("tipo_transaccion") == "anulacion")
            order_id = item.get("vista_order_id") or item.get("OrderId") or item.get("BookingId")

            ventas.append(
                VentaCruda(
                    external_id=ext_id,
                    fecha=parse_vista_datetime(fecha_raw),
                    monto=abs(monto),
                    producto_sku=sku,
                    cine_id=cine_id,
                    cantidad=qty,
                    moneda=str(item.get("moneda") or item.get("CurrencyCode") or "USD").upper()[:8],
                    tipo_transaccion="anulacion" if is_refund else "venta",
                    vista_order_id=str(order_id).strip() if order_id else None,
                )
            )
        return ventas

    def fetch_sessions(self, since: datetime, until: datetime) -> list[FuncionVistaCruda]:
        since_utc = parse_vista_datetime(since)
        until_utc = parse_vista_datetime(until)
        payload = self._get_json(
            "/sessions",
            params={"since": since_utc.isoformat(), "until": until_utc.isoformat()},
        )
        raw_items = (
            payload.get("value")
            or payload.get("sessions")
            or payload.get("Sessions")
            or payload.get("data")
            if isinstance(payload, dict)
            else payload
        )
        if not isinstance(raw_items, list):
            raise VistaFetchError("Vista Connect no devolvió una lista válida de sesiones/funciones.")

        sesiones: list[FuncionVistaCruda] = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            session_id = str(item.get("vista_session_id") or item.get("ID") or item.get("SessionId") or "").strip()
            titulo = str(item.get("pelicula_titulo") or item.get("FilmTitle") or item.get("Title") or "").strip()
            showtime = item.get("inicio_utc") or item.get("Showtime")
            if not session_id or not titulo or not showtime:
                continue
            cinema_code = str(item.get("vista_cinema_code") or item.get("CinemaId") or "").strip() or None
            cine_id = self._resolve_cine_id(item.get("cine_id") or cinema_code)
            capacidad = int(item.get("capacidad_sala") or item.get("TotalSeats") or 0)
            disponibles = item.get("SeatsAvailable")
            vendidos = item.get("boletos_vendidos") or item.get("SoldCount")
            if vendidos is None and disponibles is not None and capacidad > 0:
                vendidos = max(0, capacidad - int(disponibles))
            sesiones.append(
                FuncionVistaCruda(
                    vista_session_id=session_id,
                    pelicula_titulo=titulo[:200],
                    inicio_utc=parse_vista_datetime(showtime),
                    fin_utc=parse_vista_datetime(item["fin_utc"]) if item.get("fin_utc") else None,
                    cine_id=cine_id if cine_id > 0 else None,
                    vista_cinema_code=cinema_code,
                    vista_screen_number=str(
                        item.get("vista_screen_number") or item.get("ScreenNumber") or ""
                    ).strip() or None,
                    vista_film_code=str(
                        item.get("vista_film_code") or item.get("ScheduledFilmId") or item.get("FilmId") or ""
                    ).strip() or None,
                    formato=str(item.get("formato") or item.get("FormatCode") or "").strip() or None,
                    idioma=str(item.get("idioma") or item.get("Language") or "").strip() or None,
                    capacidad_sala=max(0, capacidad),
                    boletos_vendidos=max(0, int(vendidos or 0)),
                    recaudacion_usd=self._extract_money(item, "recaudacion_usd", "BoxOfficeUsd", "BoxOfficeInCents"),
                    recaudacion_bs=self._extract_money(item, "recaudacion_bs", "BoxOfficeBs"),
                    estado=str(item.get("estado") or "programada"),
                )
            )
        return sesiones

    def fetch_concession_items(self) -> list[ItemCatalogoVistaCrudo]:
        payload = self._get_json("/concessions/items")
        raw_items = (
            payload.get("ConcessionItems")
            or payload.get("items")
            or payload.get("value")
            if isinstance(payload, dict)
            else payload
        )
        if not isinstance(raw_items, list):
            return []
        items: list[ItemCatalogoVistaCrudo] = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            code = str(item.get("Id") or item.get("ItemId") or item.get("vista_item_code") or "").strip()
            name = str(item.get("Description") or item.get("Name") or item.get("nombre") or "").strip()
            if not code or not name:
                continue
            items.append(
                ItemCatalogoVistaCrudo(
                    vista_item_code=code[:64],
                    nombre=name[:120],
                    precio_usd=self._extract_money(item, "precio_usd", "PriceInCents", "Price"),
                    vista_cinema_code=str(item.get("CinemaId") or "").strip() or None,
                    es_combo=bool(item.get("IsPackage") or item.get("IsCombo") or item.get("es_combo")),
                    categoria_vista=str(item.get("HeadOfficeItemCode") or item.get("Category") or "").strip() or None,
                )
            )
        return items

    def fetch_box_office(self, fecha: date) -> list[ResumenTaquillaVistaCrudo]:
        since = datetime(fecha.year, fecha.month, fecha.day, tzinfo=timezone.utc)
        until = since + timedelta(days=1)
        sesiones = self.fetch_sessions(since, until)
        grouped: dict[tuple[int | None, str | None], dict[str, Any]] = {}
        for s in sesiones:
            key = (s.cine_id, s.vista_cinema_code)
            agg = grouped.setdefault(
                key,
                {
                    "funciones": 0,
                    "boletos": 0,
                    "capacidad": 0,
                    "usd": Decimal("0.00"),
                    "bs": Decimal("0.00"),
                },
            )
            agg["funciones"] += 1
            agg["boletos"] += s.boletos_vendidos
            agg["capacidad"] += s.capacidad_sala
            agg["usd"] += s.recaudacion_usd
            agg["bs"] += s.recaudacion_bs
        return [
            ResumenTaquillaVistaCrudo(
                fecha=fecha,
                cine_id=k[0],
                vista_cinema_code=k[1],
                funciones_programadas=v["funciones"],
                boletos_vendidos=v["boletos"],
                capacidad_total=v["capacidad"],
                recaudacion_taquilla_usd=v["usd"],
                recaudacion_taquilla_bs=v["bs"],
            )
            for k, v in grouped.items()
        ]
