from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import datetime
from decimal import Decimal
from typing import Any

import httpx

from app.integration.vista.base import (
    VentaCruda,
    VistaConfigError,
    VistaFetchError,
    VistaSource,
    parse_vista_datetime,
)

logger = logging.getLogger(__name__)


class VistaApiAdapter(VistaSource):
    """Adapter HTTP hacia la API de VISTA con autenticación configurable y backoff exponencial."""

    def __init__(
        self,
        *,
        api_url: str,
        auth_type: str = "bearer",
        token: str = "",
        api_key_header: str = "X-API-Key",
        timeout_seconds: float = 15.0,
        max_retries: int = 3,
        client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self._api_url = api_url.strip()
        if not self._api_url:
            raise VistaConfigError("VISTA_API_URL no está configurado para VistaApiAdapter.")

        self._auth_type = auth_type.strip().lower()
        if self._auth_type not in {"bearer", "api_key"}:
            raise VistaConfigError(
                f"VISTA_API_AUTH_TYPE inválido: '{auth_type}'. Use 'bearer' o 'api_key'."
            )

        self._token = token.strip()
        if not self._token:
            raise VistaConfigError("VISTA_API_TOKEN no está configurado para VistaApiAdapter.")

        self._api_key_header = api_key_header.strip() or "X-API-Key"
        self._timeout = timeout_seconds
        self._max_retries = max(1, max_retries)
        self._external_client = client
        self._sleep = sleep_fn

    def _build_headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self._auth_type == "bearer":
            headers["Authorization"] = f"Bearer {self._token}"
        else:
            headers[self._api_key_header] = self._token
        return headers

    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        since_utc = parse_vista_datetime(since)
        until_utc = parse_vista_datetime(until)
        params = {
            "since": since_utc.isoformat(),
            "until": until_utc.isoformat(),
        }
        headers = self._build_headers()

        last_error: Exception | None = None
        for attempt in range(1, self._max_retries + 1):
            try:
                response = self._do_get(params=params, headers=headers)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_error = exc
                logger.warning(
                    "Timeout/red consultando API VISTA (intento %s/%s): %s",
                    attempt,
                    self._max_retries,
                    exc,
                )
                if attempt < self._max_retries:
                    self._sleep(float(2 ** (attempt - 1)))
                    continue
                raise VistaFetchError(
                    f"Error de red/timeout al consultar API VISTA tras {self._max_retries} intentos: {exc}"
                ) from exc

            if response.status_code in {401, 403}:
                raise VistaFetchError(
                    f"Autenticación rechazada por API VISTA (HTTP {response.status_code})."
                )

            if response.status_code >= 500:
                last_error = RuntimeError(f"HTTP {response.status_code}")
                logger.warning(
                    "Error %s de servidor en API VISTA (intento %s/%s)",
                    response.status_code,
                    attempt,
                    self._max_retries,
                )
                if attempt < self._max_retries:
                    self._sleep(float(2 ** (attempt - 1)))
                    continue
                raise VistaFetchError(
                    f"API VISTA devolvió HTTP {response.status_code} tras {self._max_retries} intentos."
                )

            if response.status_code >= 400:
                raise VistaFetchError(
                    f"Error cliente HTTP {response.status_code} en API VISTA: {response.text}"
                )

            return self._parse_payload(response.json())

        raise VistaFetchError(f"No se pudo obtener respuesta de API VISTA: {last_error}")

    def _do_get(
        self,
        *,
        params: dict[str, str],
        headers: dict[str, str],
    ) -> httpx.Response:
        if self._external_client is not None:
            return self._external_client.get(
                self._api_url,
                params=params,
                headers=headers,
                timeout=self._timeout,
            )
        with httpx.Client(timeout=self._timeout) as client:
            return client.get(self._api_url, params=params, headers=headers)

    @staticmethod
    def _parse_payload(payload: Any) -> list[VentaCruda]:
        if isinstance(payload, dict):
            raw_items = payload.get("items") or payload.get("sales") or payload.get("data")
        else:
            raw_items = payload

        if not isinstance(raw_items, list):
            raise VistaFetchError("La API VISTA no devolvió una lista JSON válida de ventas.")

        ventas: list[VentaCruda] = []
        for idx, item in enumerate(raw_items, start=1):
            if not isinstance(item, dict):
                raise VistaFetchError(f"Elemento #{idx} inválido en respuesta de API VISTA.")
            try:
                ventas.append(
                    VentaCruda(
                        external_id=str(item["external_id"]).strip(),
                        fecha=parse_vista_datetime(item["fecha"]),
                        monto=Decimal(str(item["monto"])),
                        producto_sku=str(item["producto_sku"]).strip(),
                        cine_id=int(item["cine_id"]),
                        cantidad=max(1, int(item.get("cantidad") or 1)),
                        moneda=str(item.get("moneda") or "USD").strip().upper()[:8],
                        tipo_transaccion=(
                            "anulacion"
                            if str(item.get("tipo_transaccion") or "").strip().lower() == "anulacion"
                            else "venta"
                        ),
                        vista_order_id=(
                            str(item["vista_order_id"]).strip()
                            if item.get("vista_order_id")
                            else None
                        ),
                    )
                )
            except (KeyError, ValueError) as exc:
                raise VistaFetchError(
                    f"Error normalizando venta #{idx} desde API VISTA: {exc}"
                ) from exc
        return ventas
