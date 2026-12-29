from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.enums import (
    EstadoDocumentoInventario,
    RolEmpleado,
    TipoAlmacen,
    TipoMovimiento,
    TipoOperacionInventario,
)
from app.models.inventario import (
    Almacen,
    DocumentoInventario,
    DocumentoInventarioLinea,
    MovimientoInventario,
    Producto,
    StockAlmacen,
)
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.models.pos import ProductoRecetaBOM
from app.schemas.common import PaginatedResponse
from app.schemas.inventario_erp import (
    AlmacenCreate,
    AlmacenRead,
    AlmacenUpdate,
    AprovisionarAlmacenesResultado,
    AuditoriaTransitoERP,
    ConteoFisicoRequest,
    ConteoFisicoResultado,
    DocumentoInventarioCreate,
    DocumentoInventarioRead,
    DocumentoLineaRead,
    ItemEnTransitoRead,
    KardexMovimientoRead,
    RecepcionTransitoRequest,
    ResumenInventarioERP,
    ReversoDocumentoRequest,
    StockAlmacenRead,
)
from app.services.bcv_service import get_tasa_bcv_from_db

Q2 = Decimal("0.01")
Q4 = Decimal("0.0001")

PREFIJO_CORRELATIVO: dict[TipoOperacionInventario, str] = {
    TipoOperacionInventario.RECEPCION: "REC",
    TipoOperacionInventario.TRASLADO_INTERNO: "TRI",
    TipoOperacionInventario.TRANSFERENCIA_SEDE: "TRF",
    TipoOperacionInventario.SALIDA_POS: "POS",
    TipoOperacionInventario.CONSUMO_INTERNO: "CON",
    TipoOperacionInventario.MERMA: "MER",
    TipoOperacionInventario.AJUSTE_FISICO: "AJU",
    TipoOperacionInventario.REVERSO: "REV",
}


def _d2(val: Decimal | float | int | None) -> Decimal:
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(Q2, rounding=ROUND_HALF_UP)


def _d4(val: Decimal | float | int | None) -> Decimal:
    if val is None:
        return Decimal("0.0000")
    return Decimal(str(val)).quantize(Q4, rounding=ROUND_HALF_UP)


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class InventarioERPService:
    """Motor ERP de inventario de doble partida con almacenes por sede y control de tránsito."""

    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> InventarioERPService:
        return cls(db)

    # ------------------------------------------------------------------
    # Helpers internos de catálogos, tasa BCV y bloqueo de stock
    # ------------------------------------------------------------------
    def _tasa_bcv(self) -> tuple[Decimal, str | None]:
        try:
            snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
            return _d4(snap.tasa_usd), snap.fecha
        except Exception:
            return Decimal("0.0000"), None

    def _get_almacen_by_codigo(self, codigo: str) -> Almacen:
        alm = self.db.execute(select(Almacen).where(Almacen.codigo == codigo)).scalar_one_or_none()
        if alm is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Ubicación de sistema '{codigo}' no encontrada. Ejecute migraciones Alembic.",
            )
        return alm

    def _get_almacen(self, almacen_id: int) -> Almacen:
        alm = self.db.get(Almacen, almacen_id)
        if alm is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Almacén {almacen_id} no encontrado.",
            )
        return alm

    def _next_correlativo(self, tipo: TipoOperacionInventario) -> str:
        prefijo = PREFIJO_CORRELATIVO[tipo]
        year = datetime.now().year
        patron = f"{prefijo}-{year}-%"
        total = (
            self.db.execute(
                select(func.count(DocumentoInventario.id)).where(
                    DocumentoInventario.correlativo.like(patron)
                )
            ).scalar_one()
            or 0
        )
        seq = total + 1
        while True:
            cand = f"{prefijo}-{year}-{seq:05d}"
            exists = self.db.execute(
                select(DocumentoInventario.id).where(DocumentoInventario.correlativo == cand)
            ).scalar_one_or_none()
            if exists is None:
                return cand
            seq += 1

    def _lock_or_create_stock(
        self,
        *,
        almacen_id: int,
        producto_id: int,
        lote: str,
        fecha_vencimiento: date | None = None,
        costo_inicial: Decimal | None = None,
    ) -> StockAlmacen:
        lote_norm = (lote or "GENERAL").strip().upper()
        stmt = (
            select(StockAlmacen)
            .where(
                StockAlmacen.almacen_id == almacen_id,
                StockAlmacen.producto_id == producto_id,
                StockAlmacen.lote == lote_norm,
            )
            .with_for_update()
        )
        stock = self.db.execute(stmt).scalar_one_or_none()
        if stock is not None:
            if fecha_vencimiento and stock.fecha_vencimiento is None:
                stock.fecha_vencimiento = fecha_vencimiento
            return stock

        prod = self.db.get(Producto, producto_id)
        costo = _d4(costo_inicial if costo_inicial is not None else (prod.precio if prod else Decimal("0")))
        stock = StockAlmacen(
            almacen_id=almacen_id,
            producto_id=producto_id,
            lote=lote_norm,
            fecha_vencimiento=fecha_vencimiento,
            cantidad_disponible=0,
            cantidad_reservada=0,
            costo_promedio_usd=costo,
            stock_minimo=prod.stock_minimo if prod else 0,
        )
        self.db.add(stock)
        self.db.flush()
        return stock

    def _sync_producto_stock_actual(self, producto_id: int) -> None:
        """Sincroniza Producto.stock_actual = suma de almacenes físicos (excluyendo virtuales y tránsito)."""
        total_fisico = (
            self.db.execute(
                select(func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0))
                .join(Almacen, Almacen.id == StockAlmacen.almacen_id)
                .where(
                    StockAlmacen.producto_id == producto_id,
                    Almacen.es_virtual.is_(False),
                    Almacen.es_transito.is_(False),
                )
            ).scalar_one()
            or 0
        )
        prod = self.db.get(Producto, producto_id)
        if prod is not None:
            prod.stock_actual = int(total_fisico)

    def _resolve_producto_destino(self, producto_origen: Producto, almacen_destino: Almacen) -> Producto:
        """Si la transferencia cruza sedes, busca o clona el SKU equivalente en la sede destino."""
        if almacen_destino.cine_id is None or producto_origen.cine_id == almacen_destino.cine_id:
            return producto_origen

        existente = self.db.execute(
            select(Producto).where(
                Producto.cine_id == almacen_destino.cine_id,
                func.lower(Producto.nombre) == func.lower(producto_origen.nombre),
                Producto.categoria == producto_origen.categoria,
            )
        ).scalars().first()
        if existente is not None:
            return existente

        clon = Producto(
            cine_id=almacen_destino.cine_id,
            nombre=producto_origen.nombre,
            descripcion=producto_origen.descripcion,
            foto_url=producto_origen.foto_url,
            categoria=producto_origen.categoria,
            precio=producto_origen.precio,
            precio_bs=producto_origen.precio_bs,
            stock_actual=0,
            stock_minimo=producto_origen.stock_minimo,
        )
        self.db.add(clon)
        self.db.flush()
        return clon

    def _aplicar_asiento_doble_partida(
        self,
        *,
        documento: DocumentoInventario,
        codigo_movimiento: str,
        tipo_legacy: TipoMovimiento,
        almacen_origen: Almacen,
        almacen_destino: Almacen,
        producto_origen: Producto,
        producto_destino: Producto,
        lote: str,
        fecha_vencimiento: date | None,
        cantidad: int,
        costo_unitario_usd: Decimal,
        tasa_bcv: Decimal,
        actor: Empleado,
        referencia: str | None,
        motivo: str | None,
        recalcular_costo_destino: bool = False,
    ) -> MovimientoInventario:
        """Ejecuta un asiento atómico de doble partida bloqueando quants en orden determinístico."""
        lote_norm = (lote or "GENERAL").strip().upper()

        # Orden determinístico de bloqueo para evitar deadlocks
        pares: list[tuple[int, int, str]] = []
        if not almacen_origen.es_virtual:
            pares.append((almacen_origen.id, producto_origen.id, "origen"))
        if not almacen_destino.es_virtual:
            pares.append((almacen_destino.id, producto_destino.id, "destino"))
        pares.sort(key=lambda x: (x[0], x[1]))

        locked: dict[str, StockAlmacen] = {}
        for alm_id, prod_id, rol in pares:
            locked[rol] = self._lock_or_create_stock(
                almacen_id=alm_id,
                producto_id=prod_id,
                lote=lote_norm,
                fecha_vencimiento=fecha_vencimiento,
                costo_inicial=costo_unitario_usd,
            )

        origen_antes: int | None = None
        origen_despues: int | None = None
        destino_antes: int | None = None
        destino_despues: int | None = None

        if "origen" in locked:
            s_orig = locked["origen"]
            if s_orig.cantidad_disponible < cantidad:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"Stock insuficiente en '{almacen_origen.nombre}' para "
                        f"'{producto_origen.nombre}' (Lote {lote_norm}): "
                        f"disponible {s_orig.cantidad_disponible}, solicitado {cantidad}."
                    ),
                )
            origen_antes = s_orig.cantidad_disponible
            s_orig.cantidad_disponible -= cantidad
            origen_despues = s_orig.cantidad_disponible

        if "destino" in locked:
            s_dest = locked["destino"]
            destino_antes = s_dest.cantidad_disponible
            if recalcular_costo_destino and (destino_antes + cantidad) > 0:
                total_valor = (Decimal(destino_antes) * s_dest.costo_promedio_usd) + (
                    Decimal(cantidad) * costo_unitario_usd
                )
                s_dest.costo_promedio_usd = _d4(total_valor / Decimal(destino_antes + cantidad))
            elif destino_antes == 0 and costo_unitario_usd > 0:
                s_dest.costo_promedio_usd = _d4(costo_unitario_usd)
            s_dest.cantidad_disponible += cantidad
            destino_despues = s_dest.cantidad_disponible

        valor_total = _d2(Decimal(cantidad) * costo_unitario_usd)
        mov = MovimientoInventario(
            documento_id=documento.id,
            codigo_movimiento=codigo_movimiento,
            almacen_origen_id=almacen_origen.id,
            almacen_destino_id=almacen_destino.id,
            producto_id=producto_destino.id if almacen_origen.es_virtual or almacen_origen.es_transito else producto_origen.id,
            empleado_id=actor.id,
            tipo=tipo_legacy,
            cantidad=cantidad,
            lote=lote_norm,
            fecha_vencimiento=fecha_vencimiento,
            stock_origen_antes=origen_antes,
            stock_origen_despues=origen_despues,
            stock_destino_antes=destino_antes,
            stock_destino_despues=destino_despues,
            costo_unitario_usd=_d4(costo_unitario_usd),
            valor_total_usd=valor_total,
            tasa_bcv=tasa_bcv,
            referencia=referencia,
            motivo=motivo,
        )
        self.db.add(mov)
        self.db.flush()

        # Sincronizar stock_actual en tabla productos
        self._sync_producto_stock_actual(producto_origen.id)
        if producto_destino.id != producto_origen.id:
            self._sync_producto_stock_actual(producto_destino.id)

        return mov

    # ------------------------------------------------------------------
    # 1. ALMACENES (Lectura general · Escritura SOLO RolEmpleado.SISTEMA)
    # ------------------------------------------------------------------
    def listar_almacenes(
        self,
        *,
        cine_id: int | None = None,
        incluir_virtuales: bool = False,
        incluir_transito: bool = True,
        solo_activos: bool = True,
    ) -> list[AlmacenRead]:
        tasa_bcv, _ = self._tasa_bcv()
        stmt = select(Almacen).options(joinedload(Almacen.cine))
        if solo_activos:
            stmt = stmt.where(Almacen.activo.is_(True))
        if not incluir_virtuales:
            stmt = stmt.where(Almacen.es_virtual.is_(False))
        if not incluir_transito:
            stmt = stmt.where(Almacen.es_transito.is_(False))
        if cine_id is not None:
            if incluir_transito:
                stmt = stmt.where(or_(Almacen.cine_id == cine_id, Almacen.es_transito.is_(True)))
            else:
                stmt = stmt.where(Almacen.cine_id == cine_id)

        stmt = stmt.order_by(Almacen.es_transito.desc(), Almacen.cine_id.asc().nullsfirst(), Almacen.tipo.asc(), Almacen.id.asc())
        almacenes = list(self.db.execute(stmt).scalars().all())

        # Agregado de existencias y valorización por almacén en 1 sola query
        agg_rows = self.db.execute(
            select(
                StockAlmacen.almacen_id,
                func.count(StockAlmacen.id).filter(StockAlmacen.cantidad_disponible > 0).label("skus"),
                func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0).label("unidades"),
                func.coalesce(
                    func.sum(StockAlmacen.cantidad_disponible * StockAlmacen.costo_promedio_usd), 0
                ).label("valor_usd"),
            ).group_by(StockAlmacen.almacen_id)
        ).all()
        agg_map = {r.almacen_id: r for r in agg_rows}

        result: list[AlmacenRead] = []
        for a in almacenes:
            agg = agg_map.get(a.id)
            val_usd = _d2(agg.valor_usd if agg else 0)
            result.append(
                AlmacenRead(
                    id=a.id,
                    cine_id=a.cine_id,
                    sede_nombre=a.cine.nombre if a.cine else ("Circuito" if a.es_transito else "Sistema"),
                    codigo=a.codigo,
                    nombre=a.nombre,
                    tipo=a.tipo,
                    es_virtual=a.es_virtual,
                    es_transito=a.es_transito,
                    activo=a.activo,
                    created_at=a.created_at,
                    total_skus=int(agg.skus if agg else 0),
                    total_unidades=int(agg.unidades if agg else 0),
                    valor_usd=val_usd,
                    valor_bs=_d2(val_usd * tasa_bcv),
                )
            )
        return result

    def crear_almacen(self, payload: AlmacenCreate, *, actor: Empleado) -> AlmacenRead:
        if actor.rol != RolEmpleado.SISTEMA:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo el superusuario del sistema puede crear almacenes o tránsitos.",
            )
        if payload.tipo == TipoAlmacen.VIRTUAL:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Las ubicaciones virtuales de contrapartida son administradas por la base de datos.",
            )

        es_transito = payload.tipo == TipoAlmacen.TRANSITO
        sede: Cine | None = None
        if es_transito:
            if payload.cine_id is not None:
                sede = self.db.get(Cine, payload.cine_id)
                if sede is None:
                    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sede (cine_id) no encontrada.")
        else:
            if payload.cine_id is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Debe seleccionar una sede para crear un almacén físico.",
                )
            sede = self.db.get(Cine, payload.cine_id)
            if sede is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sede (cine_id) no encontrada.")

        codigo_norm = payload.codigo.strip().upper()
        if self.db.execute(select(Almacen.id).where(Almacen.codigo == codigo_norm)).scalar_one_or_none():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"El código '{codigo_norm}' ya existe.")

        alm = Almacen(
            cine_id=payload.cine_id,
            codigo=codigo_norm,
            nombre=payload.nombre.strip(),
            tipo=payload.tipo,
            es_virtual=False,
            es_transito=es_transito,
            activo=True,
        )
        self.db.add(alm)
        self.db.commit()
        self.db.refresh(alm)
        return AlmacenRead(
            id=alm.id,
            cine_id=alm.cine_id,
            sede_nombre=sede.nombre if sede else ("Circuito" if es_transito else None),
            codigo=alm.codigo,
            nombre=alm.nombre,
            tipo=alm.tipo,
            es_virtual=alm.es_virtual,
            es_transito=alm.es_transito,
            activo=alm.activo,
            created_at=alm.created_at,
        )

    def actualizar_almacen(self, almacen_id: int, payload: AlmacenUpdate, *, actor: Empleado) -> AlmacenRead:
        if actor.rol != RolEmpleado.SISTEMA:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo el superusuario del sistema puede renombrar o desactivar almacenes o tránsitos.",
            )
        alm = self._get_almacen(almacen_id)
        if alm.es_virtual:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No se pueden modificar ubicaciones virtuales de sistema.",
            )
        if alm.codigo == "TRN-CIRCUITO" and payload.activo is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El tránsito troncal del circuito (TRN-CIRCUITO) no puede desactivarse.",
            )
        if payload.nombre is not None:
            alm.nombre = payload.nombre.strip()
        if payload.activo is not None:
            if not payload.activo:
                saldo = (
                    self.db.execute(
                        select(func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0)).where(
                            StockAlmacen.almacen_id == alm.id
                        )
                    ).scalar_one()
                    or 0
                )
                if saldo > 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"No se puede desactivar la ubicación: aún registra {saldo} unidades asignadas.",
                    )
            alm.activo = payload.activo
        self.db.commit()
        self.db.refresh(alm)
        sede = self.db.get(Cine, alm.cine_id) if alm.cine_id else None
        return AlmacenRead(
            id=alm.id,
            cine_id=alm.cine_id,
            sede_nombre=sede.nombre if sede else ("Circuito" if alm.es_transito else "Sistema"),
            codigo=alm.codigo,
            nombre=alm.nombre,
            tipo=alm.tipo,
            es_virtual=alm.es_virtual,
            es_transito=alm.es_transito,
            activo=alm.activo,
            created_at=alm.created_at,
        )

    def aprovisionar_almacenes_faltantes(self, *, actor: Empleado) -> AprovisionarAlmacenesResultado:
        """Verifica todas las sedes y crea los almacenes base (DEP/CAR/FRI) que falten (SOLO superusuario)."""
        if actor.rol != RolEmpleado.SISTEMA:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo el superusuario del sistema puede aprovisionar almacenes.",
            )
        sedes = list(self.db.execute(select(Cine).order_by(Cine.id.asc())).scalars().all())
        existentes = {
            row[0]
            for row in self.db.execute(select(Almacen.codigo)).all()
        }
        plantillas = (
            ("DEP", "Depósito Principal", TipoAlmacen.DEPOSITO),
            ("CAR", "Barra Caramelería", TipoAlmacen.CARAMELERIA),
            ("FRI", "Cuarto Frío", TipoAlmacen.CUARTO_FRIO),
        )
        creados: list[str] = []
        for sede in sedes:
            for prefijo, etiqueta, tipo in plantillas:
                codigo = f"{prefijo}-{sede.id}"
                if codigo in existentes:
                    continue
                self.db.add(
                    Almacen(
                        cine_id=sede.id,
                        codigo=codigo,
                        nombre=f"{etiqueta} — {sede.nombre}",
                        tipo=tipo,
                        es_virtual=False,
                        es_transito=False,
                        activo=True,
                    )
                )
                existentes.add(codigo)
                creados.append(codigo)
        if creados:
            self.db.commit()
        return AprovisionarAlmacenesResultado(
            sedes_evaluadas=len(sedes),
            almacenes_creados=len(creados),
            codigos_creados=creados,
        )

    def obtener_auditoria_transito(self) -> AuditoriaTransitoERP:
        """Diagnóstico e integridad contable del almacén de tránsito TRN-CIRCUITO."""
        tasa_bcv, _ = self._tasa_bcv()
        trn = self._get_almacen_by_codigo("TRN-CIRCUITO")

        almacenes_all = self.listar_almacenes(
            incluir_virtuales=True,
            incluir_transito=True,
            solo_activos=False,
        )
        trn_read = next((a for a in almacenes_all if a.id == trn.id), None)
        if trn_read is None:
            trn_read = AlmacenRead(
                id=trn.id,
                cine_id=None,
                sede_nombre="Circuito",
                codigo=trn.codigo,
                nombre=trn.nombre,
                tipo=trn.tipo,
                es_virtual=trn.es_virtual,
                es_transito=trn.es_transito,
                activo=trn.activo,
                created_at=trn.created_at,
            )
        virtuales = [a for a in almacenes_all if a.es_virtual]

        resumen = self.obtener_resumen_erp(cine_id=None)
        unidades_stock = trn_read.total_unidades
        unidades_docs = sum(it.cantidad_pendiente for it in resumen.items_en_transito)
        diff = unidades_stock - unidades_docs

        docs_activos = (
            self.db.execute(
                select(DocumentoInventario).where(
                    DocumentoInventario.estado == EstadoDocumentoInventario.EN_TRANSITO
                )
            )
            .scalars()
            .all()
        )
        now_utc = datetime.now(timezone.utc)
        demorados_24 = 0
        criticos_48 = 0
        for d in docs_activos:
            ref_dt = _to_utc(d.fecha_despacho or d.created_at)
            horas = (now_utc - ref_dt).total_seconds() / 3600.0
            if horas >= 48.0:
                criticos_48 += 1
            elif horas >= 24.0:
                demorados_24 += 1

        docs_transito_hist = list(
            self.db.execute(
                select(DocumentoInventario)
                .options(selectinload(DocumentoInventario.lineas))
                .where(
                    or_(
                        DocumentoInventario.tipo_operacion == TipoOperacionInventario.TRANSFERENCIA_SEDE,
                        DocumentoInventario.usar_transito.is_(True),
                    )
                )
            )
            .scalars()
            .all()
        )
        completadas = sum(1 for d in docs_transito_hist if d.estado == EstadoDocumentoInventario.VALIDADO)
        reversadas = sum(1 for d in docs_transito_hist if d.estado == EstadoDocumentoInventario.REVERSADO)
        con_merma = sum(
            1 for d in docs_transito_hist if any(l.cantidad_merma_transito > 0 for l in d.lineas)
        )

        return AuditoriaTransitoERP(
            almacen_transito=trn_read,
            unidades_en_stock_transito=unidades_stock,
            unidades_pendientes_documentos=unidades_docs,
            diferencia_unidades=diff,
            cuadrado=(diff == 0),
            valor_transito_usd=resumen.valor_transito_usd,
            valor_transito_bs=resumen.valor_transito_bs,
            tasa_bcv=tasa_bcv,
            documentos_activos=len(docs_activos),
            documentos_demorados_24h=demorados_24,
            documentos_criticos_48h=criticos_48,
            total_transferencias_historicas=len(docs_transito_hist),
            transferencias_completadas=completadas,
            transferencias_con_merma=con_merma,
            transferencias_reversadas=reversadas,
            almacenes_virtuales=virtuales,
        )

    # ------------------------------------------------------------------
    # 2. EXISTENCIAS POR ALMACÉN (QUANTS)
    # ------------------------------------------------------------------
    def listar_existencias(
        self,
        *,
        cine_id: int | None = None,
        almacen_id: int | None = None,
        q: str | None = None,
        solo_con_stock: bool = True,
        solo_bajo_minimo: bool = False,
        incluir_transito: bool = True,
        limit: int = 100,
        offset: int = 0,
    ) -> PaginatedResponse[StockAlmacenRead]:
        tasa_bcv, _ = self._tasa_bcv()
        stmt = (
            select(StockAlmacen)
            .join(Almacen, Almacen.id == StockAlmacen.almacen_id)
            .join(Producto, Producto.id == StockAlmacen.producto_id)
            .options(
                joinedload(StockAlmacen.almacen).joinedload(Almacen.cine),
                joinedload(StockAlmacen.producto),
            )
            .where(Almacen.es_virtual.is_(False))
        )
        if not incluir_transito:
            stmt = stmt.where(Almacen.es_transito.is_(False))
        if almacen_id is not None:
            stmt = stmt.where(StockAlmacen.almacen_id == almacen_id)
        elif cine_id is not None:
            stmt = stmt.where(Almacen.cine_id == cine_id)
        if solo_con_stock:
            stmt = stmt.where(StockAlmacen.cantidad_disponible > 0)
        if solo_bajo_minimo:
            stmt = stmt.where(StockAlmacen.cantidad_disponible <= StockAlmacen.stock_minimo)
        if q and q.strip():
            like = f"%{q.strip()}%"
            stmt = stmt.where(or_(Producto.nombre.ilike(like), StockAlmacen.lote.ilike(like)))

        total = self.db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one() or 0
        rows = list(
            self.db.execute(
                stmt.order_by(Almacen.es_transito.desc(), Almacen.nombre.asc(), Producto.nombre.asc())
                .limit(limit)
                .offset(offset)
            )
            .scalars()
            .all()
        )
        items: list[StockAlmacenRead] = []
        for s in rows:
            val_usd = _d2(Decimal(s.cantidad_disponible) * s.costo_promedio_usd)
            items.append(
                StockAlmacenRead(
                    id=s.id,
                    almacen_id=s.almacen_id,
                    almacen_codigo=s.almacen.codigo,
                    almacen_nombre=s.almacen.nombre,
                    almacen_tipo=s.almacen.tipo,
                    es_transito=s.almacen.es_transito,
                    cine_id=s.almacen.cine_id,
                    sede_nombre=s.almacen.cine.nombre if s.almacen.cine else ("En Tránsito" if s.almacen.es_transito else None),
                    producto_id=s.producto_id,
                    producto_nombre=s.producto.nombre,
                    categoria=s.producto.categoria.value,
                    lote=s.lote,
                    fecha_vencimiento=s.fecha_vencimiento,
                    cantidad_disponible=s.cantidad_disponible,
                    cantidad_reservada=s.cantidad_reservada,
                    stock_minimo=s.stock_minimo,
                    costo_promedio_usd=s.costo_promedio_usd,
                    valor_total_usd=val_usd,
                    valor_total_bs=_d2(val_usd * tasa_bcv),
                    updated_at=s.updated_at,
                )
            )
        return PaginatedResponse[StockAlmacenRead](total=total, limit=limit, offset=offset, items=items)

    # ------------------------------------------------------------------
    # 3. RESUMEN VALORIZADO + CONTROL DE INVENTARIO EN TRÁNSITO
    # ------------------------------------------------------------------
    def obtener_resumen_erp(self, *, cine_id: int | None = None) -> ResumenInventarioERP:
        tasa_bcv, fecha_bcv = self._tasa_bcv()

        # Disponible en sedes físicas (excluye virtuales y tránsito)
        stmt_sedes = (
            select(
                func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0),
                func.coalesce(func.sum(StockAlmacen.cantidad_disponible * StockAlmacen.costo_promedio_usd), 0),
            )
            .join(Almacen, Almacen.id == StockAlmacen.almacen_id)
            .where(Almacen.es_virtual.is_(False), Almacen.es_transito.is_(False))
        )
        if cine_id is not None:
            stmt_sedes = stmt_sedes.where(Almacen.cine_id == cine_id)
        u_sedes, v_sedes = self.db.execute(stmt_sedes).one()

        # Documentos activos EN_TRANSITO (con detalle exacto por línea)
        stmt_docs = (
            select(DocumentoInventario)
            .options(
                joinedload(DocumentoInventario.almacen_origen).joinedload(Almacen.cine),
                joinedload(DocumentoInventario.almacen_destino).joinedload(Almacen.cine),
                joinedload(DocumentoInventario.lineas).joinedload(DocumentoInventarioLinea.producto),
            )
            .where(DocumentoInventario.estado == EstadoDocumentoInventario.EN_TRANSITO)
            .order_by(DocumentoInventario.fecha_despacho.asc())
        )
        docs_transito = list(self.db.execute(stmt_docs).unique().scalars().all())

        ahora = datetime.now(timezone.utc)
        items_transito: list[ItemEnTransitoRead] = []
        u_transito = 0
        v_transito = Decimal("0.00")
        docs_filtrados = 0

        for doc in docs_transito:
            if cine_id is not None:
                if doc.almacen_origen.cine_id != cine_id and doc.almacen_destino.cine_id != cine_id:
                    continue
            doc_tiene_pend = False
            horas = 0.0
            if doc.fecha_despacho:
                horas = round(max((ahora - _to_utc(doc.fecha_despacho)).total_seconds() / 3600.0, 0.0), 1)
            for ln in doc.lineas:
                pend = ln.cantidad_enviada - ln.cantidad_recibida - ln.cantidad_merma_transito
                if pend <= 0:
                    continue
                doc_tiene_pend = True
                val_p_usd = _d2(Decimal(pend) * ln.costo_unitario_usd)
                u_transito += pend
                v_transito += val_p_usd
                items_transito.append(
                    ItemEnTransitoRead(
                        documento_id=doc.id,
                        correlativo=doc.correlativo,
                        linea_id=ln.id,
                        producto_id=ln.producto_id,
                        producto_nombre=ln.producto.nombre,
                        lote=ln.lote,
                        fecha_vencimiento=ln.fecha_vencimiento,
                        almacen_origen_nombre=doc.almacen_origen.nombre,
                        sede_origen_nombre=doc.almacen_origen.cine.nombre if doc.almacen_origen.cine else None,
                        almacen_destino_nombre=doc.almacen_destino.nombre,
                        sede_destino_nombre=doc.almacen_destino.cine.nombre if doc.almacen_destino.cine else None,
                        cantidad_enviada=ln.cantidad_enviada,
                        cantidad_recibida=ln.cantidad_recibida,
                        cantidad_merma_transito=ln.cantidad_merma_transito,
                        cantidad_pendiente=pend,
                        costo_unitario_usd=ln.costo_unitario_usd,
                        valor_pendiente_usd=val_p_usd,
                        valor_pendiente_bs=_d2(val_p_usd * tasa_bcv),
                        referencia_externa=doc.referencia_externa,
                        fecha_despacho=doc.fecha_despacho,
                        horas_en_transito=horas,
                    )
                )
            if doc_tiene_pend:
                docs_filtrados += 1

        val_sedes_usd = _d2(v_sedes)
        val_trn_usd = _d2(v_transito)
        val_total_usd = _d2(val_sedes_usd + val_trn_usd)

        return ResumenInventarioERP(
            tasa_bcv=tasa_bcv,
            fecha_bcv=fecha_bcv,
            total_unidades_sedes=int(u_sedes or 0),
            valor_sedes_usd=val_sedes_usd,
            valor_sedes_bs=_d2(val_sedes_usd * tasa_bcv),
            total_unidades_transito=u_transito,
            valor_transito_usd=val_trn_usd,
            valor_transito_bs=_d2(val_trn_usd * tasa_bcv),
            documentos_en_transito=docs_filtrados,
            total_unidades_empresa=int(u_sedes or 0) + u_transito,
            valor_total_empresa_usd=val_total_usd,
            valor_total_empresa_bs=_d2(val_total_usd * tasa_bcv),
            items_en_transito=items_transito,
        )

    # ------------------------------------------------------------------
    # 4. DOCUMENTOS ERP: CREAR, VALIDAR, RECIBIR TRÁNSITO Y REVERSAR (102)
    # ------------------------------------------------------------------
    def _to_doc_read(self, doc: DocumentoInventario, tasa_actual: Decimal | None = None) -> DocumentoInventarioRead:
        tasa = doc.tasa_bcv if doc.tasa_bcv > 0 else (tasa_actual or Decimal("0"))
        ahora = datetime.now(timezone.utc)
        horas: float | None = None
        if doc.estado == EstadoDocumentoInventario.EN_TRANSITO and doc.fecha_despacho:
            horas = round(max((ahora - _to_utc(doc.fecha_despacho)).total_seconds() / 3600.0, 0.0), 1)

        lineas_out: list[DocumentoLineaRead] = []
        pend_total = 0
        val_pend_total = Decimal("0.00")
        for ln in doc.lineas:
            pend = (
                max(ln.cantidad_enviada - ln.cantidad_recibida - ln.cantidad_merma_transito, 0)
                if doc.estado == EstadoDocumentoInventario.EN_TRANSITO
                else 0
            )
            val_pend = _d2(Decimal(pend) * ln.costo_unitario_usd)
            pend_total += pend
            val_pend_total += val_pend
            lineas_out.append(
                DocumentoLineaRead(
                    id=ln.id,
                    producto_id=ln.producto_id,
                    producto_nombre=ln.producto.nombre,
                    producto_destino_id=ln.producto_destino_id,
                    lote=ln.lote,
                    fecha_vencimiento=ln.fecha_vencimiento,
                    cantidad_enviada=ln.cantidad_enviada,
                    cantidad_recibida=ln.cantidad_recibida,
                    cantidad_merma_transito=ln.cantidad_merma_transito,
                    cantidad_pendiente_transito=pend,
                    costo_unitario_usd=ln.costo_unitario_usd,
                    valor_total_usd=ln.valor_total_usd,
                    valor_pendiente_usd=val_pend,
                    notas=ln.notas,
                )
            )

        return DocumentoInventarioRead(
            id=doc.id,
            correlativo=doc.correlativo,
            tipo_operacion=doc.tipo_operacion,
            codigo_sap=doc.codigo_sap,
            estado=doc.estado,
            almacen_origen_id=doc.almacen_origen_id,
            almacen_origen_codigo=doc.almacen_origen.codigo,
            almacen_origen_nombre=doc.almacen_origen.nombre,
            sede_origen_nombre=doc.almacen_origen.cine.nombre if doc.almacen_origen.cine else None,
            almacen_destino_id=doc.almacen_destino_id,
            almacen_destino_codigo=doc.almacen_destino.codigo,
            almacen_destino_nombre=doc.almacen_destino.nombre,
            sede_destino_nombre=doc.almacen_destino.cine.nombre if doc.almacen_destino.cine else None,
            almacen_transito_id=doc.almacen_transito_id,
            usar_transito=doc.usar_transito,
            referencia_externa=doc.referencia_externa,
            motivo=doc.motivo,
            tasa_bcv=tasa,
            total_unidades=doc.total_unidades,
            unidades_pendientes_transito=pend_total,
            valor_total_usd=doc.valor_total_usd,
            valor_total_bs=_d2(doc.valor_total_usd * tasa),
            valor_pendiente_usd=_d2(val_pend_total),
            documento_origen_id=doc.documento_origen_id,
            creado_por_nombre=doc.creado_por.nombre,
            validado_por_nombre=doc.validado_por.nombre if doc.validado_por else None,
            recibido_por_nombre=doc.recibido_por.nombre if doc.recibido_por else None,
            fecha_despacho=doc.fecha_despacho,
            fecha_recepcion=doc.fecha_recepcion,
            horas_en_transito=horas,
            created_at=doc.created_at,
            lineas=lineas_out,
        )

    def _load_doc(self, doc_id: int) -> DocumentoInventario:
        stmt = (
            select(DocumentoInventario)
            .options(
                joinedload(DocumentoInventario.almacen_origen).joinedload(Almacen.cine),
                joinedload(DocumentoInventario.almacen_destino).joinedload(Almacen.cine),
                joinedload(DocumentoInventario.creado_por),
                joinedload(DocumentoInventario.validado_por),
                joinedload(DocumentoInventario.recibido_por),
                joinedload(DocumentoInventario.lineas).joinedload(DocumentoInventarioLinea.producto),
                joinedload(DocumentoInventario.movimientos),
            )
            .where(DocumentoInventario.id == doc_id)
        )
        doc = self.db.execute(stmt).unique().scalar_one_or_none()
        if doc is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Documento {doc_id} no encontrado.")
        return doc

    def crear_documento(self, payload: DocumentoInventarioCreate, *, actor: Empleado) -> DocumentoInventarioRead:
        tipo = payload.tipo_operacion
        if tipo in (TipoOperacionInventario.AJUSTE_FISICO, TipoOperacionInventario.REVERSO):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Use el endpoint de conteo físico o reverso para ese tipo de operación.",
            )

        # Resolver almacenes origen y destino según la operación
        usar_transito = False
        codigo_sap = "101"

        if tipo == TipoOperacionInventario.RECEPCION:
            if payload.almacen_destino_id is None:
                raise HTTPException(400, "Debe seleccionar el almacén destino de la recepción.")
            origen = self._get_almacen_by_codigo("VIR-PROVEEDOR")
            destino = self._get_almacen(payload.almacen_destino_id)
            if destino.tipo != TipoAlmacen.DEPOSITO:
                raise HTTPException(
                    400,
                    "Las recepciones de proveedor (101) solo pueden ingresar al Depósito Principal de la sede. "
                    "Para abastecer Barra Caramelería o Cuarto Frío use un Traslado Interno (311/313).",
                )
            codigo_sap = "101"
        elif tipo in (
            TipoOperacionInventario.SALIDA_POS,
            TipoOperacionInventario.CONSUMO_INTERNO,
            TipoOperacionInventario.MERMA,
        ):
            if payload.almacen_origen_id is None:
                raise HTTPException(400, "Debe seleccionar el almacén origen de la salida.")
            if tipo == TipoOperacionInventario.MERMA and not (payload.motivo and payload.motivo.strip()):
                raise HTTPException(400, "Las mermas requieren especificar un motivo obligatorio.")
            origen = self._get_almacen(payload.almacen_origen_id)
            if tipo == TipoOperacionInventario.SALIDA_POS and origen.tipo not in (
                TipoAlmacen.CARAMELERIA,
                TipoAlmacen.CUARTO_FRIO,
            ):
                raise HTTPException(
                    400,
                    "Las salidas POS (261) solo pueden descontarse desde Barra Caramelería o Cuarto Frío. "
                    "Traslade primero la mercancía desde el Depósito Principal (311).",
                )
            dest_cod = {
                TipoOperacionInventario.SALIDA_POS: "VIR-POS",
                TipoOperacionInventario.CONSUMO_INTERNO: "VIR-CONSUMO",
                TipoOperacionInventario.MERMA: "VIR-MERMA",
            }[tipo]
            destino = self._get_almacen_by_codigo(dest_cod)
            codigo_sap = {
                TipoOperacionInventario.SALIDA_POS: "261",
                TipoOperacionInventario.CONSUMO_INTERNO: "201",
                TipoOperacionInventario.MERMA: "551",
            }[tipo]
        else:
            # TRASLADO_INTERNO o TRANSFERENCIA_SEDE
            if payload.almacen_origen_id is None or payload.almacen_destino_id is None:
                raise HTTPException(400, "Debe indicar almacén origen y almacén destino.")
            if payload.almacen_origen_id == payload.almacen_destino_id:
                raise HTTPException(400, "El almacén origen y destino deben ser distintos.")
            origen = self._get_almacen(payload.almacen_origen_id)
            destino = self._get_almacen(payload.almacen_destino_id)
            if origen.es_virtual or destino.es_virtual or origen.es_transito or destino.es_transito:
                raise HTTPException(400, "Las transferencias deben ocurrir entre almacenes físicos de sede.")

            es_inter_sede = origen.cine_id != destino.cine_id
            if tipo == TipoOperacionInventario.TRANSFERENCIA_SEDE and not es_inter_sede:
                raise HTTPException(400, "Para mover stock dentro de la misma sede use 'Traslado interno'.")
            if tipo == TipoOperacionInventario.TRASLADO_INTERNO and es_inter_sede:
                raise HTTPException(400, "Los almacenes pertenecen a sedes distintas; use 'Transferencia entre sedes'.")
            if tipo == TipoOperacionInventario.TRANSFERENCIA_SEDE and (
                origen.tipo != TipoAlmacen.DEPOSITO or destino.tipo != TipoAlmacen.DEPOSITO
            ):
                raise HTTPException(
                    400,
                    "Las transferencias entre sedes (303) solo se permiten entre Depósitos Principales. "
                    "Mueva primero la mercancía hacia/desde el Depósito Principal mediante Traslado Interno.",
                )

            # Por defecto: tránsito activado en transferencias entre sedes, opcional en traslados internos
            usar_transito = payload.usar_transito if payload.usar_transito is not None else es_inter_sede
            if es_inter_sede:
                codigo_sap = "303" if usar_transito else "301"
            else:
                codigo_sap = "313" if usar_transito else "311"

        if not origen.activo or not destino.activo:
            raise HTTPException(400, "No se puede operar con un almacén inactivo.")

        almacen_transito = self._get_almacen_by_codigo("TRN-CIRCUITO") if usar_transito else None
        tasa_bcv, _ = self._tasa_bcv()

        doc = DocumentoInventario(
            correlativo=self._next_correlativo(tipo),
            tipo_operacion=tipo,
            codigo_sap=codigo_sap,
            estado=EstadoDocumentoInventario.BORRADOR,
            almacen_origen_id=origen.id,
            almacen_destino_id=destino.id,
            almacen_transito_id=almacen_transito.id if almacen_transito else None,
            usar_transito=usar_transito,
            referencia_externa=payload.referencia_externa.strip() if payload.referencia_externa else None,
            motivo=payload.motivo.strip() if payload.motivo else None,
            tasa_bcv=tasa_bcv,
            creado_por_id=actor.id,
        )
        self.db.add(doc)
        self.db.flush()

        total_u = 0
        total_usd = Decimal("0.00")
        combos_cupo_descontar: list[tuple[Producto, int]] = []

        # Precarga en lote de productos y recetas BOM para evitar N+1 por línea
        linea_prod_ids = {item.producto_id for item in payload.lineas}
        prods_linea_map = (
            {
                p.id: p
                for p in self.db.scalars(
                    select(Producto).where(Producto.id.in_(linea_prod_ids))
                ).all()
            }
            if linea_prod_ids
            else {}
        )
        bom_por_combo: dict[int, list[ProductoRecetaBOM]] = {}
        if tipo == TipoOperacionInventario.SALIDA_POS:
            combo_ids = [p.id for p in prods_linea_map.values() if p.es_combo]
            if combo_ids:
                for rec in self.db.execute(
                    select(ProductoRecetaBOM)
                    .options(joinedload(ProductoRecetaBOM.producto_insumo))
                    .where(
                        ProductoRecetaBOM.producto_padre_id.in_(combo_ids),
                        ProductoRecetaBOM.activo.is_(True),
                    )
                    .order_by(ProductoRecetaBOM.id.asc())
                ).scalars().all():
                    bom_por_combo.setdefault(rec.producto_padre_id, []).append(rec)

        for item in payload.lineas:
            prod = prods_linea_map.get(item.producto_id)
            if prod is None:
                raise HTTPException(404, f"Producto {item.producto_id} no encontrado.")
            # Validar que el producto corresponda a la sede física (si origen es físico)
            if not origen.es_virtual and prod.cine_id is not None and origen.cine_id is not None and prod.cine_id != origen.cine_id:
                raise HTTPException(
                    400,
                    f"El producto '{prod.nombre}' no pertenece a la sede del almacén origen '{origen.nombre}'.",
                )
            if origen.es_virtual and not destino.es_virtual and prod.cine_id is not None and destino.cine_id is not None and prod.cine_id != destino.cine_id:
                raise HTTPException(
                    400,
                    f"El producto '{prod.nombre}' no pertenece a la sede del almacén destino '{destino.nombre}'.",
                )

            # Explosión automática BOM cuando es Salida POS (261) de un Combo con receta activa
            if tipo == TipoOperacionInventario.SALIDA_POS and prod.es_combo:
                recetas_bom = bom_por_combo.get(prod.id, [])
                if recetas_bom:
                    if prod.modo_combo_inventario == "cupo_y_componentes":
                        if int(prod.stock_actual or 0) < item.cantidad:
                            raise HTTPException(
                                400,
                                f"Cupo promocional insuficiente para '{prod.nombre}': disponible {prod.stock_actual}, solicitado {item.cantidad}.",
                            )
                        combos_cupo_descontar.append((prod, item.cantidad))

                    for rec in recetas_bom:
                        insumo = rec.producto_insumo
                        if insumo is None:
                            continue
                        cant_comp = max(1, int(round(item.cantidad * float(rec.cantidad_insumo))))
                        # Buscar lote real con disponibilidad en el almacén origen (o en el almacén preferido de la sede)
                        q_stock = self.db.scalar(
                            select(StockAlmacen)
                            .where(
                                StockAlmacen.almacen_id == origen.id,
                                StockAlmacen.producto_id == insumo.id,
                                StockAlmacen.cantidad_disponible >= cant_comp,
                            )
                            .order_by(StockAlmacen.cantidad_disponible.desc())
                            .limit(1)
                        )
                        if q_stock is None:
                            # Verificar si existe en otro almacén de la sede para dar sugerencia accionable 311
                            alt = self.db.scalar(
                                select(StockAlmacen)
                                .join(Almacen, StockAlmacen.almacen_id == Almacen.id)
                                .where(
                                    Almacen.cine_id == origen.cine_id,
                                    Almacen.es_virtual.is_(False),
                                    Almacen.es_transito.is_(False),
                                    StockAlmacen.producto_id == insumo.id,
                                    StockAlmacen.cantidad_disponible >= cant_comp,
                                )
                                .order_by(StockAlmacen.cantidad_disponible.desc())
                                .limit(1)
                            )
                            if alt is not None:
                                alm_alt = self._get_almacen(alt.almacen_id)
                                # Usar el stock de ese almacén de la sede si es Cuarto Frío/Caramelería, o si es Depósito alertar traslado 311
                                if alm_alt.tipo in (TipoAlmacen.CARAMELERIA, TipoAlmacen.CUARTO_FRIO):
                                    q_stock = alt
                                else:
                                    raise HTTPException(
                                        400,
                                        f"Falta '{insumo.nombre}' en '{origen.nombre}' para armar {item.cantidad}× '{prod.nombre}' "
                                        f"(requerido: {cant_comp}). Hay {alt.cantidad_disponible} und en '{alm_alt.nombre}': "
                                        f"ejecute un Traslado Interno (311) primero.",
                                    )
                            else:
                                raise HTTPException(
                                    400,
                                    f"Stock insuficiente del componente '{insumo.nombre}' en '{origen.nombre}' "
                                    f"para vender {item.cantidad}× '{prod.nombre}' (requerido: {cant_comp} und).",
                                )

                        lote_comp = q_stock.lote or "GENERAL"
                        costo_comp = _d4(
                            q_stock.costo_promedio_usd if q_stock.costo_promedio_usd > 0 else insumo.precio * Decimal("0.38")
                        )
                        val_comp = _d2(Decimal(cant_comp) * costo_comp)
                        total_u += cant_comp
                        total_usd += val_comp
                        self.db.add(
                            DocumentoInventarioLinea(
                                documento_id=doc.id,
                                producto_id=insumo.id,
                                lote=lote_comp,
                                fecha_vencimiento=q_stock.fecha_vencimiento,
                                cantidad_enviada=cant_comp,
                                cantidad_recibida=0,
                                cantidad_merma_transito=0,
                                costo_unitario_usd=costo_comp,
                                valor_total_usd=val_comp,
                                notas=f"Explosión BOM ({item.cantidad}× {prod.nombre}) · alm #{q_stock.almacen_id}",
                            )
                        )
                    continue

            lote_norm = (item.lote or "GENERAL").strip().upper()
            # Determinar costo unitario: el ingresado (en recepción) o el costo promedio del almacén origen / precio
            if item.costo_unitario_usd is not None:
                costo_u = _d4(item.costo_unitario_usd)
            else:
                q_orig = self.db.execute(
                    select(StockAlmacen).where(
                        StockAlmacen.almacen_id == origen.id,
                        StockAlmacen.producto_id == prod.id,
                        StockAlmacen.lote == lote_norm,
                    )
                ).scalar_one_or_none()
                costo_u = _d4(q_orig.costo_promedio_usd if (q_orig and q_orig.costo_promedio_usd > 0) else prod.precio)

            val_ln = _d2(Decimal(item.cantidad) * costo_u)
            total_u += item.cantidad
            total_usd += val_ln

            self.db.add(
                DocumentoInventarioLinea(
                    documento_id=doc.id,
                    producto_id=prod.id,
                    lote=lote_norm,
                    fecha_vencimiento=item.fecha_vencimiento,
                    cantidad_enviada=item.cantidad,
                    cantidad_recibida=0,
                    cantidad_merma_transito=0,
                    costo_unitario_usd=costo_u,
                    valor_total_usd=val_ln,
                    notas=item.notas.strip() if item.notas else None,
                )
            )

        doc.total_unidades = total_u
        doc.valor_total_usd = _d2(total_usd)
        self.db.flush()

        if payload.validar_inmediatamente:
            self._validar_documento_interno(doc, actor=actor)
            for combo_obj, qty_desc in combos_cupo_descontar:
                combo_obj.stock_actual = max(0, int(combo_obj.stock_actual or 0) - qty_desc)

        self.db.commit()
        return self._to_doc_read(self._load_doc(doc.id), tasa_bcv)

    def _validar_documento_interno(self, doc: DocumentoInventario, *, actor: Empleado) -> None:
        if doc.estado != EstadoDocumentoInventario.BORRADOR:
            raise HTTPException(400, f"Solo se pueden validar documentos en borrador (actual: {doc.estado.value}).")

        origen = self._get_almacen(doc.almacen_origen_id)
        destino = self._get_almacen(doc.almacen_destino_id)
        transito = self._get_almacen(doc.almacen_transito_id) if doc.almacen_transito_id else None
        ahora = datetime.now(timezone.utc)

        tipo_legacy_map = {
            TipoOperacionInventario.RECEPCION: TipoMovimiento.ENTRADA,
            TipoOperacionInventario.TRASLADO_INTERNO: TipoMovimiento.SALIDA,
            TipoOperacionInventario.TRANSFERENCIA_SEDE: TipoMovimiento.SALIDA,
            TipoOperacionInventario.SALIDA_POS: TipoMovimiento.SALIDA,
            TipoOperacionInventario.CONSUMO_INTERNO: TipoMovimiento.CONSUMO_INTERNO,
            TipoOperacionInventario.MERMA: TipoMovimiento.MERMA,
        }
        tipo_legacy = tipo_legacy_map.get(doc.tipo_operacion, TipoMovimiento.SALIDA)
        prods_desp_ids = {ln.producto_id for ln in doc.lineas}
        prods_desp_map = (
            {
                p.id: p
                for p in self.db.scalars(select(Producto).where(Producto.id.in_(prods_desp_ids))).all()
            }
            if prods_desp_ids
            else {}
        )

        for ln in doc.lineas:
            prod_orig = prods_desp_map.get(ln.producto_id)
            assert prod_orig is not None

            if doc.usar_transito and transito is not None:
                # Paso 1: Almacén Origen -> TRN-CIRCUITO (el producto sigue contabilizado y valorizado en tránsito)
                self._aplicar_asiento_doble_partida(
                    documento=doc,
                    codigo_movimiento=doc.codigo_sap,  # 303 o 313
                    tipo_legacy=TipoMovimiento.SALIDA,
                    almacen_origen=origen,
                    almacen_destino=transito,
                    producto_origen=prod_orig,
                    producto_destino=prod_orig,
                    lote=ln.lote,
                    fecha_vencimiento=ln.fecha_vencimiento,
                    cantidad=ln.cantidad_enviada,
                    costo_unitario_usd=ln.costo_unitario_usd,
                    tasa_bcv=doc.tasa_bcv,
                    actor=actor,
                    referencia=doc.referencia_externa or doc.correlativo,
                    motivo=doc.motivo or f"Despacho en tránsito hacia {destino.nombre}",
                    recalcular_costo_destino=False,
                )
            else:
                # Si la línea proviene de una explosión BOM con almacén específico (ej. Cuarto Frío), usar ese origen
                origen_linea = origen
                if (
                    doc.tipo_operacion == TipoOperacionInventario.SALIDA_POS
                    and ln.notas
                    and "· alm #" in ln.notas
                ):
                    try:
                        alm_id_override = int(ln.notas.split("· alm #")[-1].strip().split()[0])
                        origen_linea = self._get_almacen(alm_id_override)
                    except Exception:
                        origen_linea = origen
                prod_dest = self._resolve_producto_destino(prod_orig, destino)
                ln.producto_destino_id = prod_dest.id
                self._aplicar_asiento_doble_partida(
                    documento=doc,
                    codigo_movimiento=doc.codigo_sap,
                    tipo_legacy=tipo_legacy,
                    almacen_origen=origen_linea,
                    almacen_destino=destino,
                    producto_origen=prod_orig,
                    producto_destino=prod_dest,
                    lote=ln.lote,
                    fecha_vencimiento=ln.fecha_vencimiento,
                    cantidad=ln.cantidad_enviada,
                    costo_unitario_usd=ln.costo_unitario_usd,
                    tasa_bcv=doc.tasa_bcv,
                    actor=actor,
                    referencia=doc.referencia_externa or doc.correlativo,
                    motivo=ln.notas or doc.motivo,
                    recalcular_costo_destino=(doc.tipo_operacion == TipoOperacionInventario.RECEPCION),
                )
                ln.cantidad_recibida = ln.cantidad_enviada

        doc.validado_por_id = actor.id
        doc.fecha_despacho = ahora
        if doc.usar_transito and transito is not None:
            doc.estado = EstadoDocumentoInventario.EN_TRANSITO
        else:
            doc.estado = EstadoDocumentoInventario.VALIDADO
            doc.fecha_recepcion = ahora
            doc.recibido_por_id = actor.id

    def validar_documento(self, documento_id: int, *, actor: Empleado) -> DocumentoInventarioRead:
        doc = self._load_doc(documento_id)
        self._validar_documento_interno(doc, actor=actor)
        self.db.commit()
        return self._to_doc_read(self._load_doc(doc.id))

    def recibir_transito(
        self,
        documento_id: int,
        payload: RecepcionTransitoRequest,
        *,
        actor: Empleado,
    ) -> DocumentoInventarioRead:
        """Paso 2 de transferencia: recibe desde TRN-CIRCUITO hacia el Almacén Destino (con soporte de mermas en ruta)."""
        doc = self._load_doc(documento_id)
        if doc.estado != EstadoDocumentoInventario.EN_TRANSITO:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El documento {doc.correlativo} no está en tránsito (estado: {doc.estado.value}).",
            )
        if doc.almacen_transito_id is None:
            raise HTTPException(400, "El documento no tiene almacén de tránsito asociado.")

        transito = self._get_almacen(doc.almacen_transito_id)
        destino = self._get_almacen(doc.almacen_destino_id)
        merma_alm = self._get_almacen_by_codigo("VIR-MERMA")
        cod_recepcion = "305" if doc.tipo_operacion == TipoOperacionInventario.TRANSFERENCIA_SEDE else "315"

        lineas_map = {ln.id: ln for ln in doc.lineas}
        algun_cambio = False

        prods_rec_ids = {ln.producto_id for ln in doc.lineas}
        prods_rec_map = (
            {
                p.id: p
                for p in self.db.scalars(select(Producto).where(Producto.id.in_(prods_rec_ids))).all()
            }
            if prods_rec_ids
            else {}
        )

        for inp in payload.lineas:
            ln = lineas_map.get(inp.linea_id)
            if ln is None:
                raise HTTPException(404, f"Línea {inp.linea_id} no pertenece al documento {doc.correlativo}.")
            pendiente = ln.cantidad_enviada - ln.cantidad_recibida - ln.cantidad_merma_transito
            total_proc = inp.cantidad_recibida + inp.cantidad_merma
            if total_proc == 0:
                continue
            if total_proc > pendiente:
                raise HTTPException(
                    400,
                    f"Exceso en '{ln.producto.nombre}': pendiente en tránsito {pendiente}, intentado {total_proc}.",
                )
            algun_cambio = True
            prod_orig = prods_rec_map.get(ln.producto_id)
            assert prod_orig is not None
            prod_dest = self._resolve_producto_destino(prod_orig, destino)
            ln.producto_destino_id = prod_dest.id

            if inp.cantidad_recibida > 0:
                self._aplicar_asiento_doble_partida(
                    documento=doc,
                    codigo_movimiento=cod_recepcion,
                    tipo_legacy=TipoMovimiento.ENTRADA,
                    almacen_origen=transito,
                    almacen_destino=destino,
                    producto_origen=prod_orig,
                    producto_destino=prod_dest,
                    lote=ln.lote,
                    fecha_vencimiento=ln.fecha_vencimiento,
                    cantidad=inp.cantidad_recibida,
                    costo_unitario_usd=ln.costo_unitario_usd,
                    tasa_bcv=doc.tasa_bcv,
                    actor=actor,
                    referencia=doc.referencia_externa or doc.correlativo,
                    motivo=inp.notas or f"Recepción física en {destino.nombre}",
                    recalcular_costo_destino=True,
                )
                ln.cantidad_recibida += inp.cantidad_recibida

            if inp.cantidad_merma > 0:
                motivo_merma = (inp.notas or payload.motivo_diferencia or "").strip()
                if len(motivo_merma) < 3:
                    raise HTTPException(
                        400,
                        f"Debe indicar el motivo de la diferencia/merma en tránsito para '{ln.producto.nombre}'.",
                    )
                self._aplicar_asiento_doble_partida(
                    documento=doc,
                    codigo_movimiento="551",
                    tipo_legacy=TipoMovimiento.MERMA,
                    almacen_origen=transito,
                    almacen_destino=merma_alm,
                    producto_origen=prod_orig,
                    producto_destino=prod_orig,
                    lote=ln.lote,
                    fecha_vencimiento=ln.fecha_vencimiento,
                    cantidad=inp.cantidad_merma,
                    costo_unitario_usd=ln.costo_unitario_usd,
                    tasa_bcv=doc.tasa_bcv,
                    actor=actor,
                    referencia=doc.referencia_externa or doc.correlativo,
                    motivo=f"Merma en tránsito ({doc.correlativo}): {motivo_merma}",
                    recalcular_costo_destino=False,
                )
                ln.cantidad_merma_transito += inp.cantidad_merma

        if not algun_cambio:
            raise HTTPException(400, "Debe registrar al menos 1 unidad recibida o en merma.")

        todo_completado = all(
            (ln.cantidad_enviada - ln.cantidad_recibida - ln.cantidad_merma_transito) == 0
            for ln in doc.lineas
        )
        if todo_completado:
            doc.estado = EstadoDocumentoInventario.VALIDADO
            doc.fecha_recepcion = datetime.now(timezone.utc)
            doc.recibido_por_id = actor.id

        self.db.commit()
        return self._to_doc_read(self._load_doc(doc.id))

    def reversar_documento(
        self,
        documento_id: int,
        payload: ReversoDocumentoRequest,
        *,
        actor: Empleado,
    ) -> DocumentoInventarioRead:
        """Anula un documento mediante contra-asiento inmutable (código SAP 102)."""
        doc = self._load_doc(documento_id)
        if doc.estado == EstadoDocumentoInventario.REVERSADO:
            raise HTTPException(400, f"El documento {doc.correlativo} ya fue reversado.")
        if doc.estado == EstadoDocumentoInventario.BORRADOR:
            raise HTTPException(400, "Un documento en borrador aún no afectó inventario.")
        if doc.tipo_operacion == TipoOperacionInventario.REVERSO:
            raise HTTPException(400, "No se puede reversar un documento de reverso.")

        if doc.estado == EstadoDocumentoInventario.EN_TRANSITO:
            if any(ln.cantidad_recibida > 0 or ln.cantidad_merma_transito > 0 for ln in doc.lineas):
                raise HTTPException(
                    400,
                    "Este envío ya tiene recepciones parciales. Complete la recepción antes de reversar.",
                )

        tasa_bcv, _ = self._tasa_bcv()
        ahora = datetime.now(timezone.utc)

        rev = DocumentoInventario(
            correlativo=self._next_correlativo(TipoOperacionInventario.REVERSO),
            tipo_operacion=TipoOperacionInventario.REVERSO,
            codigo_sap="102",
            estado=EstadoDocumentoInventario.VALIDADO,
            almacen_origen_id=doc.almacen_destino_id,
            almacen_destino_id=doc.almacen_origen_id,
            usar_transito=False,
            referencia_externa=doc.correlativo,
            motivo=f"Reverso de {doc.correlativo}: {payload.motivo.strip()}",
            tasa_bcv=tasa_bcv,
            total_unidades=doc.total_unidades,
            valor_total_usd=doc.valor_total_usd,
            documento_origen_id=doc.id,
            creado_por_id=actor.id,
            validado_por_id=actor.id,
            recibido_por_id=actor.id,
            fecha_despacho=ahora,
            fecha_recepcion=ahora,
        )
        self.db.add(rev)
        self.db.flush()

        # Mapa de producto_destino_id -> producto_origen_id para reversos exactos inter-sede
        prod_dest_a_orig = {
            ln.producto_destino_id: ln.producto_id
            for ln in doc.lineas
            if ln.producto_destino_id is not None
        }

        # Precarga en lote de productos involucrados en el reverso (evita N+1)
        rev_prod_ids = {mov.producto_id for mov in doc.movimientos if mov.producto_id} | set(prod_dest_a_orig.values())
        rev_prods_map = (
            {
                p.id: p
                for p in self.db.scalars(
                    select(Producto).where(Producto.id.in_(rev_prod_ids))
                ).all()
            }
            if rev_prod_ids
            else {}
        )

        # Revertir cada movimiento real en orden inverso
        for mov in reversed(doc.movimientos):
            if mov.almacen_origen_id is None or mov.almacen_destino_id is None:
                continue
            alm_orig_rev = self._get_almacen(mov.almacen_destino_id)
            alm_dest_rev = self._get_almacen(mov.almacen_origen_id)
            prod = rev_prods_map.get(mov.producto_id)
            assert prod is not None

            # Si el reverso devuelve hacia tránsito o hacia la sede origen, usar el producto_id original de la línea
            if alm_dest_rev.es_transito and prod.id in prod_dest_a_orig:
                prod_dest_rev = rev_prods_map.get(prod_dest_a_orig[prod.id]) or prod
            elif not alm_dest_rev.es_virtual and not alm_dest_rev.es_transito:
                if prod.id in prod_dest_a_orig and alm_dest_rev.cine_id == doc.almacen_origen.cine_id:
                    prod_dest_rev = rev_prods_map.get(prod_dest_a_orig[prod.id]) or prod
                else:
                    prod_dest_rev = self._resolve_producto_destino(prod, alm_dest_rev)
            else:
                prod_dest_rev = prod
            tipo_rev = TipoMovimiento.ENTRADA if alm_orig_rev.es_virtual else TipoMovimiento.SALIDA

            self._aplicar_asiento_doble_partida(
                documento=rev,
                codigo_movimiento="102",
                tipo_legacy=tipo_rev,
                almacen_origen=alm_orig_rev,
                almacen_destino=alm_dest_rev,
                producto_origen=prod,
                producto_destino=prod_dest_rev,
                lote=mov.lote,
                fecha_vencimiento=mov.fecha_vencimiento,
                cantidad=mov.cantidad,
                costo_unitario_usd=mov.costo_unitario_usd or prod.precio,
                tasa_bcv=tasa_bcv,
                actor=actor,
                referencia=doc.correlativo,
                motivo=f"Contra-asiento 102 ({doc.correlativo}): {payload.motivo.strip()}",
                recalcular_costo_destino=False,
            )

        for ln in doc.lineas:
            self.db.add(
                DocumentoInventarioLinea(
                    documento_id=rev.id,
                    producto_id=ln.producto_id,
                    producto_destino_id=ln.producto_destino_id,
                    lote=ln.lote,
                    fecha_vencimiento=ln.fecha_vencimiento,
                    cantidad_enviada=ln.cantidad_enviada,
                    cantidad_recibida=ln.cantidad_enviada,
                    cantidad_merma_transito=0,
                    costo_unitario_usd=ln.costo_unitario_usd,
                    valor_total_usd=ln.valor_total_usd,
                    notas=f"Reverso línea #{ln.id}",
                )
            )

        doc.estado = EstadoDocumentoInventario.REVERSADO
        self.db.commit()
        return self._to_doc_read(self._load_doc(rev.id), tasa_bcv)

    # ------------------------------------------------------------------
    # 5. CONTEO FÍSICO POR ALMACÉN (AJUSTE 701 / 702)
    # ------------------------------------------------------------------
    def aplicar_conteo_fisico(self, payload: ConteoFisicoRequest, *, actor: Empleado) -> ConteoFisicoResultado:
        almacen = self._get_almacen(payload.almacen_id)
        if almacen.es_virtual or almacen.es_transito:
            raise HTTPException(400, "El conteo físico aplica únicamente a almacenes físicos de sede.")

        ajuste_alm = self._get_almacen_by_codigo("VIR-AJUSTE")
        tasa_bcv, _ = self._tasa_bcv()
        ahora = datetime.now(timezone.utc)

        diferencias: list[tuple[Producto, str, int, int, int, Decimal]] = []
        sobrantes = 0
        faltantes = 0
        impacto_neto_usd = Decimal("0.00")

        prods_cnt_ids = {item.producto_id for item in payload.lineas}
        prods_cnt_map = (
            {
                p.id: p
                for p in self.db.scalars(select(Producto).where(Producto.id.in_(prods_cnt_ids))).all()
            }
            if prods_cnt_ids
            else {}
        )

        for item in payload.lineas:
            prod = prods_cnt_map.get(item.producto_id)
            if prod is None:
                raise HTTPException(404, f"Producto {item.producto_id} no encontrado.")
            lote_norm = (item.lote or "GENERAL").strip().upper()
            stock = self._lock_or_create_stock(almacen_id=almacen.id, producto_id=prod.id, lote=lote_norm)
            teorico = stock.cantidad_disponible
            delta = item.cantidad_contada - teorico
            if delta == 0:
                continue
            costo = stock.costo_promedio_usd if stock.costo_promedio_usd > 0 else _d4(prod.precio)
            if delta > 0:
                sobrantes += delta
            else:
                faltantes += abs(delta)
            impacto_neto_usd += _d2(Decimal(delta) * costo)
            diferencias.append((prod, lote_norm, teorico, item.cantidad_contada, delta, costo))

        if not diferencias:
            self.db.commit()
            return ConteoFisicoResultado(
                documento=None,
                items_evaluados=len(payload.lineas),
                items_con_diferencia=0,
                unidades_sobrantes=0,
                unidades_faltantes=0,
                impacto_neto_usd=Decimal("0.00"),
                impacto_neto_bs=Decimal("0.00"),
            )

        doc = DocumentoInventario(
            correlativo=self._next_correlativo(TipoOperacionInventario.AJUSTE_FISICO),
            tipo_operacion=TipoOperacionInventario.AJUSTE_FISICO,
            codigo_sap="701/702",
            estado=EstadoDocumentoInventario.VALIDADO,
            almacen_origen_id=ajuste_alm.id,
            almacen_destino_id=almacen.id,
            usar_transito=False,
            referencia_externa=payload.referencia_externa.strip() if payload.referencia_externa else None,
            motivo=payload.motivo.strip(),
            tasa_bcv=tasa_bcv,
            total_unidades=sobrantes + faltantes,
            valor_total_usd=_d2(abs(impacto_neto_usd)),
            creado_por_id=actor.id,
            validado_por_id=actor.id,
            recibido_por_id=actor.id,
            fecha_despacho=ahora,
            fecha_recepcion=ahora,
        )
        self.db.add(doc)
        self.db.flush()

        for prod, lote_norm, teorico, contado, delta, costo in diferencias:
            cant_abs = abs(delta)
            if delta > 0:
                orig, dest, cod, t_leg = ajuste_alm, almacen, "701", TipoMovimiento.ENTRADA
                nota = f"Sobrante físico: teórico {teorico} → contado {contado} (+{delta})"
            else:
                orig, dest, cod, t_leg = almacen, ajuste_alm, "702", TipoMovimiento.SALIDA
                nota = f"Faltante físico: teórico {teorico} → contado {contado} ({delta})"

            self._aplicar_asiento_doble_partida(
                documento=doc,
                codigo_movimiento=cod,
                tipo_legacy=t_leg,
                almacen_origen=orig,
                almacen_destino=dest,
                producto_origen=prod,
                producto_destino=prod,
                lote=lote_norm,
                fecha_vencimiento=None,
                cantidad=cant_abs,
                costo_unitario_usd=costo,
                tasa_bcv=tasa_bcv,
                actor=actor,
                referencia=payload.referencia_externa or doc.correlativo,
                motivo=f"{nota} · {payload.motivo.strip()}",
            )
            self.db.add(
                DocumentoInventarioLinea(
                    documento_id=doc.id,
                    producto_id=prod.id,
                    producto_destino_id=prod.id,
                    lote=lote_norm,
                    cantidad_enviada=cant_abs,
                    cantidad_recibida=cant_abs,
                    costo_unitario_usd=costo,
                    valor_total_usd=_d2(Decimal(cant_abs) * costo),
                    notas=nota,
                )
            )

        self.db.commit()
        return ConteoFisicoResultado(
            documento=self._to_doc_read(self._load_doc(doc.id), tasa_bcv),
            items_evaluados=len(payload.lineas),
            items_con_diferencia=len(diferencias),
            unidades_sobrantes=sobrantes,
            unidades_faltantes=faltantes,
            impacto_neto_usd=_d2(impacto_neto_usd),
            impacto_neto_bs=_d2(impacto_neto_usd * tasa_bcv),
        )

    # ------------------------------------------------------------------
    # 6. CONSULTA DE DOCUMENTOS Y KARDEX INMUTABLE
    # ------------------------------------------------------------------
    def listar_documentos(
        self,
        *,
        cine_id: int | None = None,
        almacen_id: int | None = None,
        tipo_operacion: TipoOperacionInventario | None = None,
        estado: EstadoDocumentoInventario | None = None,
        q: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[DocumentoInventarioRead]:
        tasa_bcv, _ = self._tasa_bcv()
        orig_alias = Almacen.__table__.alias("alm_orig")
        dest_alias = Almacen.__table__.alias("alm_dest")

        stmt = (
            select(DocumentoInventario)
            .join(orig_alias, orig_alias.c.id == DocumentoInventario.almacen_origen_id)
            .join(dest_alias, dest_alias.c.id == DocumentoInventario.almacen_destino_id)
            .options(
                joinedload(DocumentoInventario.almacen_origen).joinedload(Almacen.cine),
                joinedload(DocumentoInventario.almacen_destino).joinedload(Almacen.cine),
                joinedload(DocumentoInventario.creado_por),
                joinedload(DocumentoInventario.validado_por),
                joinedload(DocumentoInventario.recibido_por),
                joinedload(DocumentoInventario.lineas).joinedload(DocumentoInventarioLinea.producto),
            )
        )
        if cine_id is not None:
            stmt = stmt.where(or_(orig_alias.c.cine_id == cine_id, dest_alias.c.cine_id == cine_id))
        if almacen_id is not None:
            stmt = stmt.where(
                or_(
                    DocumentoInventario.almacen_origen_id == almacen_id,
                    DocumentoInventario.almacen_destino_id == almacen_id,
                )
            )
        if tipo_operacion is not None:
            stmt = stmt.where(DocumentoInventario.tipo_operacion == tipo_operacion)
        if estado is not None:
            stmt = stmt.where(DocumentoInventario.estado == estado)
        if q and q.strip():
            like = f"%{q.strip()}%"
            stmt = stmt.where(
                or_(
                    DocumentoInventario.correlativo.ilike(like),
                    DocumentoInventario.referencia_externa.ilike(like),
                    DocumentoInventario.motivo.ilike(like),
                )
            )

        count_stmt = select(func.count()).select_from(
            stmt.with_only_columns(DocumentoInventario.id).subquery()
        )
        total = self.db.execute(count_stmt).scalar_one() or 0
        docs = list(
            self.db.execute(
                stmt.order_by(DocumentoInventario.created_at.desc(), DocumentoInventario.id.desc())
                .limit(limit)
                .offset(offset)
            )
            .unique()
            .scalars()
            .all()
        )
        return PaginatedResponse[DocumentoInventarioRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_doc_read(d, tasa_bcv) for d in docs],
        )

    def obtener_documento(self, documento_id: int) -> DocumentoInventarioRead:
        tasa_bcv, _ = self._tasa_bcv()
        return self._to_doc_read(self._load_doc(documento_id), tasa_bcv)

    def listar_kardex(
        self,
        *,
        cine_id: int | None = None,
        almacen_id: int | None = None,
        producto_id: int | None = None,
        codigo_movimiento: str | None = None,
        tipo: TipoMovimiento | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        q: str | None = None,
        limit: int = 80,
        offset: int = 0,
    ) -> PaginatedResponse[KardexMovimientoRead]:
        tasa_actual, _ = self._tasa_bcv()
        stmt = (
            select(MovimientoInventario)
            .join(Producto, Producto.id == MovimientoInventario.producto_id)
            .options(
                joinedload(MovimientoInventario.documento),
                joinedload(MovimientoInventario.almacen_origen),
                joinedload(MovimientoInventario.almacen_destino),
                joinedload(MovimientoInventario.producto).joinedload(Producto.cine),
                joinedload(MovimientoInventario.empleado),
            )
        )
        if cine_id is not None:
            stmt = stmt.where(Producto.cine_id == cine_id)
        if almacen_id is not None:
            stmt = stmt.where(
                or_(
                    MovimientoInventario.almacen_origen_id == almacen_id,
                    MovimientoInventario.almacen_destino_id == almacen_id,
                )
            )
        if producto_id is not None:
            stmt = stmt.where(MovimientoInventario.producto_id == producto_id)
        if codigo_movimiento:
            stmt = stmt.where(MovimientoInventario.codigo_movimiento == codigo_movimiento)
        if tipo is not None:
            stmt = stmt.where(MovimientoInventario.tipo == tipo)
        if fecha_desde is not None:
            stmt = stmt.where(MovimientoInventario.created_at >= _to_utc(fecha_desde))
        if fecha_hasta is not None:
            stmt = stmt.where(MovimientoInventario.created_at <= _to_utc(fecha_hasta))
        if q and q.strip():
            like = f"%{q.strip()}%"
            stmt = stmt.where(
                or_(
                    Producto.nombre.ilike(like),
                    MovimientoInventario.lote.ilike(like),
                    MovimientoInventario.referencia.ilike(like),
                    MovimientoInventario.motivo.ilike(like),
                )
            )

        total = self.db.execute(
            select(func.count()).select_from(stmt.with_only_columns(MovimientoInventario.id).subquery())
        ).scalar_one() or 0
        rows = list(
            self.db.execute(
                stmt.order_by(MovimientoInventario.created_at.desc(), MovimientoInventario.id.desc())
                .limit(limit)
                .offset(offset)
            )
            .scalars()
            .all()
        )
        items: list[KardexMovimientoRead] = []
        for m in rows:
            tasa_m = m.tasa_bcv if (m.tasa_bcv and m.tasa_bcv > 0) else tasa_actual
            val_usd = m.valor_total_usd
            val_bs = _d2(val_usd * tasa_m) if val_usd is not None else None
            items.append(
                KardexMovimientoRead(
                    id=m.id,
                    documento_id=m.documento_id,
                    documento_correlativo=m.documento.correlativo if m.documento else None,
                    codigo_movimiento=m.codigo_movimiento,
                    tipo=m.tipo,
                    almacen_origen_id=m.almacen_origen_id,
                    almacen_origen_nombre=m.almacen_origen.nombre if m.almacen_origen else None,
                    almacen_destino_id=m.almacen_destino_id,
                    almacen_destino_nombre=m.almacen_destino.nombre if m.almacen_destino else None,
                    cine_id=m.producto.cine_id,
                    sede_nombre=m.producto.cine.nombre if m.producto.cine else None,
                    producto_id=m.producto_id,
                    producto_nombre=m.producto.nombre,
                    lote=m.lote,
                    fecha_vencimiento=m.fecha_vencimiento,
                    cantidad=m.cantidad,
                    stock_origen_antes=m.stock_origen_antes,
                    stock_origen_despues=m.stock_origen_despues,
                    stock_destino_antes=m.stock_destino_antes,
                    stock_destino_despues=m.stock_destino_despues,
                    costo_unitario_usd=m.costo_unitario_usd,
                    valor_total_usd=val_usd,
                    valor_total_bs=val_bs,
                    tasa_bcv=tasa_m,
                    referencia=m.referencia,
                    motivo=m.motivo,
                    empleado_id=m.empleado_id,
                    empleado_nombre=m.empleado.nombre,
                    created_at=m.created_at,
                )
            )
        return PaginatedResponse[KardexMovimientoRead](total=total, limit=limit, offset=offset, items=items)
