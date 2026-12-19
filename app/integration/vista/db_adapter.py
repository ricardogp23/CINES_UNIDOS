from __future__ import annotations

import logging
import re
from datetime import datetime
from decimal import Decimal

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine, URL
from sqlalchemy.exc import SQLAlchemyError

from app.integration.vista.base import (
    VentaCruda,
    VistaConfigError,
    VistaFetchError,
    VistaSource,
    parse_vista_datetime,
)

logger = logging.getLogger(__name__)

_FORBIDDEN_SQL_PATTERN = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|EXEC|EXECUTE|MERGE)\b",
    re.IGNORECASE,
)

# Referencia SQL Server (VISTAHO / VISTADB) para entregar a TI de Cines Unidos:
# SELECT
#   CAST(t.TransI_lgnNumber AS VARCHAR(40)) + '-' + CAST(t.TransI_intSequence AS VARCHAR(10)) AS external_id,
#   t.TransI_dtmDateTime AS fecha,
#   ABS(CAST(t.TransI_curValueEach * t.TransI_decNoOfItems AS DECIMAL(12,2))) AS monto,
#   t.Item_strItemId AS producto_sku,
#   c.Cinema_strID AS cine_id,
#   ABS(CAST(t.TransI_decNoOfItems AS INT)) AS cantidad,
#   'USD' AS moneda,
#   CASE WHEN t.TransI_decNoOfItems < 0 THEN 'anulacion' ELSE 'venta' END AS tipo_transaccion,
#   CAST(t.TransI_lgnNumber AS VARCHAR(40)) AS vista_order_id
# FROM dbo.vw_CinesUnidos_ConcessionSales t
# JOIN dbo.tblCinema c ON c.Cinema_strID = t.Cinema_strID
# WHERE t.TransI_dtmDateTime >= :since AND t.TransI_dtmDateTime < :until

SUPPORTED_DIALECTS = {
    "postgresql": "postgresql+psycopg2",
    "mssql_pyodbc": "mssql+pyodbc",
    "mssql_pymssql": "mssql+pymssql",
}


class VistaDbAdapter(VistaSource):
    """Adapter de SOLO LECTURA contra BD de VISTA (soporta PostgreSQL y SQL Server MSSQL)."""

    def __init__(
        self,
        *,
        host: str,
        port: int,
        database: str,
        user: str,
        password: str,
        query: str,
        dialect: str = "postgresql",
        odbc_driver: str = "ODBC Driver 18 for SQL Server",
        engine: Engine | None = None,
    ) -> None:
        self._query = query.strip()
        if not self._query:
            raise VistaConfigError("VISTA_DB_QUERY no está configurado para VistaDbAdapter.")

        self._validate_readonly_query(self._query)

        self._dialect = (dialect or "postgresql").strip().lower()
        if self._dialect not in SUPPORTED_DIALECTS:
            raise VistaConfigError(
                f"VISTA_DB_DIALECT inválido: '{dialect}'. Valores: {sorted(SUPPORTED_DIALECTS)}."
            )

        if engine is not None:
            self._engine = engine
            self._owns_engine = False
            return

        missing = [
            name
            for name, val in (
                ("VISTA_DB_HOST", host),
                ("VISTA_DB_NAME", database),
                ("VISTA_DB_USER", user),
                ("VISTA_DB_PASSWORD", password),
            )
            if not str(val).strip()
        ]
        if missing:
            raise VistaConfigError(
                f"Configuración incompleta para VistaDbAdapter; faltan: {', '.join(missing)}"
            )

        query_params: dict[str, str] = {}
        if self._dialect == "mssql_pyodbc":
            query_params = {
                "driver": odbc_driver,
                "TrustServerCertificate": "yes",
                "ApplicationIntent": "ReadOnly",
            }

        url = URL.create(
            drivername=SUPPORTED_DIALECTS[self._dialect],
            username=user,
            password=password,
            host=host,
            port=port,
            database=database,
            query=query_params or None,
        )
        exec_opts = {"postgresql_readonly": True} if self._dialect == "postgresql" else {}
        self._engine = create_engine(
            url,
            pool_pre_ping=True,
            future=True,
            execution_options=exec_opts,
        )
        self._owns_engine = True

    @staticmethod
    def _validate_readonly_query(query: str) -> None:
        normalized = query.lstrip()
        if not (
            normalized.upper().startswith("SELECT")
            or normalized.upper().startswith("WITH")
        ):
            raise VistaConfigError(
                "VISTA_DB_QUERY debe ser una consulta de solo lectura (SELECT o WITH)."
            )
        if _FORBIDDEN_SQL_PATTERN.search(normalized):
            raise VistaConfigError(
                "VISTA_DB_QUERY contiene palabras clave de escritura prohibidas en modo solo lectura."
            )

    def fetch_sales(self, since: datetime, until: datetime) -> list[VentaCruda]:
        since_utc = parse_vista_datetime(since)
        until_utc = parse_vista_datetime(until)
        is_pg = self._engine.dialect.name.startswith("postgresql")

        try:
            conn_ctx = (
                self._engine.connect().execution_options(postgresql_readonly=True)
                if is_pg
                else self._engine.connect()
            )
            with conn_ctx as conn:
                if self._engine.dialect.name.startswith("mssql"):
                    conn.execute(text("SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED"))
                rows = conn.execute(
                    text(self._query),
                    {"since": since_utc, "until": until_utc},
                ).mappings().all()
        except SQLAlchemyError as exc:
            logger.exception("Error ejecutando consulta solo lectura contra BD VISTA")
            raise VistaFetchError(f"Error consultando BD VISTA: {exc}") from exc
        finally:
            if self._owns_engine:
                self._engine.dispose()

        ventas: list[VentaCruda] = []
        for idx, row in enumerate(rows, start=1):
            try:
                qty_raw = row.get("cantidad") if hasattr(row, "get") else 1
                moneda_raw = row.get("moneda") if hasattr(row, "get") else "USD"
                tipo_raw = row.get("tipo_transaccion") if hasattr(row, "get") else "venta"
                order_raw = row.get("vista_order_id") if hasattr(row, "get") else None
                ventas.append(
                    VentaCruda(
                        external_id=str(row["external_id"]).strip(),
                        fecha=parse_vista_datetime(row["fecha"]),
                        monto=Decimal(str(row["monto"])),
                        producto_sku=str(row["producto_sku"]).strip(),
                        cine_id=int(row["cine_id"]),
                        cantidad=max(1, int(qty_raw or 1)),
                        moneda=str(moneda_raw or "USD").strip().upper()[:8],
                        tipo_transaccion="anulacion" if str(tipo_raw).strip().lower() == "anulacion" else "venta",
                        vista_order_id=str(order_raw).strip() if order_raw else None,
                    )
                )
            except (KeyError, ValueError) as exc:
                logger.exception("Fila %s inválida al mapear resultado de BD VISTA", idx)
                raise VistaFetchError(f"Fila {idx} inválida en resultado de BD VISTA: {exc}") from exc

        return ventas
