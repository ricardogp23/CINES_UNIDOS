from __future__ import annotations

import csv
import shutil
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

from app.integration.vista.base import (
    VentaCruda,
    VistaConfigError,
    VistaFetchError,
    VistaSource,
    parse_vista_datetime,
)

REQUIRED_COLUMNS = {"external_id", "fecha", "monto", "producto_sku", "cine_id"}


class VistaCsvAdapter(VistaSource):
    """Adapter que ingesta ventas desde un CSV y mueve el archivo procesado a processed/ con timestamp."""

    def __init__(
        self,
        csv_path: str | Path,
        processed_dir: str | Path | None = None,
    ) -> None:
        raw_path = str(csv_path).strip()
        if not raw_path:
            raise VistaConfigError("VISTA_CSV_PATH no está configurado para VistaCsvAdapter.")

        self._csv_path = Path(raw_path)
        self._processed_dir = (
            Path(str(processed_dir).strip())
            if processed_dir and str(processed_dir).strip()
            else self._csv_path.parent / "processed"
        )

    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        if not self._csv_path.exists() or not self._csv_path.is_file():
            raise VistaConfigError(f"Archivo CSV de VISTA no encontrado: {self._csv_path}")

        since_utc = parse_vista_datetime(since)
        until_utc = parse_vista_datetime(until)

        ventas: list[VentaCruda] = []
        seen_ids: set[str] = set()

        with self._csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            fieldnames = set(reader.fieldnames or [])
            missing = REQUIRED_COLUMNS - fieldnames
            if missing:
                raise VistaFetchError(
                    f"El archivo CSV {self._csv_path.name} no contiene las columnas obligatorias: "
                    f"{sorted(missing)}"
                )

            for line_num, row in enumerate(reader, start=2):
                ext_id = (row.get("external_id") or "").strip()
                if not ext_id:
                    raise VistaFetchError(f"Fila {line_num}: external_id vacío.")
                if ext_id in seen_ids:
                    raise VistaFetchError(
                        f"Duplicado detectado en el mismo archivo CSV (fila {line_num}): "
                        f"external_id='{ext_id}'."
                    )
                seen_ids.add(ext_id)

                try:
                    fecha = parse_vista_datetime(row["fecha"] or "")
                    monto = Decimal((row["monto"] or "").strip())
                    cine_id = int((row["cine_id"] or "").strip())
                except (ValueError, InvalidOperation) as exc:
                    raise VistaFetchError(
                        f"Error parseando fila {line_num} del CSV {self._csv_path.name}: {exc}"
                    ) from exc

                sku = (row.get("producto_sku") or "").strip()
                if not sku:
                    raise VistaFetchError(f"Fila {line_num}: producto_sku vacío.")

                if since_utc <= fecha <= until_utc:
                    qty = max(1, int((row.get("cantidad") or "1").strip() or "1"))
                    moneda = ((row.get("moneda") or "USD").strip() or "USD").upper()[:8]
                    tipo_tx = (
                        "anulacion"
                        if (row.get("tipo_transaccion") or "").strip().lower() == "anulacion"
                        else "venta"
                    )
                    order_id = (row.get("vista_order_id") or "").strip() or None
                    ventas.append(
                        VentaCruda(
                            external_id=ext_id,
                            fecha=fecha,
                            monto=monto,
                            producto_sku=sku,
                            cine_id=cine_id,
                            cantidad=qty,
                            moneda=moneda,
                            tipo_transaccion=tipo_tx,
                            vista_order_id=order_id,
                        )
                    )

        self._archive_file()
        return ventas

    def _archive_file(self) -> Path:
        self._processed_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        destination = self._processed_dir / f"{self._csv_path.stem}_{stamp}{self._csv_path.suffix}"
        shutil.move(str(self._csv_path), str(destination))
        return destination
