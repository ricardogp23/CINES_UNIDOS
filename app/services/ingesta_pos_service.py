from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.repositories.registro_venta_pos_repository import RegistroVentaPOSRepository
from app.schemas.pos import IngestaPOSRequest, IngestaPOSResponse


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class IngestaPOSService:
    """Capa de servicio idempotente para ingesta de ventas POS sin tocar inventario."""

    def __init__(self, repository: RegistroVentaPOSRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> IngestaPOSService:
        return cls(repository=RegistroVentaPOSRepository(db))

    def procesar_ingesta(self, payload: IngestaPOSRequest) -> IngestaPOSResponse:
        insertados = 0
        duplicados = 0
        errores = 0
        seen_external_ids: set[str] = set()

        for item in payload.root:
            ext_id = item.external_id.strip()
            if ext_id in seen_external_ids:
                duplicados += 1
                continue

            try:
                with self._repository.db.begin_nested():
                    if self._repository.get_by_external_id(ext_id) is not None:
                        duplicados += 1
                        seen_external_ids.add(ext_id)
                        continue

                    if self._repository.get_cine(item.cine_id) is None:
                        errores += 1
                        continue

                    self._repository.create(
                        external_id=ext_id,
                        fecha=_to_utc(item.fecha),
                        monto=item.monto,
                        producto_sku=item.producto_sku.strip(),
                        cine_id=item.cine_id,
                        cantidad=item.cantidad,
                        moneda=item.moneda.strip().upper(),
                        tasa_bcv_aplicada=item.tasa_bcv_aplicada,
                        tipo_transaccion=item.tipo_transaccion,
                        vista_order_id=item.vista_order_id.strip() if item.vista_order_id else None,
                        commit=False,
                    )
                    insertados += 1
                    seen_external_ids.add(ext_id)
            except SQLAlchemyError:
                errores += 1

        self._repository.db.commit()
        return IngestaPOSResponse(
            insertados=insertados,
            duplicados=duplicados,
            errores=errores,
        )
