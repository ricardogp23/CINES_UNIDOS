from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Iterable, Mapping
from datetime import datetime
from decimal import Decimal
from typing import Any

from app.repositories.pos_repository import POSRepository
from app.schemas.pos import RegistroVentaPOSCreate, RegistroVentaPOSRead


class POSAdapter(ABC):
    """Contrato desacoplado (Adapter Pattern) para traducir payloads de cualquier POS externo."""

    @abstractmethod
    def parse_record(self, raw_payload: Mapping[str, Any]) -> RegistroVentaPOSCreate:
        """Transforma un registro crudo del proveedor POS en el schema canónico interno."""


class StandardJSONPOSAdapter(POSAdapter):
    """Adaptador de referencia para feeds JSON estándar de cajas POS."""

    def parse_record(self, raw_payload: Mapping[str, Any]) -> RegistroVentaPOSCreate:
        return RegistroVentaPOSCreate(
            external_id=str(raw_payload["external_id"]),
            fecha=datetime.fromisoformat(str(raw_payload["fecha"])),
            monto=Decimal(str(raw_payload["monto"])),
            producto_sku=str(raw_payload["producto_sku"]),
            cine_id=int(raw_payload["cine_id"]),
        )


class POSIngestionPipeline:
    """Orquesta la ingesta desacoplada usando un POSAdapter sin acoplar el dominio al proveedor."""

    def __init__(self, adapter: POSAdapter, repository: POSRepository) -> None:
        self._adapter = adapter
        self._repository = repository

    def ingest_batch(self, raw_records: Iterable[Mapping[str, Any]]) -> list[RegistroVentaPOSRead]:
        ingested: list[RegistroVentaPOSRead] = []
        for raw in raw_records:
            canonical = self._adapter.parse_record(raw)
            entity, _created = self._repository.create_if_not_exists(canonical)
            ingested.append(RegistroVentaPOSRead.model_validate(entity))
        return ingested
