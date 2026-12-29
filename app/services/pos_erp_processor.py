from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.models.enums import (
    EstadoIncidencia,
    RolEmpleado,
    TipoAlmacen,
    TipoOperacionInventario,
)
from app.models.inventario import Almacen, DocumentoInventario, Producto, StockAlmacen
from app.models.operaciones import Cine, Incidencia, IncidenciaEstado, Sala
from app.models.personal import Empleado
from app.models.pos import (
    FuncionVista,
    ProductoRecetaBOM,
    RegistroVentaPOS,
    TaquillaResumenDiario,
)
from app.schemas.inventario_erp import (
    ConteoFisicoRequest,
    ConteoLineaInput,
    DocumentoInventarioCreate,
    DocumentoLineaCreate,
)
from app.schemas.pos import (
    FuncionVistaCreate,
    FuncionVistaRead,
    IngestaFuncionesRequest,
    IngestaFuncionesResponse,
    IngestaPOSRequest,
    PendientesPOSResponse,
    ProcesarPOSErpRequest,
    ProcesarPOSErpResultado,
    RecetaBOMCreate,
    RecetaBOMRead,
    RegistroVentaPOSCreate,
    RegistroVentaPOSRead,
    TaquillaKpiCircuitoResponse,
    TaquillaResumenCreate,
    TaquillaResumenRead,
    VistaEstadoConexionResponse,
    VistaPushBatchRequest,
    VistaPushBatchResponse,
)
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.ingesta_pos_service import IngestaPOSService
from app.services.inventario_erp_service import InventarioERPService

Q2 = Decimal("0.01")
Q4 = Decimal("0.0001")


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


class VistaOperacionesService:
    """Servicio unificado de integración VISTA Cinema:
    - Conciliación automática registros_venta_pos -> ERP (Doc 261 / 701) con explosión BOM
    - CRUD de Recetas/Combos BOM
    - Ingesta y consulta de Cartelera/Funciones con cruce CMMS (salas con incidencias activas)
    - Ingesta y KPIs de Taquilla (SPH y Strike Rate)
    - Diagnóstico de cobertura de homologación y modo demostración
    """

    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> VistaOperacionesService:
        return cls(db)

    def _get_system_actor(self) -> Empleado:
        actor = self.db.execute(
            select(Empleado)
            .where(Empleado.rol == RolEmpleado.SISTEMA, Empleado.activo.is_(True))
            .order_by(Empleado.id.asc())
            .limit(1)
        ).scalar_one_or_none()
        if actor is None:
            actor = self.db.execute(
                select(Empleado)
                .where(Empleado.rol == RolEmpleado.GERENTE, Empleado.activo.is_(True))
                .order_by(Empleado.id.asc())
                .limit(1)
            ).scalar_one_or_none()
        if actor is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="No existe un usuario activo de sistema/gerente para emitir documentos ERP.",
            )
        return actor

    def _tasa_bcv_actual(self) -> Decimal:
        try:
            snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
            return _d4(snap.tasa_usd)
        except Exception:
            return Decimal("0.0000")

    def _resolver_cine(self, cine_id: int | None, vista_cinema_code: str | None) -> Cine | None:
        if cine_id is not None:
            c = self.db.get(Cine, cine_id)
            if c is not None:
                return c
        if vista_cinema_code:
            code = vista_cinema_code.strip()
            return self.db.execute(
                select(Cine).where(func.lower(Cine.codigo_externo) == code.lower())
            ).scalar_one_or_none()
        return None

    def _resolver_sala(
        self,
        *,
        cine_id: int,
        sala_id: int | None,
        vista_screen_number: str | None,
    ) -> Sala | None:
        if sala_id is not None:
            s = self.db.get(Sala, sala_id)
            if s is not None and s.cine_id == cine_id:
                return s
        if vista_screen_number:
            num = vista_screen_number.strip()
            s = self.db.execute(
                select(Sala).where(
                    Sala.cine_id == cine_id,
                    func.lower(Sala.vista_screen_number) == num.lower(),
                )
            ).scalar_one_or_none()
            if s is not None:
                return s
            # Fallback por patrón "Sala <N>"
            patron = f"sala {num.lstrip('0') or num}%"
            return self.db.execute(
                select(Sala).where(
                    Sala.cine_id == cine_id,
                    func.lower(Sala.nombre).like(patron.lower()),
                )
            ).scalars().first()
        return None

    def _resolver_producto_por_sku(self, *, cine_id: int, sku: str) -> Producto | None:
        clean = sku.strip()
        # 1. Exacto por vista_item_code en la sede
        prod = self.db.execute(
            select(Producto).where(
                Producto.cine_id == cine_id,
                func.lower(Producto.vista_item_code) == clean.lower(),
            )
        ).scalars().first()
        if prod is not None:
            return prod
        # 2. Exacto por vista_item_code global (cine_id IS NULL) o cualquier sede con mismo nombre en esta sede
        global_prod = self.db.execute(
            select(Producto).where(func.lower(Producto.vista_item_code) == clean.lower())
        ).scalars().first()
        if global_prod is not None:
            if global_prod.cine_id == cine_id or global_prod.cine_id is None:
                return global_prod
            # Buscar equivalente en la sede solicitada por nombre
            local_eq = self.db.execute(
                select(Producto).where(
                    Producto.cine_id == cine_id,
                    func.lower(Producto.nombre) == global_prod.nombre.lower(),
                )
            ).scalars().first()
            if local_eq is not None:
                return local_eq
        # 3. Fallback: SKU igual al nombre del producto en esa sede
        return self.db.execute(
            select(Producto).where(
                Producto.cine_id == cine_id,
                func.lower(Producto.nombre) == clean.lower(),
            )
        ).scalars().first()

    def _stock_disponible_en_almacen(self, *, almacen_id: int, producto_id: int) -> int:
        qty = self.db.execute(
            select(func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0)).where(
                StockAlmacen.almacen_id == almacen_id,
                StockAlmacen.producto_id == producto_id,
            )
        ).scalar_one()
        return int(qty or 0)

    def _resolver_almacen_pos(self, *, cine_id: int, tipo_preferido: str) -> Almacen | None:
        prefijo = {
            "carameleria": "CAR",
            "cuarto_frio": "FRI",
            "deposito": "DEP",
        }.get(tipo_preferido, "CAR")
        alm = self.db.execute(
            select(Almacen).where(
                Almacen.codigo == f"{prefijo}-{cine_id}",
                Almacen.activo.is_(True),
            )
        ).scalar_one_or_none()
        if alm is not None:
            return alm
        tipo_enum = {
            "carameleria": TipoAlmacen.CARAMELERIA,
            "cuarto_frio": TipoAlmacen.CUARTO_FRIO,
            "deposito": TipoAlmacen.DEPOSITO,
        }.get(tipo_preferido, TipoAlmacen.CARAMELERIA)
        return self.db.execute(
            select(Almacen).where(
                Almacen.cine_id == cine_id,
                Almacen.tipo == tipo_enum,
                Almacen.activo.is_(True),
            )
        ).scalars().first()

    # ------------------------------------------------------------------
    # 1. CONCILIACIÓN AUTOMÁTICA POS -> MOTOR ERP (DOC 261 / 701)
    # ------------------------------------------------------------------
    def procesar_pendientes_erp(
        self,
        payload: ProcesarPOSErpRequest,
        *,
        actor: Empleado | None = None,
    ) -> ProcesarPOSErpResultado:
        actor_eff = actor or self._get_system_actor()
        erp = InventarioERPService.from_session(self.db)
        estados = ["pendiente", "discrepancia"] if payload.reprocesar_discrepancias else ["pendiente"]

        stmt = (
            select(RegistroVentaPOS)
            .where(
                RegistroVentaPOS.procesado_erp.is_(False),
                RegistroVentaPOS.estado_erp.in_(estados),
            )
            .order_by(RegistroVentaPOS.fecha.asc(), RegistroVentaPOS.id.asc())
            .limit(payload.limite)
        )
        if payload.cine_id is not None:
            stmt = stmt.where(RegistroVentaPOS.cine_id == payload.cine_id)

        registros = list(self.db.scalars(stmt).all())
        if not registros:
            return ProcesarPOSErpResultado(
                evaluados=0,
                aplicados=0,
                discrepancias=0,
                documentos_generados=0,
            )

        # Agrupar líneas válidas para emitir documentos consolidados por (cine_id, almacen_id, tipo_tx)
        lotes_venta: dict[tuple[int, int], list[tuple[RegistroVentaPOS, list[tuple[int, int]]]]] = defaultdict(list)
        lotes_anulacion: dict[tuple[int, int], list[tuple[RegistroVentaPOS, list[tuple[int, int]]]]] = defaultdict(list)

        discrepancias = 0
        errores_muestra: list[str] = []

        # Reserva virtual en memoria durante la corrida para validar stock acumulado por (almacen, producto)
        consumo_acumulado: dict[tuple[int, int], int] = defaultdict(int)
        # Cachés locales por lote para evitar queries N+1 sobre recetas BOM, almacenes y productos
        bom_cache: dict[int, list[ProductoRecetaBOM]] = {}
        alm_cache: dict[int, Almacen | None] = {}
        prod_cache: dict[int, Producto | None] = {}

        for reg in registros:
            prod = self._resolver_producto_por_sku(cine_id=reg.cine_id, sku=reg.producto_sku)
            if prod is None:
                reg.estado_erp = "discrepancia"
                reg.error_erp = f"SKU VISTA '{reg.producto_sku}' sin homologar en la sede {reg.cine_id}."
                discrepancias += 1
                if len(errores_muestra) < 10:
                    errores_muestra.append(f"[{reg.external_id}] {reg.error_erp}")
                continue
            prod_cache[prod.id] = prod

            # Buscar receta BOM activa (cacheada por producto dentro del lote)
            if prod.id not in bom_cache:
                bom_cache[prod.id] = list(
                    self.db.scalars(
                        select(ProductoRecetaBOM).where(
                            ProductoRecetaBOM.producto_padre_id == prod.id,
                            ProductoRecetaBOM.activo.is_(True),
                        )
                    ).all()
                )
            bom_rows = bom_cache[prod.id]

            # Cada item a descontar: (almacen_id, producto_id, cantidad)
            plan_movs: list[tuple[int, int, int]] = []
            error_reg: str | None = None

            if bom_rows:
                for b in bom_rows:
                    tipo_alm = b.almacen_origen_tipo if b.almacen_origen_tipo in ("carameleria", "cuarto_frio") else "carameleria"
                    alm = self._resolver_almacen_pos(cine_id=reg.cine_id, tipo_preferido=tipo_alm)
                    if alm is None:
                        error_reg = f"No existe almacén '{tipo_alm}' activo en sede {reg.cine_id}."
                        break
                    qty_req = max(1, int(math.ceil(Decimal(reg.cantidad) * Decimal(b.cantidad_insumo))))
                    plan_movs.append((alm.id, b.producto_insumo_id, qty_req))
            else:
                alm_car = self._resolver_almacen_pos(cine_id=reg.cine_id, tipo_preferido="carameleria")
                alm_fri = self._resolver_almacen_pos(cine_id=reg.cine_id, tipo_preferido="cuarto_frio")
                chosen_alm: Almacen | None = None
                if reg.tipo_transaccion == "venta":
                    if alm_car is not None:
                        disp_car = self._stock_disponible_en_almacen(almacen_id=alm_car.id, producto_id=prod.id) - consumo_acumulado[(alm_car.id, prod.id)]
                        if disp_car >= reg.cantidad:
                            chosen_alm = alm_car
                    if chosen_alm is None and alm_fri is not None:
                        disp_fri = self._stock_disponible_en_almacen(almacen_id=alm_fri.id, producto_id=prod.id) - consumo_acumulado[(alm_fri.id, prod.id)]
                        if disp_fri >= reg.cantidad:
                            chosen_alm = alm_fri
                    if chosen_alm is None:
                        chosen_alm = alm_car or alm_fri
                else:
                    chosen_alm = alm_car or alm_fri

                if chosen_alm is None:
                    error_reg = f"No existen almacenes de Barra/Cuarto Frío activos en sede {reg.cine_id}."
                else:
                    plan_movs.append((chosen_alm.id, prod.id, reg.cantidad))

            if error_reg:
                reg.estado_erp = "discrepancia"
                reg.error_erp = error_reg
                discrepancias += 1
                if len(errores_muestra) < 10:
                    errores_muestra.append(f"[{reg.external_id}] {error_reg}")
                continue

            # Validar stock disponible para ventas antes de aceptar el registro en el lote
            if reg.tipo_transaccion == "venta":
                stock_ok = True
                for alm_id, pid, qty_req in plan_movs:
                    disp = self._stock_disponible_en_almacen(almacen_id=alm_id, producto_id=pid) - consumo_acumulado[(alm_id, pid)]
                    if disp < qty_req:
                        if alm_id not in alm_cache:
                            alm_cache[alm_id] = self.db.get(Almacen, alm_id)
                        if pid not in prod_cache:
                            prod_cache[pid] = self.db.get(Producto, pid)
                        alm_obj = alm_cache[alm_id]
                        prod_obj = prod_cache[pid]
                        cod_alm = alm_obj.codigo if alm_obj else str(alm_id)
                        nom_p = prod_obj.nombre if prod_obj else str(pid)
                        reg.estado_erp = "discrepancia"
                        reg.error_erp = (
                            f"Stock insuficiente en {cod_alm} para '{nom_p}': "
                            f"requerido {qty_req}, disponible {max(disp, 0)}. Surta desde Depósito (311) y reprocese."
                        )
                        discrepancias += 1
                        if len(errores_muestra) < 10:
                            errores_muestra.append(f"[{reg.external_id}] {reg.error_erp}")
                        stock_ok = False
                        break
                if not stock_ok:
                    continue

                for alm_id, pid, qty_req in plan_movs:
                    consumo_acumulado[(alm_id, pid)] += qty_req

                # Agrupar por primer almacén (o separar si un combo mezcla CAR y FRI)
                por_almacen: dict[int, list[tuple[int, int]]] = defaultdict(list)
                for alm_id, pid, qty_req in plan_movs:
                    por_almacen[alm_id].append((pid, qty_req))
                for alm_id, items_alm in por_almacen.items():
                    lotes_venta[(reg.cine_id, alm_id)].append((reg, items_alm))
            else:
                por_almacen_an: dict[int, list[tuple[int, int]]] = defaultdict(list)
                for alm_id, pid, qty_req in plan_movs:
                    por_almacen_an[alm_id].append((pid, qty_req))
                for alm_id, items_alm in por_almacen_an.items():
                    lotes_anulacion[(reg.cine_id, alm_id)].append((reg, items_alm))

        self.db.flush()

        aplicados_ids: set[int] = set()
        correlativos: list[str] = []

        # Emitir documentos ERP 261 (SALIDA_POS) por (cine_id, almacen_id)
        for (cine_id, alm_id), entries in lotes_venta.items():
            qty_by_prod: dict[int, int] = defaultdict(int)
            regs_lote: list[RegistroVentaPOS] = []
            for reg, items_alm in entries:
                regs_lote.append(reg)
                for pid, q in items_alm:
                    qty_by_prod[pid] += q

            lineas = [
                DocumentoLineaCreate(
                    producto_id=pid,
                    cantidad=qty,
                    lote="GENERAL",
                    notas="Rebaje automático VISTA POS",
                )
                for pid, qty in qty_by_prod.items()
                if qty > 0
            ]
            if not lineas:
                continue

            stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")
            doc_read = erp.crear_documento(
                DocumentoInventarioCreate(
                    tipo_operacion=TipoOperacionInventario.SALIDA_POS,
                    almacen_origen_id=alm_id,
                    referencia_externa=f"VISTA-POS-{cine_id}-{stamp}",
                    motivo=f"Conciliación automática VISTA POS ({len(regs_lote)} transacciones)",
                    validar_inmediatamente=True,
                    lineas=lineas,
                ),
                actor=actor_eff,
            )
            correlativos.append(doc_read.correlativo)
            for reg in regs_lote:
                reg.procesado_erp = True
                reg.estado_erp = "aplicado"
                reg.error_erp = None
                reg.documento_inventario_id = doc_read.id
                aplicados_ids.add(reg.id)

        # Emitir reingresos por anulaciones VISTA vía ajuste positivo controlado (701)
        for (cine_id, alm_id), entries in lotes_anulacion.items():
            qty_by_prod_an: dict[int, int] = defaultdict(int)
            regs_lote_an: list[RegistroVentaPOS] = []
            for reg, items_alm in entries:
                regs_lote_an.append(reg)
                for pid, q in items_alm:
                    qty_by_prod_an[pid] += q

            lineas_conteo: list[ConteoLineaInput] = []
            for pid, qty_dev in qty_by_prod_an.items():
                actual = self._stock_disponible_en_almacen(almacen_id=alm_id, producto_id=pid)
                lineas_conteo.append(
                    ConteoLineaInput(
                        producto_id=pid,
                        lote="GENERAL",
                        cantidad_contada=actual + qty_dev,
                    )
                )
            if not lineas_conteo:
                continue

            res_conteo = erp.aplicar_conteo_fisico(
                ConteoFisicoRequest(
                    almacen_id=alm_id,
                    referencia_externa=f"VISTA-ANUL-{cine_id}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}",
                    motivo=f"Reingreso automático por anulación/reembolso VISTA POS ({len(regs_lote_an)} tx)",
                    lineas=lineas_conteo,
                ),
                actor=actor_eff,
            )
            doc_id_an: int | None = None
            if res_conteo.documento is not None:
                correlativos.append(res_conteo.documento.correlativo)
                doc_id_an = res_conteo.documento.id

            for reg in regs_lote_an:
                reg.procesado_erp = True
                reg.estado_erp = "aplicado"
                reg.error_erp = None
                if doc_id_an is not None:
                    reg.documento_inventario_id = doc_id_an
                aplicados_ids.add(reg.id)

        self.db.commit()
        return ProcesarPOSErpResultado(
            evaluados=len(registros),
            aplicados=len(aplicados_ids),
            discrepancias=discrepancias,
            documentos_generados=len(correlativos),
            correlativos=correlativos,
            errores_muestra=errores_muestra,
        )

    def listar_pendientes(
        self,
        *,
        cine_id: int | None = None,
        estado_erp: str | None = None,
        limit: int = 100,
    ) -> PendientesPOSResponse:
        base_filter = []
        if cine_id is not None:
            base_filter.append(RegistroVentaPOS.cine_id == cine_id)

        counts = dict(
            self.db.execute(
                select(RegistroVentaPOS.estado_erp, func.count(RegistroVentaPOS.id))
                .where(*base_filter)
                .group_by(RegistroVentaPOS.estado_erp)
            ).all()
        )

        stmt = (
            select(RegistroVentaPOS)
            .options(
                joinedload(RegistroVentaPOS.cine),
                joinedload(RegistroVentaPOS.documento_inventario),
            )
            .where(*base_filter)
            .order_by(RegistroVentaPOS.fecha.desc(), RegistroVentaPOS.id.desc())
            .limit(limit)
        )
        if estado_erp:
            stmt = stmt.where(RegistroVentaPOS.estado_erp == estado_erp)

        rows = list(self.db.scalars(stmt).all())
        items = [
            RegistroVentaPOSRead(
                id=r.id,
                external_id=r.external_id,
                fecha=r.fecha,
                monto=r.monto,
                producto_sku=r.producto_sku,
                cine_id=r.cine_id,
                cantidad=r.cantidad,
                moneda=r.moneda,
                tasa_bcv_aplicada=r.tasa_bcv_aplicada,
                tipo_transaccion="anulacion" if r.tipo_transaccion == "anulacion" else "venta",
                vista_order_id=r.vista_order_id,
                procesado_erp=r.procesado_erp,
                estado_erp=r.estado_erp,
                error_erp=r.error_erp,
                documento_inventario_id=r.documento_inventario_id,
                sede_nombre=r.cine.nombre if r.cine else None,
                documento_correlativo=r.documento_inventario.correlativo if r.documento_inventario else None,
            )
            for r in rows
        ]
        pend = int(counts.get("pendiente", 0))
        apli = int(counts.get("aplicado", 0))
        disc = int(counts.get("discrepancia", 0))
        return PendientesPOSResponse(
            total=pend + apli + disc + int(counts.get("omitido", 0)),
            pendientes=pend,
            aplicados=apli,
            discrepancias=disc,
            items=items,
        )

    # ------------------------------------------------------------------
    # 2. RECETAS / COMBOS (BOM)
    # ------------------------------------------------------------------
    def listar_recetas(
        self,
        *,
        producto_padre_id: int | None = None,
        cine_id: int | None = None,
    ) -> list[RecetaBOMRead]:
        stmt = (
            select(ProductoRecetaBOM)
            .options(
                joinedload(ProductoRecetaBOM.producto_padre).joinedload(Producto.cine),
                joinedload(ProductoRecetaBOM.producto_insumo),
            )
            .where(ProductoRecetaBOM.activo.is_(True))
            .order_by(ProductoRecetaBOM.producto_padre_id.asc(), ProductoRecetaBOM.id.asc())
        )
        if producto_padre_id is not None:
            stmt = stmt.where(ProductoRecetaBOM.producto_padre_id == producto_padre_id)

        rows = list(self.db.scalars(stmt).all())
        out: list[RecetaBOMRead] = []
        for r in rows:
            padre = r.producto_padre
            if cine_id is not None and padre and padre.cine_id != cine_id:
                continue
            out.append(
                RecetaBOMRead(
                    id=r.id,
                    producto_padre_id=r.producto_padre_id,
                    producto_padre_nombre=padre.nombre if padre else None,
                    producto_padre_sku=padre.vista_item_code if padre else None,
                    cine_id=padre.cine_id if padre else None,
                    sede_nombre=padre.cine.nombre if padre and padre.cine else None,
                    producto_insumo_id=r.producto_insumo_id,
                    producto_insumo_nombre=r.producto_insumo.nombre if r.producto_insumo else None,
                    cantidad_insumo=r.cantidad_insumo,
                    almacen_origen_tipo=r.almacen_origen_tipo,
                    activo=r.activo,
                    created_at=r.created_at,
                )
            )
        return out

    def crear_receta(self, payload: RecetaBOMCreate) -> RecetaBOMRead:
        if payload.producto_padre_id == payload.producto_insumo_id:
            raise HTTPException(400, "Un producto no puede ser insumo de sí mismo.")
        padre = self.db.get(Producto, payload.producto_padre_id)
        insumo = self.db.get(Producto, payload.producto_insumo_id)
        if padre is None or insumo is None:
            raise HTTPException(404, "Producto combo o producto insumo no encontrado.")

        existente = self.db.execute(
            select(ProductoRecetaBOM).where(
                ProductoRecetaBOM.producto_padre_id == padre.id,
                ProductoRecetaBOM.producto_insumo_id == insumo.id,
            )
        ).scalar_one_or_none()
        if existente is not None:
            existente.cantidad_insumo = payload.cantidad_insumo
            existente.almacen_origen_tipo = payload.almacen_origen_tipo
            existente.activo = True
            receta = existente
        else:
            receta = ProductoRecetaBOM(
                producto_padre_id=padre.id,
                producto_insumo_id=insumo.id,
                cantidad_insumo=payload.cantidad_insumo,
                almacen_origen_tipo=payload.almacen_origen_tipo,
                activo=True,
            )
            self.db.add(receta)

        padre.es_combo = True
        self.db.commit()
        self.db.refresh(receta)
        sede = self.db.get(Cine, padre.cine_id) if padre.cine_id else None
        return RecetaBOMRead(
            id=receta.id,
            producto_padre_id=receta.producto_padre_id,
            producto_padre_nombre=padre.nombre,
            producto_padre_sku=padre.vista_item_code,
            cine_id=padre.cine_id,
            sede_nombre=sede.nombre if sede else None,
            producto_insumo_id=receta.producto_insumo_id,
            producto_insumo_nombre=insumo.nombre,
            cantidad_insumo=receta.cantidad_insumo,
            almacen_origen_tipo=receta.almacen_origen_tipo,
            activo=receta.activo,
            created_at=receta.created_at,
        )

    def eliminar_receta(self, receta_id: int) -> None:
        receta = self.db.get(ProductoRecetaBOM, receta_id)
        if receta is None:
            raise HTTPException(404, f"Receta BOM {receta_id} no encontrada.")
        self.db.delete(receta)
        self.db.commit()

    # ------------------------------------------------------------------
    # 3. CARTELERA / FUNCIONES VISTA + CRUCE CMMS
    # ------------------------------------------------------------------
    def ingestar_funciones(self, payload: IngestaFuncionesRequest) -> IngestaFuncionesResponse:
        insertadas = 0
        actualizadas = 0
        errores = 0
        fechas_sedes: set[tuple[int, date]] = set()
        tasa_bcv = self._tasa_bcv_actual()

        # Precarga en lote de funciones existentes por vista_session_id (evita N+1 por función)
        session_ids = {item.vista_session_id.strip() for item in payload.root if item.vista_session_id}
        existentes_map = (
            {
                f.vista_session_id: f
                for f in self.db.scalars(
                    select(FuncionVista).where(FuncionVista.vista_session_id.in_(session_ids))
                ).all()
            }
            if session_ids
            else {}
        )

        for item in payload.root:
            cine = self._resolver_cine(item.cine_id, item.vista_cinema_code)
            if cine is None:
                errores += 1
                continue
            sala = self._resolver_sala(
                cine_id=cine.id,
                sala_id=item.sala_id,
                vista_screen_number=item.vista_screen_number,
            )
            cap = item.capacidad_sala if item.capacidad_sala > 0 else (sala.capacidad if sala else 0)
            inicio = _to_utc(item.inicio_utc)
            fin = _to_utc(item.fin_utc) if item.fin_utc else None
            rec_usd = _d2(item.recaudacion_usd)
            rec_bs = _d2(item.recaudacion_bs) if item.recaudacion_bs > 0 else _d2(rec_usd * tasa_bcv)

            sid_clean = item.vista_session_id.strip()
            existente = existentes_map.get(sid_clean)
            if existente is not None:
                existente.cine_id = cine.id
                existente.sala_id = sala.id if sala else existente.sala_id
                existente.vista_screen_number = item.vista_screen_number or existente.vista_screen_number
                existente.vista_film_code = item.vista_film_code or existente.vista_film_code
                existente.pelicula_titulo = item.pelicula_titulo.strip()
                existente.formato = item.formato
                existente.idioma = item.idioma
                existente.inicio_utc = inicio
                existente.fin_utc = fin
                existente.capacidad_sala = cap
                existente.boletos_vendidos = item.boletos_vendidos
                existente.recaudacion_usd = rec_usd
                existente.recaudacion_bs = rec_bs
                existente.estado = item.estado
                actualizadas += 1
            else:
                self.db.add(
                    FuncionVista(
                        vista_session_id=item.vista_session_id.strip(),
                        cine_id=cine.id,
                        sala_id=sala.id if sala else None,
                        vista_screen_number=item.vista_screen_number,
                        vista_film_code=item.vista_film_code,
                        pelicula_titulo=item.pelicula_titulo.strip(),
                        formato=item.formato,
                        idioma=item.idioma,
                        inicio_utc=inicio,
                        fin_utc=fin,
                        capacidad_sala=cap,
                        boletos_vendidos=item.boletos_vendidos,
                        recaudacion_usd=rec_usd,
                        recaudacion_bs=rec_bs,
                        estado=item.estado,
                    )
                )
                insertadas += 1

            fechas_sedes.add((cine.id, inicio.date()))

        self.db.flush()
        for cid, fecha_op in fechas_sedes:
            self._recalcular_resumen_desde_funciones(cine_id=cid, fecha_op=fecha_op)
        self.db.commit()
        return IngestaFuncionesResponse(
            insertadas=insertadas,
            actualizadas=actualizadas,
            errores=errores,
        )

    def _estados_cierre_incidencia(self) -> set[str]:
        rows = self.db.execute(
            select(IncidenciaEstado.codigo).where(IncidenciaEstado.es_cierre.is_(True))
        ).all()
        cierres = {str(r[0]).lower() for r in rows}
        cierres.add(EstadoIncidencia.CERRADA.value)
        cierres.add("resuelta")
        return cierres

    def listar_funciones(
        self,
        *,
        cine_id: int | None = None,
        fecha: date | None = None,
        solo_con_incidencia: bool = False,
        limit: int = 200,
    ) -> list[FuncionVistaRead]:
        stmt = (
            select(FuncionVista)
            .options(joinedload(FuncionVista.cine), joinedload(FuncionVista.sala))
            .order_by(FuncionVista.inicio_utc.asc(), FuncionVista.id.asc())
            .limit(limit)
        )
        if cine_id is not None:
            stmt = stmt.where(FuncionVista.cine_id == cine_id)
        if fecha is not None:
            start = datetime(fecha.year, fecha.month, fecha.day, tzinfo=timezone.utc)
            end = start + timedelta(days=1)
            stmt = stmt.where(FuncionVista.inicio_utc >= start, FuncionVista.inicio_utc < end)

        funciones = list(self.db.scalars(stmt).all())
        sala_ids = {f.sala_id for f in funciones if f.sala_id is not None}

        # Cruce CMMS: incidencias activas (no cerradas) por sala_id
        inc_por_sala: dict[int, list[Incidencia]] = defaultdict(list)
        if sala_ids:
            cierres = self._estados_cierre_incidencia()
            inc_rows = list(
                self.db.scalars(
                    select(Incidencia)
                    .where(Incidencia.sala_id.in_(sala_ids))
                    .order_by(Incidencia.created_at.desc())
                ).all()
            )
            for inc in inc_rows:
                if (inc.estado or "").lower() not in cierres:
                    inc_por_sala[inc.sala_id].append(inc)

        out: list[FuncionVistaRead] = []
        for f in funciones:
            incs = inc_por_sala.get(f.sala_id, []) if f.sala_id else []
            tiene_inc = len(incs) > 0
            if solo_con_incidencia and not tiene_inc:
                continue
            ocup = (
                _d2((Decimal(f.boletos_vendidos) / Decimal(f.capacidad_sala)) * Decimal("100"))
                if f.capacidad_sala > 0
                else Decimal("0.00")
            )
            alerta = None
            if tiene_inc:
                top = incs[0]
                alerta = f"#{top.id} ({top.prioridad.upper()}): {top.asunto}"
            out.append(
                FuncionVistaRead(
                    id=f.id,
                    vista_session_id=f.vista_session_id,
                    cine_id=f.cine_id,
                    sede_nombre=f.cine.nombre if f.cine else None,
                    sala_id=f.sala_id,
                    sala_nombre=f.sala.nombre if f.sala else None,
                    vista_screen_number=f.vista_screen_number,
                    vista_film_code=f.vista_film_code,
                    pelicula_titulo=f.pelicula_titulo,
                    formato=f.formato,
                    idioma=f.idioma,
                    inicio_utc=f.inicio_utc,
                    fin_utc=f.fin_utc,
                    capacidad_sala=f.capacidad_sala,
                    boletos_vendidos=f.boletos_vendidos,
                    ocupacion_pct=ocup,
                    recaudacion_usd=f.recaudacion_usd,
                    recaudacion_bs=f.recaudacion_bs,
                    estado=f.estado,
                    tiene_incidencia_activa=tiene_inc,
                    incidencias_activas_count=len(incs),
                    incidencia_alerta=alerta,
                )
            )
        return out

    # ------------------------------------------------------------------
    # 4. TAQUILLA Y KPIs (SPH / STRIKE RATE)
    # ------------------------------------------------------------------
    def _ventas_carameleria_dia(self, *, cine_id: int, fecha_op: date) -> tuple[Decimal, int]:
        start = datetime(fecha_op.year, fecha_op.month, fecha_op.day, tzinfo=timezone.utc)
        end = start + timedelta(days=1)
        row = self.db.execute(
            select(
                func.coalesce(func.sum(RegistroVentaPOS.monto), 0),
                func.count(RegistroVentaPOS.id),
            ).where(
                RegistroVentaPOS.cine_id == cine_id,
                RegistroVentaPOS.fecha >= start,
                RegistroVentaPOS.fecha < end,
                RegistroVentaPOS.tipo_transaccion == "venta",
            )
        ).one()
        return _d2(row[0]), int(row[1] or 0)

    def _recalcular_resumen_desde_funciones(self, *, cine_id: int, fecha_op: date) -> TaquillaResumenDiario:
        start = datetime(fecha_op.year, fecha_op.month, fecha_op.day, tzinfo=timezone.utc)
        end = start + timedelta(days=1)
        agg = self.db.execute(
            select(
                func.count(FuncionVista.id),
                func.coalesce(func.sum(FuncionVista.boletos_vendidos), 0),
                func.coalesce(func.sum(FuncionVista.capacidad_sala), 0),
                func.coalesce(func.sum(FuncionVista.recaudacion_usd), 0),
                func.coalesce(func.sum(FuncionVista.recaudacion_bs), 0),
            ).where(
                FuncionVista.cine_id == cine_id,
                FuncionVista.inicio_utc >= start,
                FuncionVista.inicio_utc < end,
            )
        ).one()
        v_caram, tx_caram = self._ventas_carameleria_dia(cine_id=cine_id, fecha_op=fecha_op)
        boletos = int(agg[1] or 0)
        sph = _d4(v_caram / Decimal(boletos)) if boletos > 0 else Decimal("0.0000")
        strike = _d2((Decimal(tx_caram) / Decimal(boletos)) * Decimal("100")) if boletos > 0 else Decimal("0.00")

        res = self.db.execute(
            select(TaquillaResumenDiario).where(
                TaquillaResumenDiario.cine_id == cine_id,
                TaquillaResumenDiario.fecha == fecha_op,
            )
        ).scalar_one_or_none()
        if res is None:
            res = TaquillaResumenDiario(cine_id=cine_id, fecha=fecha_op)
            self.db.add(res)
        res.funciones_programadas = int(agg[0] or 0)
        res.boletos_vendidos = boletos
        res.capacidad_total = int(agg[2] or 0)
        res.recaudacion_taquilla_usd = _d2(agg[3])
        res.recaudacion_taquilla_bs = _d2(agg[4])
        res.ventas_carameleria_usd = v_caram
        res.transacciones_carameleria = tx_caram
        res.sph_usd = sph
        res.strike_rate_pct = min(strike, Decimal("999.99"))
        res.fuente = "vista_funciones"
        return res

    def ingestar_taquilla(self, items: list[TaquillaResumenCreate]) -> int:
        actualizadas = 0
        tasa_bcv = self._tasa_bcv_actual()
        for item in items:
            cine = self._resolver_cine(item.cine_id, item.vista_cinema_code)
            if cine is None:
                continue
            v_caram, tx_caram = self._ventas_carameleria_dia(cine_id=cine.id, fecha_op=item.fecha)
            ventas_usd = _d2(item.ventas_carameleria_usd) if item.ventas_carameleria_usd is not None else v_caram
            tx_count = item.transacciones_carameleria if item.transacciones_carameleria is not None else tx_caram
            boletos = item.boletos_vendidos
            sph = _d4(ventas_usd / Decimal(boletos)) if boletos > 0 else Decimal("0.0000")
            strike = _d2((Decimal(tx_count) / Decimal(boletos)) * Decimal("100")) if boletos > 0 else Decimal("0.00")
            rec_bs = (
                _d2(item.recaudacion_taquilla_bs)
                if item.recaudacion_taquilla_bs > 0
                else _d2(item.recaudacion_taquilla_usd * tasa_bcv)
            )

            res = self.db.execute(
                select(TaquillaResumenDiario).where(
                    TaquillaResumenDiario.cine_id == cine.id,
                    TaquillaResumenDiario.fecha == item.fecha,
                )
            ).scalar_one_or_none()
            if res is None:
                res = TaquillaResumenDiario(cine_id=cine.id, fecha=item.fecha)
                self.db.add(res)
            res.funciones_programadas = item.funciones_programadas
            res.boletos_vendidos = boletos
            res.capacidad_total = item.capacidad_total
            res.recaudacion_taquilla_usd = _d2(item.recaudacion_taquilla_usd)
            res.recaudacion_taquilla_bs = rec_bs
            res.ventas_carameleria_usd = ventas_usd
            res.transacciones_carameleria = tx_count
            res.sph_usd = sph
            res.strike_rate_pct = min(strike, Decimal("999.99"))
            res.fuente = item.fuente
            actualizadas += 1
        self.db.commit()
        return actualizadas

    def obtener_taquilla_kpi(
        self,
        *,
        cine_id: int | None = None,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
    ) -> TaquillaKpiCircuitoResponse:
        stmt = (
            select(TaquillaResumenDiario)
            .options(joinedload(TaquillaResumenDiario.cine))
            .order_by(TaquillaResumenDiario.fecha.desc(), TaquillaResumenDiario.boletos_vendidos.desc())
        )
        if cine_id is not None:
            stmt = stmt.where(TaquillaResumenDiario.cine_id == cine_id)
        if fecha_desde is not None:
            stmt = stmt.where(TaquillaResumenDiario.fecha >= fecha_desde)
        if fecha_hasta is not None:
            stmt = stmt.where(TaquillaResumenDiario.fecha <= fecha_hasta)

        rows = list(self.db.scalars(stmt).all())
        tot_func = sum(r.funciones_programadas for r in rows)
        tot_bol = sum(r.boletos_vendidos for r in rows)
        tot_cap = sum(r.capacidad_total for r in rows)
        tot_taq_usd = _d2(sum((r.recaudacion_taquilla_usd for r in rows), Decimal("0.00")))
        tot_taq_bs = _d2(sum((r.recaudacion_taquilla_bs for r in rows), Decimal("0.00")))
        tot_car_usd = _d2(sum((r.ventas_carameleria_usd for r in rows), Decimal("0.00")))
        tot_tx = sum(r.transacciones_carameleria for r in rows)

        ocup_prom = _d2((Decimal(tot_bol) / Decimal(tot_cap)) * Decimal("100")) if tot_cap > 0 else Decimal("0.00")
        sph_circ = _d4(tot_car_usd / Decimal(tot_bol)) if tot_bol > 0 else Decimal("0.0000")
        strike_circ = _d2((Decimal(tot_tx) / Decimal(tot_bol)) * Decimal("100")) if tot_bol > 0 else Decimal("0.00")

        por_sede = [
            TaquillaResumenRead(
                id=r.id,
                cine_id=r.cine_id,
                sede_nombre=r.cine.nombre if r.cine else None,
                fecha=r.fecha,
                funciones_programadas=r.funciones_programadas,
                boletos_vendidos=r.boletos_vendidos,
                capacidad_total=r.capacidad_total,
                ocupacion_pct=(
                    _d2((Decimal(r.boletos_vendidos) / Decimal(r.capacidad_total)) * Decimal("100"))
                    if r.capacidad_total > 0
                    else Decimal("0.00")
                ),
                recaudacion_taquilla_usd=r.recaudacion_taquilla_usd,
                recaudacion_taquilla_bs=r.recaudacion_taquilla_bs,
                ventas_carameleria_usd=r.ventas_carameleria_usd,
                transacciones_carameleria=r.transacciones_carameleria,
                sph_usd=r.sph_usd,
                strike_rate_pct=r.strike_rate_pct,
                fuente=r.fuente,
            )
            for r in rows
        ]
        return TaquillaKpiCircuitoResponse(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            total_funciones=tot_func,
            total_boletos=tot_bol,
            capacidad_total=tot_cap,
            ocupacion_promedio_pct=ocup_prom,
            recaudacion_taquilla_usd=tot_taq_usd,
            recaudacion_taquilla_bs=tot_taq_bs,
            ventas_carameleria_usd=tot_car_usd,
            transacciones_carameleria=tot_tx,
            sph_circuito_usd=sph_circ,
            strike_rate_circuito_pct=min(strike_circ, Decimal("999.99")),
            por_sede=por_sede,
        )

    # ------------------------------------------------------------------
    # 5. ESTADO DE CONEXIÓN, PUSH UNIFICADO Y DEMO DE VALIDACIÓN
    # ------------------------------------------------------------------
    def obtener_estado_conexion(self) -> VistaEstadoConexionResponse:
        sedes_tot = int(self.db.scalar(select(func.count(Cine.id))) or 0)
        sedes_hom = int(
            self.db.scalar(
                select(func.count(Cine.id)).where(
                    Cine.codigo_externo.is_not(None),
                    Cine.codigo_externo != "",
                )
            )
            or 0
        )
        salas_tot = int(self.db.scalar(select(func.count(Sala.id))) or 0)
        salas_hom = int(
            self.db.scalar(
                select(func.count(Sala.id)).where(
                    Sala.vista_screen_number.is_not(None),
                    Sala.vista_screen_number != "",
                )
            )
            or 0
        )
        prods_tot = int(self.db.scalar(select(func.count(Producto.id))) or 0)
        prods_hom = int(
            self.db.scalar(
                select(func.count(Producto.id)).where(
                    Producto.vista_item_code.is_not(None),
                    Producto.vista_item_code != "",
                )
            )
            or 0
        )
        combos = int(
            self.db.scalar(select(func.count(Producto.id)).where(Producto.es_combo.is_(True))) or 0
        )
        bom = int(
            self.db.scalar(
                select(func.count(ProductoRecetaBOM.id)).where(ProductoRecetaBOM.activo.is_(True))
            )
            or 0
        )
        counts_pos = dict(
            self.db.execute(
                select(RegistroVentaPOS.estado_erp, func.count(RegistroVentaPOS.id)).group_by(
                    RegistroVentaPOS.estado_erp
                )
            ).all()
        )
        funciones_tot = int(self.db.scalar(select(func.count(FuncionVista.id))) or 0)

        # Salas que hoy tienen tanto funciones VISTA como incidencias abiertas
        cierres = self._estados_cierre_incidencia()
        salas_func = {
            r[0]
            for r in self.db.execute(
                select(FuncionVista.sala_id).where(FuncionVista.sala_id.is_not(None)).distinct()
            ).all()
        }
        salas_inc = 0
        if salas_func:
            inc_salas = {
                r[0]
                for r in self.db.execute(
                    select(Incidencia.sala_id, Incidencia.estado).where(Incidencia.sala_id.in_(salas_func))
                ).all()
                if (r[1] or "").lower() not in cierres
            }
            salas_inc = len(inc_salas)

        return VistaEstadoConexionResponse(
            vista_source=(settings.vista_source or "no_configurado").strip().lower(),
            vista_db_dialect=settings.vista_db_dialect,
            vista_connect_configurado=bool(settings.vista_connect_base_url and settings.vista_connect_token),
            vista_db_configurado=bool(settings.vista_db_host and settings.vista_db_name and settings.vista_db_query),
            vista_api_configurado=bool(settings.vista_api_url and settings.vista_api_token),
            vista_csv_configurado=bool(settings.vista_csv_path),
            push_agent_habilitado=bool(settings.cron_secret),
            sedes_totales=sedes_tot,
            sedes_homologadas=sedes_hom,
            salas_totales=salas_tot,
            salas_homologadas=salas_hom,
            productos_totales=prods_tot,
            productos_homologados=prods_hom,
            combos_configurados=combos,
            recetas_bom_activas=bom,
            ventas_pos_pendientes=int(counts_pos.get("pendiente", 0)),
            ventas_pos_aplicadas=int(counts_pos.get("aplicado", 0)),
            ventas_pos_discrepancias=int(counts_pos.get("discrepancia", 0)),
            funciones_registradas=funciones_tot,
            salas_con_incidencia_y_funcion=salas_inc,
        )

    def ejecutar_push_batch(
        self,
        payload: VistaPushBatchRequest,
        *,
        actor: Empleado | None = None,
    ) -> VistaPushBatchResponse:
        ingesta_svc = IngestaPOSService.from_session(self.db)
        res_ventas = ingesta_svc.procesar_ingesta(IngestaPOSRequest(payload.ventas))
        res_func = self.ingestar_funciones(IngestaFuncionesRequest(payload.funciones))
        taq_count = self.ingestar_taquilla(payload.taquilla) if payload.taquilla else 0
        res_erp: ProcesarPOSErpResultado | None = None
        if payload.procesar_erp and res_ventas.insertados > 0:
            res_erp = self.procesar_pendientes_erp(
                ProcesarPOSErpRequest(reprocesar_discrepancias=False, limite=1000),
                actor=actor,
            )
        return VistaPushBatchResponse(
            ventas=res_ventas,
            funciones=res_func,
            taquilla_actualizadas=taq_count,
            erp=res_erp,
        )

    def auto_homologar_plantilla(self) -> dict[str, int]:
        """Asigna códigos plantilla editables (CU-01, Screen 1, VST-XXXX) a registros sin código VISTA."""
        sedes_upd = 0
        salas_upd = 0
        prods_upd = 0

        for idx, cine in enumerate(self.db.scalars(select(Cine).order_by(Cine.id.asc())).all(), start=1):
            if not cine.codigo_externo:
                cine.codigo_externo = f"CU-{idx:02d}"
                sedes_upd += 1

        salas_por_cine: dict[int, int] = defaultdict(int)
        for sala in self.db.scalars(select(Sala).order_by(Sala.cine_id.asc(), Sala.id.asc())).all():
            salas_por_cine[sala.cine_id] += 1
            if not sala.vista_screen_number:
                salas_por_cine_num = salas_por_cine[sala.cine_id]
                sala.vista_screen_number = str(salas_por_cine_num)
                salas_upd += 1

        # Código homogéneo por nombre de producto para simular Vista Head Office ItemCode
        sku_by_name: dict[str, str] = {}
        seq = 100
        for prod in self.db.scalars(select(Producto).order_by(Producto.nombre.asc(), Producto.id.asc())).all():
            key = prod.nombre.strip().lower()
            if prod.vista_item_code:
                sku_by_name.setdefault(key, prod.vista_item_code)
            else:
                if key not in sku_by_name:
                    seq += 1
                    sku_by_name[key] = f"VST-{seq:04d}"
                prod.vista_item_code = sku_by_name[key]
                if "combo" in key:
                    prod.es_combo = True
                prods_upd += 1

        self.db.commit()
        return {
            "sedes_homologadas": sedes_upd,
            "salas_homologadas": salas_upd,
            "productos_homologados": prods_upd,
        }

    def ejecutar_demo_vista(self, *, actor: Empleado) -> VistaPushBatchResponse:
        """Inyecta un lote realista con estructura VISTA Connect (funciones, ventas POS y taquilla)
        para validar end-to-end todo el circuito antes de conectar con el servidor de TI.
        """
        self.auto_homologar_plantilla()

        sedes = list(
            self.db.scalars(
                select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc()).limit(5)
            ).all()
        )
        if not sedes:
            raise HTTPException(400, "No hay sedes activas para ejecutar la simulación VISTA.")

        ahora = datetime.now(timezone.utc)
        hoy = ahora.date()
        stamp = ahora.strftime("%Y%m%d%H%M%S")
        tasa_bcv = self._tasa_bcv_actual()

        peliculas = [
            ("F-AVTR3", "Avatar: Fuego y Ceniza", "Infinity Vision Atmos", "SUB"),
            ("F-DUNE3", "Duna: Mesías", "2D", "SUB"),
            ("F-ZOO2", "Zootopia 2", "2D", "DOB"),
            ("F-F1MOV", "F1: La Película", "Dolby Atmos", "SUB"),
        ]

        funciones_demo: list[FuncionVistaCreate] = []
        ventas_demo: list[RegistroVentaPOSCreate] = []
        taquilla_demo: list[TaquillaResumenCreate] = []

        for s_idx, sede in enumerate(sedes):
            salas = list(
                self.db.scalars(
                    select(Sala).where(Sala.cine_id == sede.id, Sala.activa.is_(True)).order_by(Sala.id.asc()).limit(3)
                ).all()
            )
            boletos_sede = 0
            cap_sede = 0
            rec_sede_usd = Decimal("0.00")
            func_count = 0

            for sl_idx, sala in enumerate(salas):
                fcode, titulo, fmt, idioma = peliculas[(s_idx + sl_idx) % len(peliculas)]
                for h_idx, hora_vet in enumerate((15, 18, 21)):
                    inicio = datetime(hoy.year, hoy.month, hoy.day, (hora_vet + 4) % 24, 30, tzinfo=timezone.utc)
                    cap = sala.capacidad or 120
                    vend = min(cap, max(18, int(cap * (0.48 + 0.12 * ((s_idx + sl_idx + h_idx) % 4)))))
                    rec_usd = _d2(Decimal(vend) * Decimal("6.50"))
                    funciones_demo.append(
                        FuncionVistaCreate(
                            vista_session_id=f"VST-SESS-{sede.id}-{sala.id}-{hoy.isoformat()}-{hora_vet}",
                            cine_id=sede.id,
                            vista_cinema_code=sede.codigo_externo,
                            sala_id=sala.id,
                            vista_screen_number=sala.vista_screen_number,
                            vista_film_code=fcode,
                            pelicula_titulo=titulo,
                            formato=fmt,
                            idioma=idioma,
                            inicio_utc=inicio,
                            fin_utc=inicio + timedelta(hours=2, minutes=15),
                            capacidad_sala=cap,
                            boletos_vendidos=vend,
                            recaudacion_usd=rec_usd,
                            recaudacion_bs=_d2(rec_usd * tasa_bcv),
                            estado="programada",
                        )
                    )
                    boletos_sede += vend
                    cap_sede += cap
                    rec_sede_usd += rec_usd
                    func_count += 1

            # Tomar hasta 2 productos con stock real en Barra/Cuarto Frío (y 1 sin stock si aplica para mostrar trazabilidad)
            stock_barra = list(
                self.db.execute(
                    select(Producto, StockAlmacen.cantidad_disponible)
                    .join(StockAlmacen, StockAlmacen.producto_id == Producto.id)
                    .join(Almacen, Almacen.id == StockAlmacen.almacen_id)
                    .where(
                        Almacen.cine_id == sede.id,
                        Almacen.tipo.in_([TipoAlmacen.CARAMELERIA, TipoAlmacen.CUARTO_FRIO]),
                        StockAlmacen.cantidad_disponible >= 2,
                    )
                    .order_by(StockAlmacen.cantidad_disponible.desc())
                    .limit(2)
                ).all()
            )
            caram_usd = Decimal("0.00")
            tx_caram = 0
            for p_idx, (prod, disp) in enumerate(stock_barra):
                qty_v = min(int(disp), 2)
                monto_v = _d2(Decimal(qty_v) * prod.precio)
                sku = prod.vista_item_code or prod.nombre
                ventas_demo.append(
                    RegistroVentaPOSCreate(
                        external_id=f"VST-DEMO-{stamp}-{sede.id}-{p_idx}",
                        fecha=ahora,
                        monto=monto_v,
                        producto_sku=sku,
                        cine_id=sede.id,
                        cantidad=qty_v,
                        moneda="USD",
                        tasa_bcv_aplicada=tasa_bcv if tasa_bcv > 0 else None,
                        tipo_transaccion="venta",
                        vista_order_id=f"ORD-{sede.codigo_externo or sede.id}-{stamp[-6:]}",
                    )
                )
                caram_usd += monto_v
                tx_caram += 1

            # Si la sede no tenía stock en barra todavía, tomar 1 producto de la sede para demostrar alerta de discrepancia
            if not stock_barra:
                any_prod = self.db.execute(
                    select(Producto).where(Producto.cine_id == sede.id).limit(1)
                ).scalar_one_or_none()
                if any_prod is not None:
                    monto_v = _d2(any_prod.precio * Decimal(2))
                    ventas_demo.append(
                        RegistroVentaPOSCreate(
                            external_id=f"VST-DEMO-{stamp}-{sede.id}-NS",
                            fecha=ahora,
                            monto=monto_v,
                            producto_sku=any_prod.vista_item_code or any_prod.nombre,
                            cine_id=sede.id,
                            cantidad=2,
                            moneda="USD",
                            tasa_bcv_aplicada=tasa_bcv if tasa_bcv > 0 else None,
                            tipo_transaccion="venta",
                            vista_order_id=f"ORD-{sede.codigo_externo or sede.id}-{stamp[-6:]}",
                        )
                    )
                    caram_usd += monto_v
                    tx_caram += 1

            if func_count > 0:
                taquilla_demo.append(
                    TaquillaResumenCreate(
                        cine_id=sede.id,
                        vista_cinema_code=sede.codigo_externo,
                        fecha=hoy,
                        funciones_programadas=func_count,
                        boletos_vendidos=boletos_sede,
                        capacidad_total=cap_sede,
                        recaudacion_taquilla_usd=rec_sede_usd,
                        recaudacion_taquilla_bs=_d2(rec_sede_usd * tasa_bcv),
                        ventas_carameleria_usd=caram_usd if caram_usd > 0 else _d2(Decimal(boletos_sede) * Decimal("4.25")),
                        transacciones_carameleria=tx_caram if tx_caram > 0 else max(1, int(boletos_sede * 0.52)),
                        fuente="vista_demo",
                    )
                )

        return self.ejecutar_push_batch(
            VistaPushBatchRequest(
                ventas=ventas_demo,
                funciones=funciones_demo,
                taquilla=taquilla_demo,
                procesar_erp=True,
            ),
            actor=actor,
        )
