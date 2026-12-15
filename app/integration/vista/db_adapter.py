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
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE)\b",
    re.IGNORECASE,
)


class VistaDbAdapter(VistaSource):
    """Adapter de SOLO LECTURA contra la base de datos de VISTA."""

    def __init__(
        self,
        *,
        host: str,
        port: int,
        database: str,
        user: str,
        password: str,
        query: str,
        engine: Engine | None = None,
    ) -> None:
        self._query = query.strip()
        if not self._query:
            raise VistaConfigError("VISTA_DB_QUERY no está configurado para VistaDbAdapter.")

        self._validate_readonly_query(self._query)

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

        url = URL.create(
            drivername="postgresql+psycopg2",
            username=user,
            password=password,
            host=host,
            port=port,
            database=database,
        )
        self._engine = create_engine(
            url,
            pool_pre_ping=True,
            future=True,
            execution_options={"postgresql_readonly": True},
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

        try:
            with self._engine.connect().execution_options(
                postgresql_readonly=True
            ) as conn:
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
                ventas.append(
                    VentaCruda(
                        external_id=str(row["external_id"]).strip(),
                        fecha=parse_vista_datetime(row["fecha"]),
                        monto=Decimal(str(row["monto"])),
                        producto_sku=str(row["producto_sku"]).strip(),
                        cine_id=int(row["cine_id"]),
                    )
                )
            except (KeyError, ValueError) as exc:
                logger.exception("Fila %s inválida al mapear resultado de BD VISTA", idx)
                raise VistaFetchError(f"Fila {idx} inválida en resultado de BD VISTA: {exc}") from exc

        return ventas
