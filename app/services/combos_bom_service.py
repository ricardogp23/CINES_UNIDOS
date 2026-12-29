from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
from math import floor
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.enums import CategoriaProducto, TipoAlmacen, TipoOperacionInventario
from app.models.inventario import Almacen, Producto, StockAlmacen
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.models.pos import ProductoRecetaBOM
from app.schemas.combos import (
    ComboComponenteOut,
    ComboCrearRequest,
    ComboGuardarRecetaRequest,
    ComboRecetaOut,
    CombosResumenOut,
    ComboVenderPosOut,
    ComboVenderPosRequest,
    ModoComboInventario,
    ProductoUnitarioRef,
)
from app.schemas.inventario_erp import DocumentoInventarioCreate, DocumentoLineaCreate
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.inventario_erp_service import InventarioERPService
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))
IVA_DIVISOR = Decimal("1.16")
Q2 = Decimal("0.01")
Q4 = Decimal("0.0001")

# Costo estándar estimado (% del PVP) cuando un producto unitario aún no tiene costo promedio en ERP
COSTO_FALLBACK_RATIO: dict[str, Decimal] = {
    "cotufas": Decimal("0.22"),
    "bebida": Decimal("0.28"),
    "salado": Decimal("0.42"),
    "comida": Decimal("0.44"),
    "golosina": Decimal("0.52"),
    "combo": Decimal("0.38"),
}


def _d2(v: Decimal | float | int | None) -> Decimal:
    return Decimal(str(v if v is not None else 0)).quantize(Q2, rounding=ROUND_HALF_UP)


def _d4(v: Decimal | float | int | None) -> Decimal:
    return Decimal(str(v if v is not None else 0)).quantize(Q4, rounding=ROUND_HALF_UP)


def _hoy_ve() -> datetime:
    return datetime.now(TZ_VE)


def _fmt_usd(v: Decimal | float) -> str:
    return f"${float(v):,.2f}"


def _fmt_bs(v: Decimal | float) -> str:
    s = f"{float(v):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {s}"


def _almacen_para_categoria(cat: str) -> str:
    c = cat.lower()
    if c in ("comida", "salado"):
        return "cuarto_frio"
    return "carameleria"


class CombosBOMService:
    """Gestor de Combos con Receta (BOM), cálculo de costos reales y explosión ERP 261."""

    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> CombosBOMService:
        return cls(db)

    def _get_tasa_bcv(self) -> Decimal:
        try:
            snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
            if snap and snap.tasa_usd:
                return _d4(snap.tasa_usd)
        except Exception:
            pass
        return Decimal("947.4000")

    def ensure_seeded(self) -> None:
        """Siembra automáticamente recetas BOM iniciales para los combos existentes usando productos reales de cada sede."""
        existing = int(self.db.scalar(select(func.count(ProductoRecetaBOM.id))) or 0)
        if existing > 0:
            return

        prods = list(self.db.execute(select(Producto).order_by(Producto.cine_id.asc(), Producto.id.asc())).scalars().all())
        if not prods:
            return

        by_cine: dict[int, list[Producto]] = {}
        for p in prods:
            if p.cine_id is not None:
                by_cine.setdefault(p.cine_id, []).append(p)

        def _pick(items: list[Producto], keywords: list[str], cats: list[str]) -> Producto | None:
            for kw in keywords:
                for p in items:
                    if not p.es_combo and kw in p.nombre.lower():
                        return p
            for c in cats:
                for p in items:
                    cv = p.categoria.value if hasattr(p.categoria, "value") else str(p.categoria)
                    if not p.es_combo and cv == c:
                        return p
            return None

        added = 0
        for cine_id, plist in by_cine.items():
            unitarios = [p for p in plist if not p.es_combo and "combo" not in p.nombre.lower()]
            if len(unitarios) < 2:
                continue

            cotufa_g = _pick(unitarios, ["cotufa grande", "cotufa extra", "cotufa"], ["cotufas"])
            cotufa_m = _pick(unitarios, ["cotufa mediana", "cotufa"], ["cotufas"]) or cotufa_g
            beb_g = _pick(unitarios, ["bebida grande", "refresco grande", "bebida"], ["bebida"])
            beb_m = _pick(unitarios, ["bebida mediana", "refresco mediano", "bebida"], ["bebida"]) or beb_g
            teq = _pick(unitarios, ["teque", "nugget", "hot dog", "perro"], ["comida", "salado"])
            gol = _pick(unitarios, ["chocol", "m&m", "gomita", "bati", "bin bin"], ["golosina"])

            combos = [p for p in plist if p.es_combo or p.categoria == CategoriaProducto.COMBO or "combo" in p.nombre.lower()]
            for cb in combos:
                if not cb.es_combo:
                    cb.es_combo = True
                nm = cb.nombre.lower()
                # Detectar si es coleccionable/promocional para asignar modo híbrido cupo_y_componentes
                if any(k in nm for k in ("llavero", "coleccion", "vaso", "promo", "estreno")):
                    cb.modo_combo_inventario = "cupo_y_componentes"
                else:
                    cb.modo_combo_inventario = "kit_virtual"

                specs: list[tuple[Producto | None, Decimal]] = []
                if "mega" in nm or "maxi" in nm or "para dos" in nm or "todos" in nm:
                    specs.append((cotufa_g, Decimal("1")))
                    specs.append((beb_g, Decimal("2")))
                    if "nugget" in nm or "teque" in nm or "hot dog" in nm or "plus" in nm:
                        specs.append((teq, Decimal("1")))
                    elif gol:
                        specs.append((gol, Decimal("1")))
                elif "teque" in nm or "hot dog" in nm or "hamburg" in nm or "burger" in nm or "churro" in nm or "roll" in nm:
                    specs.append((teq or cotufa_m, Decimal("1")))
                    specs.append((beb_m, Decimal("1")))
                    if cotufa_m and teq and cotufa_m.id != teq.id:
                        specs.append((cotufa_m, Decimal("1")))
                else:
                    specs.append((cotufa_m, Decimal("1")))
                    specs.append((beb_m, Decimal("1")))
                    if gol and ("llavero" in nm or "infantil" in nm or "kids" in nm):
                        specs.append((gol, Decimal("1")))

                vistos: set[int] = set()
                for ins, qty in specs:
                    if ins is None or ins.id == cb.id or ins.id in vistos:
                        continue
                    vistos.add(ins.id)
                    cv = ins.categoria.value if hasattr(ins.categoria, "value") else str(ins.categoria)
                    self.db.add(
                        ProductoRecetaBOM(
                            producto_padre_id=cb.id,
                            producto_insumo_id=ins.id,
                            cantidad_insumo=qty,
                            almacen_origen_tipo=_almacen_para_categoria(cv),
                            activo=True,
                        )
                    )
                    added += 1

        if added > 0:
            self.db.commit()

    def _stock_y_costos_por_producto(self, producto_ids: list[int]) -> dict[int, tuple[int, Decimal]]:
        """Retorna {producto_id: (stock_total_erp, costo_promedio_usd)} en 1 sola consulta."""
        if not producto_ids:
            return {}
        rows = self.db.execute(
            select(
                StockAlmacen.producto_id,
                func.coalesce(func.sum(StockAlmacen.cantidad_disponible), 0).label("qty"),
                func.coalesce(
                    func.sum(StockAlmacen.cantidad_disponible * StockAlmacen.costo_promedio_usd),
                    Decimal("0"),
                ).label("val"),
                func.coalesce(func.avg(StockAlmacen.costo_promedio_usd), Decimal("0")).label("avg_cost"),
            )
            .join(Almacen, StockAlmacen.almacen_id == Almacen.id)
            .where(
                StockAlmacen.producto_id.in_(producto_ids),
                Almacen.es_virtual.is_(False),
                Almacen.es_transito.is_(False),
                Almacen.activo.is_(True),
            )
            .group_by(StockAlmacen.producto_id)
        ).all()
        out: dict[int, tuple[int, Decimal]] = {}
        for r in rows:
            qty = int(r.qty or 0)
            if qty > 0 and Decimal(str(r.val or 0)) > 0:
                costo = _d4(Decimal(str(r.val)) / Decimal(qty))
            else:
                costo = _d4(r.avg_cost or 0)
            out[int(r.producto_id)] = (qty, costo)
        return out

    def _costo_unitario_efectivo(self, p: Producto, stock_map: dict[int, tuple[int, Decimal]]) -> Decimal:
        _, erp_cost = stock_map.get(p.id, (0, Decimal("0")))
        if erp_cost > Decimal("0"):
            # Si el costo cargado por migración inicial era igual al PVP, aplicamos ratio realista de food cost
            if erp_cost >= p.precio * Decimal("0.88"):
                cat = p.categoria.value if hasattr(p.categoria, "value") else str(p.categoria)
                return _d4(p.precio * COSTO_FALLBACK_RATIO.get(cat, Decimal("0.38")))
            return _d4(erp_cost)
        cat = p.categoria.value if hasattr(p.categoria, "value") else str(p.categoria)
        return _d4(p.precio * COSTO_FALLBACK_RATIO.get(cat, Decimal("0.38")))

    def _stock_disponible_efectivo(self, p: Producto, stock_map: dict[int, tuple[int, Decimal]]) -> int:
        erp_qty, _ = stock_map.get(p.id, (0, Decimal("0")))
        return max(erp_qty, int(p.stock_actual or 0))

    def _build_combo_out(
        self,
        cb: Producto,
        recetas: list[ProductoRecetaBOM],
        stock_map: dict[int, tuple[int, Decimal]],
        tasa: Decimal,
    ) -> ComboRecetaOut:
        comps: list[ComboComponenteOut] = []
        costo_bom = Decimal("0.00")
        suma_pvp = Decimal("0.00")
        min_armable: int | None = None
        cuello: str | None = None

        for r in recetas:
            ins = r.producto_insumo
            if ins is None:
                continue
            costo_u = self._costo_unitario_efectivo(ins, stock_map)
            costo_ln = _d2(costo_u * r.cantidad_insumo)
            pvp_ln = _d2(ins.precio * r.cantidad_insumo)
            stk = self._stock_disponible_efectivo(ins, stock_map)
            posibles = int(floor(Decimal(stk) / r.cantidad_insumo)) if r.cantidad_insumo > 0 else 0

            costo_bom += costo_ln
            suma_pvp += pvp_ln
            if min_armable is None or posibles < min_armable:
                min_armable = posibles
                cuello = ins.nombre

            cat_i = ins.categoria.value if hasattr(ins.categoria, "value") else str(ins.categoria)
            comps.append(
                ComboComponenteOut(
                    id=r.id,
                    producto_insumo_id=ins.id,
                    producto_insumo_nombre=ins.nombre,
                    categoria=cat_i,
                    cantidad_insumo=r.cantidad_insumo,
                    almacen_origen_tipo=r.almacen_origen_tipo,
                    precio_unitario_usd=_d2(ins.precio),
                    costo_unitario_usd=costo_u,
                    costo_linea_usd=costo_ln,
                    pvp_linea_usd=pvp_ln,
                    stock_disponible_sede=stk,
                    combos_posibles_con_componente=posibles,
                )
            )

        tiene_receta = len(comps) > 0
        precio_usd = _d2(cb.precio)
        precio_bs = _d2(precio_usd * tasa)
        pvp_sin_iva = _d2(precio_usd / IVA_DIVISOR) if precio_usd > 0 else Decimal("0.00")
        costo_bom = _d2(costo_bom)
        costo_bom_bs = _d2(costo_bom * tasa)
        suma_pvp = _d2(suma_pvp)
        ahorro = _d2(max(Decimal("0.00"), suma_pvp - precio_usd)) if tiene_receta else Decimal("0.00")
        ahorro_pct = _d2((ahorro / suma_pvp) * Decimal("100")) if suma_pvp > 0 else Decimal("0.00")

        margen_usd = _d2(pvp_sin_iva - costo_bom) if tiene_receta else Decimal("0.00")
        margen_pct = _d2((margen_usd / pvp_sin_iva) * Decimal("100")) if (tiene_receta and pvp_sin_iva > 0) else Decimal("0.00")
        food_cost_pct = _d2((costo_bom / pvp_sin_iva) * Decimal("100")) if (tiene_receta and pvp_sin_iva > 0) else Decimal("0.00")

        modo: ModoComboInventario = (
            "cupo_y_componentes" if cb.modo_combo_inventario == "cupo_y_componentes" else "kit_virtual"
        )
        stock_armable = min_armable if min_armable is not None else int(cb.stock_actual or 0)
        if modo == "cupo_y_componentes" and cb.stock_actual is not None:
            stock_armable = min(stock_armable, max(0, int(cb.stock_actual)))
            if int(cb.stock_actual) < (min_armable if min_armable is not None else 999999):
                cuello = f"Cupo promocional del combo ({cb.stock_actual} und)"

        cat_cb = cb.categoria.value if hasattr(cb.categoria, "value") else str(cb.categoria)
        return ComboRecetaOut(
            producto_id=cb.id,
            cine_id=cb.cine_id,
            sede_nombre=cb.cine.nombre if cb.cine else "Circuito",
            nombre=cb.nombre,
            descripcion=cb.descripcion,
            foto_url=cb.foto_url,
            categoria=cat_cb,
            precio_usd=precio_usd,
            precio_bs=precio_bs,
            pvp_sin_iva_usd=pvp_sin_iva,
            stock_actual=int(cb.stock_actual or 0),
            stock_minimo=int(cb.stock_minimo or 0),
            es_combo=cb.es_combo,
            modo_combo_inventario=modo,
            tiene_receta=tiene_receta,
            componentes=comps,
            costo_bom_usd=costo_bom,
            costo_bom_bs=costo_bom_bs,
            suma_pvp_unitarios_usd=suma_pvp,
            ahorro_cliente_usd=ahorro,
            ahorro_cliente_pct=ahorro_pct,
            margen_bruto_usd=margen_usd,
            margen_bruto_pct=margen_pct,
            food_cost_pct=food_cost_pct,
            stock_armable=stock_armable,
            componente_cuello_botella=cuello,
        )

    def obtener_resumen(self, *, cine_id: int | None = None, q: str | None = None) -> CombosResumenOut:
        self.ensure_seeded()
        tasa = self._get_tasa_bcv()

        # Determinar sede de trabajo (cuando cine_id es None, usar la sede con mayor catálogo para gestión clara replicable a 20 sedes)
        sede_ref: Cine | None = None
        if cine_id is not None:
            sede_ref = self.db.get(Cine, cine_id)
        if sede_ref is None:
            top_cine_id = self.db.scalar(
                select(Producto.cine_id)
                .where(Producto.cine_id.is_not(None), Producto.es_combo.is_(True))
                .group_by(Producto.cine_id)
                .order_by(func.count(Producto.id).desc())
                .limit(1)
            )
            if top_cine_id:
                sede_ref = self.db.get(Cine, int(top_cine_id))
            else:
                sede_ref = self.db.scalar(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc()).limit(1))

        ref_id = sede_ref.id if sede_ref else None
        ref_nombre = sede_ref.nombre if sede_ref else "Circuito"

        prod_stmt = select(Producto).options(joinedload(Producto.cine))
        if ref_id is not None:
            prod_stmt = prod_stmt.where(Producto.cine_id == ref_id)
        prods = list(self.db.execute(prod_stmt.order_by(Producto.nombre.asc())).scalars().all())

        combos_rows = [
            p for p in prods if p.es_combo or p.categoria == CategoriaProducto.COMBO or "combo" in p.nombre.lower()
        ]
        if q and q.strip():
            ql = q.strip().lower()
            combos_rows = [p for p in combos_rows if ql in p.nombre.lower() or (p.descripcion and ql in p.descripcion.lower())]

        unitarios_rows = [
            p for p in prods if not p.es_combo and p.categoria != CategoriaProducto.COMBO and "combo" not in p.nombre.lower()
        ]

        combo_ids = [c.id for c in combos_rows]
        recetas_rows: list[ProductoRecetaBOM] = []
        if combo_ids:
            recetas_rows = list(
                self.db.execute(
                    select(ProductoRecetaBOM)
                    .options(joinedload(ProductoRecetaBOM.producto_insumo))
                    .where(
                        ProductoRecetaBOM.producto_padre_id.in_(combo_ids),
                        ProductoRecetaBOM.activo.is_(True),
                    )
                    .order_by(ProductoRecetaBOM.id.asc())
                )
                .scalars()
                .all()
            )

        rec_by_padre: dict[int, list[ProductoRecetaBOM]] = {}
        all_ids = set(combo_ids) | {u.id for u in unitarios_rows}
        for r in recetas_rows:
            rec_by_padre.setdefault(r.producto_padre_id, []).append(r)
            all_ids.add(r.producto_insumo_id)

        stock_map = self._stock_y_costos_por_producto(list(all_ids))

        combos_out = [
            self._build_combo_out(cb, rec_by_padre.get(cb.id, []), stock_map, tasa)
            for cb in combos_rows
        ]
        combos_out.sort(key=lambda x: (not x.tiene_receta, -float(x.precio_usd), x.nombre.lower()))

        unitarios_out = [
            ProductoUnitarioRef(
                id=u.id,
                cine_id=u.cine_id,
                sede_nombre=u.cine.nombre if u.cine else ref_nombre,
                nombre=u.nombre,
                categoria=u.categoria.value if hasattr(u.categoria, "value") else str(u.categoria),
                precio_usd=_d2(u.precio),
                costo_erp_usd=self._costo_unitario_efectivo(u, stock_map),
                stock_actual=self._stock_disponible_efectivo(u, stock_map),
            )
            for u in unitarios_rows
        ]

        con_rec = [c for c in combos_out if c.tiene_receta]
        fc_prom = (
            _d2(sum((c.food_cost_pct for c in con_rec), Decimal("0.00")) / Decimal(len(con_rec)))
            if con_rec
            else Decimal("0.00")
        )
        mg_prom = (
            _d2(sum((c.margen_bruto_pct for c in con_rec), Decimal("0.00")) / Decimal(len(con_rec)))
            if con_rec
            else Decimal("0.00")
        )
        bloqueados = sum(1 for c in con_rec if c.stock_armable <= 0)

        return CombosResumenOut(
            tasa_bcv_vigente=tasa,
            sede_referencia_id=ref_id,
            sede_referencia_nombre=ref_nombre,
            total_combos=len(combos_out),
            combos_con_receta=len(con_rec),
            combos_sin_receta=len(combos_out) - len(con_rec),
            food_cost_promedio_pct=fc_prom,
            margen_promedio_pct=mg_prom,
            combos_bloqueados_stock=bloqueados,
            combos=combos_out,
            productos_unitarios=unitarios_out,
        )

    def _aplicar_receta_a_producto(
        self,
        combo: Producto,
        componentes: list[tuple[int, Decimal, str]],
        *,
        modo: ModoComboInventario,
        precio_usd: Decimal | None = None,
        stock_actual: int | None = None,
    ) -> None:
        combo.es_combo = True
        combo.modo_combo_inventario = modo
        if precio_usd is not None:
            combo.precio = _d2(precio_usd)
        if stock_actual is not None:
            combo.stock_actual = stock_actual

        # Reemplazar líneas BOM existentes
        existentes = list(
            self.db.execute(
                select(ProductoRecetaBOM).where(ProductoRecetaBOM.producto_padre_id == combo.id)
            ).scalars().all()
        )
        for ex in existentes:
            self.db.delete(ex)
        self.db.flush()

        vistos: set[int] = set()
        for ins_id, qty, alm_tipo in componentes:
            if ins_id == combo.id or ins_id in vistos:
                continue
            vistos.add(ins_id)
            self.db.add(
                ProductoRecetaBOM(
                    producto_padre_id=combo.id,
                    producto_insumo_id=ins_id,
                    cantidad_insumo=_d4(qty),
                    almacen_origen_tipo=alm_tipo,
                    activo=True,
                )
            )

    def _replicar_receta_red(
        self,
        combo_base: Producto,
        componentes_base: list[tuple[Producto, Decimal, str]],
        *,
        modo: ModoComboInventario,
        precio_usd: Decimal | None,
    ) -> int:
        """Replica el combo y su receta BOM a todas las demás sedes emparejando productos por nombre."""
        otras_sedes = list(
            self.db.execute(
                select(Cine).where(Cine.activo.is_(True), Cine.id != combo_base.cine_id)
            ).scalars().all()
        )
        sede_ids = [s.id for s in otras_sedes]
        prods_por_sede: dict[int, list[Producto]] = defaultdict(list)
        if sede_ids:
            for p in self.db.execute(
                select(Producto).where(Producto.cine_id.in_(sede_ids))
            ).scalars().all():
                if p.cine_id is not None:
                    prods_por_sede[p.cine_id].append(p)

        replicadas = 0
        for sede in otras_sedes:
            prods_sede = prods_por_sede.get(sede.id, [])
            by_name = {p.nombre.strip().lower(): p for p in prods_sede}
            cb_sede = by_name.get(combo_base.nombre.strip().lower())
            if cb_sede is None:
                cb_sede = Producto(
                    cine_id=sede.id,
                    nombre=combo_base.nombre,
                    descripcion=combo_base.descripcion,
                    foto_url=combo_base.foto_url,
                    categoria=combo_base.categoria,
                    precio=_d2(precio_usd if precio_usd is not None else combo_base.precio),
                    stock_actual=combo_base.stock_actual,
                    stock_minimo=combo_base.stock_minimo,
                    es_combo=True,
                    modo_combo_inventario=modo,
                )
                self.db.add(cb_sede)
                self.db.flush()

            comps_sede: list[tuple[int, Decimal, str]] = []
            for prod_comp, qty, alm_tipo in componentes_base:
                match = by_name.get(prod_comp.nombre.strip().lower())
                if match is None:
                    # Fallback por misma categoría
                    match = next((p for p in prods_sede if not p.es_combo and p.categoria == prod_comp.categoria), None)
                if match is not None and match.id != cb_sede.id:
                    comps_sede.append((match.id, qty, alm_tipo))
            if comps_sede:
                self._aplicar_receta_a_producto(
                    cb_sede,
                    comps_sede,
                    modo=modo,
                    precio_usd=precio_usd,
                )
                replicadas += 1
        return replicadas

    def guardar_receta_combo(self, producto_id: int, payload: ComboGuardarRecetaRequest) -> ComboRecetaOut:
        combo = self.db.scalar(
            select(Producto).options(joinedload(Producto.cine)).where(Producto.id == producto_id)
        )
        if combo is None:
            raise ValueError(f"Combo #{producto_id} no encontrado.")

        comp_req_ids = {c.producto_insumo_id for c in payload.componentes}
        insumos_map = (
            {
                p.id: p
                for p in self.db.scalars(
                    select(Producto).where(Producto.id.in_(comp_req_ids))
                ).all()
            }
            if comp_req_ids
            else {}
        )
        comps_ids: list[tuple[int, Decimal, str]] = []
        comps_objs: list[tuple[Producto, Decimal, str]] = []
        for c in payload.componentes:
            ins = insumos_map.get(c.producto_insumo_id)
            if ins is None:
                raise ValueError(f"Producto componente #{c.producto_insumo_id} no encontrado.")
            if ins.id == combo.id:
                raise ValueError("Un combo no puede ser componente de sí mismo.")
            comps_ids.append((ins.id, c.cantidad_insumo, c.almacen_origen_tipo))
            comps_objs.append((ins, c.cantidad_insumo, c.almacen_origen_tipo))

        self._aplicar_receta_a_producto(
            combo,
            comps_ids,
            modo=payload.modo_combo_inventario,
            precio_usd=payload.precio_usd,
            stock_actual=payload.stock_actual,
        )
        if payload.replicar_todas_sedes:
            self._replicar_receta_red(
                combo,
                comps_objs,
                modo=payload.modo_combo_inventario,
                precio_usd=payload.precio_usd,
            )
        self.db.commit()

        tasa = self._get_tasa_bcv()
        recetas = list(
            self.db.execute(
                select(ProductoRecetaBOM)
                .options(joinedload(ProductoRecetaBOM.producto_insumo))
                .where(ProductoRecetaBOM.producto_padre_id == combo.id, ProductoRecetaBOM.activo.is_(True))
            ).scalars().all()
        )
        ids = [combo.id] + [r.producto_insumo_id for r in recetas]
        stock_map = self._stock_y_costos_por_producto(ids)
        return self._build_combo_out(combo, recetas, stock_map, tasa)

    def crear_combo(self, payload: ComboCrearRequest) -> ComboRecetaOut:
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")

        tasa = self._get_tasa_bcv()
        combo = Producto(
            cine_id=sede.id,
            nombre=payload.nombre.strip(),
            descripcion=payload.descripcion.strip() if payload.descripcion else None,
            categoria=CategoriaProducto.COMBO,
            precio=_d2(payload.precio_usd),
            precio_bs=_d2(payload.precio_usd * tasa),
            stock_actual=payload.stock_actual,
            stock_minimo=payload.stock_minimo,
            es_combo=True,
            modo_combo_inventario=payload.modo_combo_inventario,
        )
        self.db.add(combo)
        self.db.flush()

        comp_req_ids = {c.producto_insumo_id for c in payload.componentes}
        insumos_map = (
            {
                p.id: p
                for p in self.db.scalars(
                    select(Producto).where(Producto.id.in_(comp_req_ids))
                ).all()
            }
            if comp_req_ids
            else {}
        )
        comps_ids: list[tuple[int, Decimal, str]] = []
        comps_objs: list[tuple[Producto, Decimal, str]] = []
        for c in payload.componentes:
            ins = insumos_map.get(c.producto_insumo_id)
            if ins is None:
                raise ValueError(f"Producto componente #{c.producto_insumo_id} no encontrado.")
            comps_ids.append((ins.id, c.cantidad_insumo, c.almacen_origen_tipo))
            comps_objs.append((ins, c.cantidad_insumo, c.almacen_origen_tipo))

        self._aplicar_receta_a_producto(
            combo,
            comps_ids,
            modo=payload.modo_combo_inventario,
            precio_usd=payload.precio_usd,
            stock_actual=payload.stock_actual,
        )
        if payload.replicar_todas_sedes:
            self._replicar_receta_red(
                combo,
                comps_objs,
                modo=payload.modo_combo_inventario,
                precio_usd=payload.precio_usd,
            )
        self.db.commit()

        refreshed = self.db.scalar(
            select(Producto).options(joinedload(Producto.cine)).where(Producto.id == combo.id)
        )
        assert refreshed is not None
        recetas = list(
            self.db.execute(
                select(ProductoRecetaBOM)
                .options(joinedload(ProductoRecetaBOM.producto_insumo))
                .where(ProductoRecetaBOM.producto_padre_id == refreshed.id, ProductoRecetaBOM.activo.is_(True))
            ).scalars().all()
        )
        ids = [refreshed.id] + [r.producto_insumo_id for r in recetas]
        stock_map = self._stock_y_costos_por_producto(ids)
        return self._build_combo_out(refreshed, recetas, stock_map, tasa)

    def vender_combo_pos(
        self, producto_id: int, payload: ComboVenderPosRequest, *, actor: Empleado
    ) -> ComboVenderPosOut:
        """Ejecuta una Salida POS 261 del Combo explotando su receta BOM en el motor ERP."""
        combo = self.db.get(Producto, producto_id)
        if combo is None:
            raise ValueError(f"Combo #{producto_id} no encontrado.")
        if combo.cine_id is None:
            raise ValueError("El combo debe pertenecer a una sede física para ejecutar Salida POS 261.")

        almacen_barra = self.db.scalar(
            select(Almacen).where(
                Almacen.cine_id == combo.cine_id,
                Almacen.tipo == TipoAlmacen.CARAMELERIA,
                Almacen.activo.is_(True),
            )
        )
        if almacen_barra is None:
            raise ValueError("No se encontró el almacén Barra Caramelería para la sede del combo.")

        erp = InventarioERPService(self.db)
        doc = erp.crear_documento(
            DocumentoInventarioCreate(
                tipo_operacion=TipoOperacionInventario.SALIDA_POS,
                almacen_origen_id=almacen_barra.id,
                referencia_externa=payload.referencia_externa or f"POS-COMBO-{combo.id}",
                motivo=payload.motivo or f"Venta POS 261 de {payload.cantidad} × {combo.nombre} (explosión BOM)",
                validar_inmediatamente=True,
                lineas=[
                    DocumentoLineaCreate(
                        producto_id=combo.id,
                        cantidad=payload.cantidad,
                        lote="GENERAL",
                        notas=f"Explosión BOM solicitada desde Caramelería ({combo.modo_combo_inventario})",
                    )
                ],
            ),
            actor=actor,
        )
        self.db.refresh(combo)
        desc_componentes = [
            f"-{ln.cantidad_enviada} × {ln.producto_nombre}" for ln in doc.lineas
        ]
        return ComboVenderPosOut(
            documento_id=doc.id,
            correlativo=doc.correlativo,
            codigo_sap=doc.codigo_sap,
            combo_nombre=combo.nombre,
            cantidad_combos=payload.cantidad,
            modo_combo_inventario=combo.modo_combo_inventario,
            cupo_combo_restante=combo.stock_actual if combo.modo_combo_inventario == "cupo_y_componentes" else None,
            componentes_rebajados=desc_componentes,
            valor_costo_rebajado_usd=_d2(doc.valor_total_usd),
        )

    def exportar_pdf(self, *, cine_id: int | None = None, actor: Empleado | None = None) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(cine_id=cine_id)
        pdf = CinesPdfBuilder(
            title="Ingeniería de Menú — Combos, Recetas BOM y Costeo",
            subtitle="Costo real por receta, Food Cost %, Margen Bruto y Stock Armable por componente",
            filtros=f"Sede referencia: {res.sede_referencia_nombre}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=False,
            extra_meta=f"Tasa BCV: Bs. {float(res.tasa_bcv_vigente):,.4f}/USD",
        )
        pdf.add_kpis(
            [
                ("Combos con Receta", f"{res.combos_con_receta}/{res.total_combos}", f"{res.combos_sin_receta} pendientes de receta", "primary"),
                ("Food Cost Promedio", f"{float(res.food_cost_promedio_pct):.1f}%", "Costo BOM / PVP sin IVA", "warning" if res.food_cost_promedio_pct > 38 else "success"),
                ("Margen Bruto Prom.", f"{float(res.margen_promedio_pct):.1f}%", "Contribución promedio combos", "success"),
                ("Bloqueados por Stock", str(res.combos_bloqueados_stock), "Sin stock armable en sede", "danger" if res.combos_bloqueados_stock > 0 else "secondary"),
            ]
        )
        pdf.add_section_title(f"Matriz de Rentabilidad y Stock Armable ({len(res.combos)} combos)")
        pdf.add_table(
            ["Combo / Modo", "Receta (Componentes)", "PVP ($)", "Costo BOM", "Margen", "FC %", "Armable"],
            [
                [
                    f"{c.nombre}\n({'Cupo+Comp' if c.modo_combo_inventario == 'cupo_y_componentes' else 'Kit Virtual'})",
                    ", ".join(f"{int(cp.cantidad_insumo) if cp.cantidad_insumo == int(cp.cantidad_insumo) else float(cp.cantidad_insumo)}× {cp.producto_insumo_nombre}" for cp in c.componentes) or "Sin receta configurada",
                    _fmt_usd(c.precio_usd),
                    _fmt_usd(c.costo_bom_usd) if c.tiene_receta else "—",
                    f"{_fmt_usd(c.margen_bruto_usd)}\n({float(c.margen_bruto_pct):.1f}%)" if c.tiene_receta else "—",
                    f"{float(c.food_cost_pct):.1f}%" if c.tiene_receta else "—",
                    str(c.stock_armable),
                ]
                for c in res.combos
            ],
            width_ratios=[1.8, 2.6, 0.85, 0.9, 1.0, 0.65, 0.65],
            aligns=["left", "left", "right", "right", "right", "right", "right"],
        )
        return pdf.to_bytes(), "application/pdf", f"Combos_Recetas_BOM_{_hoy_ve().strftime('%Y%m%d')}.pdf"

    def exportar_excel(self, *, cine_id: int | None = None) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(cine_id=cine_id)
        wb = Workbook()
        hfill = PatternFill(start_color="4A1520", end_color="4A1520", fill_type="solid")
        hfont = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin = Side(style="thin", color="D0D5DD")
        bdr = Border(left=thin, right=thin, top=thin, bottom=thin)

        ws = wb.active
        assert ws is not None
        ws.title = "Combos y Costeo BOM"
        headers = [
            "Combo",
            "Modo Inventario",
            "PVP Con IVA ($)",
            "PVP Sin IVA ($)",
            "Costo BOM ($)",
            "Margen Bruto ($)",
            "Margen %",
            "Food Cost %",
            "Ahorro Cliente ($)",
            "Stock Armable",
            "Cuello de Botella",
            "Componentes Receta",
        ]
        ws.append(headers)
        for i in range(1, len(headers) + 1):
            c = ws.cell(row=1, column=i)
            c.fill, c.font, c.alignment, c.border = hfill, hfont, Alignment(horizontal="center"), bdr
        for cb in res.combos:
            ws.append(
                [
                    cb.nombre,
                    "Cupo + Componentes" if cb.modo_combo_inventario == "cupo_y_componentes" else "Kit Virtual",
                    float(cb.precio_usd),
                    float(cb.pvp_sin_iva_usd),
                    float(cb.costo_bom_usd),
                    float(cb.margen_bruto_usd),
                    float(cb.margen_bruto_pct),
                    float(cb.food_cost_pct),
                    float(cb.ahorro_cliente_usd),
                    cb.stock_armable,
                    cb.componente_cuello_botella or "—",
                    " + ".join(f"{float(cp.cantidad_insumo):g}x {cp.producto_insumo_nombre}" for cp in cb.componentes),
                ]
            )
            for i in range(1, len(headers) + 1):
                ws.cell(row=ws.max_row, column=i).border = bdr
        ws.freeze_panes = "A2"
        buf = BytesIO()
        wb.save(buf)
        return (
            buf.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"Combos_Recetas_BOM_{_hoy_ve().strftime('%Y%m%d')}.xlsx",
        )
