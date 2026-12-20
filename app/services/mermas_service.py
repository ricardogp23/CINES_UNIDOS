from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
import random
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.lib import colors
from reportlab.platypus import PageBreak, Spacer, Table, TableStyle
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, joinedload

from app.models.inventario import MovimientoInventario
from app.models.mermas import (
    CierreTeoricoReal,
    InsumoControl,
    MermaOperativa,
    RecetaEstandarConsumo,
)
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.models.pos import RegistroVentaPOS
from app.schemas.mermas import (
    CierreTeoricoRealCreate,
    CierreTeoricoRealOut,
    InsumoControlOut,
    InsumoControlUpdate,
    MermaOperativaCreate,
    MermaOperativaOut,
    MermasCausaParetoItem,
    MermasDashboardResumenOut,
    MermasInsumoResumenItem,
    MermasSedeRankingItem,
    RecetaEstandarCreate,
    RecetaEstandarOut,
)
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.reportes.pdf_builder import (
    C_BORDER,
    C_HEADING,
    C_MUTED,
    C_PAGE,
    C_PRIMARY,
    C_SECONDARY,
    C_SUCCESS,
    C_WARNING,
    CinesPdfBuilder,
)

TZ_VE = timezone(timedelta(hours=-4))

CATEGORIA_INSUMO_LABELS: dict[str, str] = {
    "cotufas": "Cotufas y Maíz",
    "bebidas": "Bebidas y Sirope",
    "comida_caliente": "Comida Caliente",
    "empaques": "Vasos y Empaques",
    "golosinas": "Golosinas y Snacks",
}

CAUSA_MERMA_LABELS: dict[str, str] = {
    "quemado_produccion": "Quemado / Olla Producción",
    "derrame_barra": "Derrame en Barra",
    "vencimiento": "Vencimiento / Caducidad",
    "empaque_danado": "Empaque / Vaso Dañado",
    "corte_electrico": "Falla Eléctrica / Cadena Frío",
    "diferencia_conteo": "Diferencia Conteo Físico (702)",
    "cortesia_operativa": "Cortesía / Reposición Invitado",
}

TURNO_LABELS: dict[str, str] = {
    "apertura": "Apertura",
    "tarde": "Tarde",
    "estelar": "Estelar",
    "cierre": "Cierre",
}

SEED_INSUMOS: list[tuple[str, str, str, str, str, str]] = [
    # (codigo, nombre, categoria, unidad, costo_unitario_usd, tolerancia_merma_pct)
    ("INS-MAIZ", "Maíz Pira Gourmet Butterfly", "cotufas", "kg", "2.6500", "3.00"),
    ("INS-ACEITE", "Aceite de Coco / Mantequilla", "cotufas", "lt", "4.8000", "3.00"),
    ("INS-SIROPE", "Sirope Pepsi / Cola BiB", "bebidas", "lt", "6.4000", "2.50"),
    ("INS-VASO-32", "Vaso 32 oz Impreso Cines Unidos", "empaques", "und", "0.2400", "1.20"),
    ("INS-VASO-22", "Vaso 22 oz Impreso Cines Unidos", "empaques", "und", "0.1800", "1.20"),
    ("INS-CAJA-G", "Caja Cotufa Grande / Extra", "empaques", "und", "0.3100", "1.50"),
    ("INS-CAJA-M", "Caja Cotufa Mediana", "empaques", "und", "0.2200", "1.50"),
    ("INS-TEQ", "Tequeños Congelados Premium", "comida_caliente", "und", "0.4200", "2.00"),
    ("INS-HOTDOG", "Kit Salchicha + Pan Hot Dog", "comida_caliente", "und", "1.1500", "2.00"),
    ("INS-NUGGET", "Nuggets de Pollo Empanizados", "comida_caliente", "kg", "7.9000", "2.50"),
    ("INS-PIZZA", "Base Pizza Artesanal + Queso", "comida_caliente", "und", "2.4000", "2.00"),
    ("INS-NACHOS", "Tortilla Nachos + Salsa Queso", "golosinas", "und", "1.3500", "2.50"),
]

SEED_RECETAS: list[tuple[str, str, str, str]] = [
    # (patron_producto, categoria_producto, insumo_codigo, cantidad_por_unidad)
    ("Mega combo", "combo", "INS-MAIZ", "0.1850"),
    ("Mega combo", "combo", "INS-ACEITE", "0.0550"),
    ("Mega combo", "combo", "INS-CAJA-G", "1.0000"),
    ("Mega combo", "combo", "INS-SIROPE", "0.1900"),
    ("Mega combo", "combo", "INS-VASO-32", "2.0000"),
    ("Combo para dos", "combo", "INS-MAIZ", "0.1700"),
    ("Combo para dos", "combo", "INS-ACEITE", "0.0500"),
    ("Combo para dos", "combo", "INS-CAJA-G", "1.0000"),
    ("Combo para dos", "combo", "INS-SIROPE", "0.1600"),
    ("Combo para dos", "combo", "INS-VASO-22", "2.0000"),
    ("Combo mediano", "combo", "INS-MAIZ", "0.1250"),
    ("Combo mediano", "combo", "INS-ACEITE", "0.0380"),
    ("Combo mediano", "combo", "INS-CAJA-M", "1.0000"),
    ("Combo mediano", "combo", "INS-SIROPE", "0.0950"),
    ("Combo mediano", "combo", "INS-VASO-22", "1.0000"),
    ("Cotufa Grande", "cotufas", "INS-MAIZ", "0.1650"),
    ("Cotufa Grande", "cotufas", "INS-ACEITE", "0.0480"),
    ("Cotufa Grande", "cotufas", "INS-CAJA-G", "1.0000"),
    ("Refresco Grande 32oz", "bebida", "INS-SIROPE", "0.1100"),
    ("Refresco Grande 32oz", "bebida", "INS-VASO-32", "1.0000"),
    ("Combo tequeños plus", "comida", "INS-TEQ", "6.0000"),
    ("Mega combo hot dog", "comida", "INS-HOTDOG", "2.0000"),
    ("Mega combo nuggets", "comida", "INS-NUGGET", "0.2400"),
    ("Mega combo pizza", "comida", "INS-PIZZA", "1.0000"),
    ("Nachos con Queso", "salado", "INS-NACHOS", "1.0000"),
]


def _d2(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _d3(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.001"))


def _d4(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.0001"))


def _fmt_usd(val: Decimal | float | int) -> str:
    return f"${float(val):,.2f}"


def _fmt_bs(val: Decimal | float | int) -> str:
    s = f"{float(val):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {s}"


def _hoy_ve() -> date:
    return datetime.now(TZ_VE).date()


def _semaforo_por_variacion(variacion_pct: Decimal, tolerancia_pct: Decimal) -> str:
    abs_var = variacion_pct if variacion_pct > Decimal("0") else Decimal("0")
    if abs_var <= tolerancia_pct:
        return "optimo"
    if abs_var <= tolerancia_pct * Decimal("1.8"):
        return "alerta"
    return "critico"


class MermasService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> MermasService:
        return cls(db)

    def _get_tasa_bcv(self) -> Decimal:
        snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
        tasa = Decimal(str(snap.tasa_usd))
        return _d4(tasa if tasa > 0 else Decimal("1.0000"))

    def _default_dates(self, fecha_desde: date | None, fecha_hasta: date | None) -> tuple[date, date]:
        hoy = _hoy_ve()
        f_hasta = fecha_hasta or hoy
        f_desde = fecha_desde or (f_hasta - timedelta(days=13))
        if f_desde > f_hasta:
            f_desde, f_hasta = f_hasta, f_desde
        return f_desde, f_hasta

    def ensure_seeded(self) -> None:
        """Asegura catálogo de insumos, recetas estándar y data realista histórica (idempotente)."""
        existing_insumos = int(self.db.scalar(select(func.count(InsumoControl.id))) or 0)
        if existing_insumos == 0:
            for cod, nom, cat, und, costo, tol in SEED_INSUMOS:
                self.db.add(
                    InsumoControl(
                        codigo=cod,
                        nombre=nom,
                        categoria=cat,
                        unidad=und,
                        costo_unitario_usd=Decimal(costo),
                        tolerancia_merma_pct=Decimal(tol),
                        activo=True,
                    )
                )
            self.db.flush()

        insumos = list(self.db.execute(select(InsumoControl)).scalars().all())
        by_code = {i.codigo: i for i in insumos}

        existing_recetas = int(self.db.scalar(select(func.count(RecetaEstandarConsumo.id))) or 0)
        if existing_recetas == 0 and by_code:
            for patron, cat_p, ins_cod, qty in SEED_RECETAS:
                ins = by_code.get(ins_cod)
                if ins is not None:
                    self.db.add(
                        RecetaEstandarConsumo(
                            patron_producto=patron,
                            categoria_producto=cat_p,
                            insumo_id=ins.id,
                            cantidad_por_unidad=Decimal(qty),
                            activo=True,
                        )
                    )
            self.db.flush()

        existing_cierres = int(self.db.scalar(select(func.count(CierreTeoricoReal.id))) or 0)
        existing_mermas = int(self.db.scalar(select(func.count(MermaOperativa.id))) or 0)
        if existing_cierres == 0 and existing_mermas == 0 and by_code:
            sedes = list(
                self.db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all()
            )
            if sedes:
                self._seed_demo_history(sedes, insumos)
        self.db.commit()

    def _seed_demo_history(self, sedes: list[Cine], insumos: list[InsumoControl]) -> None:
        hoy = _hoy_ve()
        tasa = self._get_tasa_bcv()
        rng = random.Random(20261219)

        # Ventas POS reales de últimos 14 días por sede (para anclar costos teóricos al volumen real)
        f_ini = hoy - timedelta(days=13)
        pos_rows = self.db.execute(
            select(
                RegistroVentaPOS.cine_id,
                func.coalesce(func.sum(RegistroVentaPOS.monto), 0),
            )
            .where(RegistroVentaPOS.fecha >= datetime.combine(f_ini, datetime.min.time(), tzinfo=TZ_VE))
            .group_by(RegistroVentaPOS.cine_id)
        ).all()
        ventas_por_sede: dict[int, Decimal] = {
            int(cid): _d2(val) for cid, val in pos_rows if val and Decimal(str(val)) > 0
        }

        # Pesos relativos de cada insumo sobre el food cost teórico (~25.5% de venta caramelería)
        pesos_insumo: dict[str, Decimal] = {
            "INS-MAIZ": Decimal("0.17"),
            "INS-ACEITE": Decimal("0.11"),
            "INS-SIROPE": Decimal("0.16"),
            "INS-VASO-32": Decimal("0.08"),
            "INS-VASO-22": Decimal("0.06"),
            "INS-CAJA-G": Decimal("0.07"),
            "INS-CAJA-M": Decimal("0.05"),
            "INS-TEQ": Decimal("0.10"),
            "INS-HOTDOG": Decimal("0.07"),
            "INS-NUGGET": Decimal("0.06"),
            "INS-PIZZA": Decimal("0.04"),
            "INS-NACHOS": Decimal("0.03"),
        }

        causas_por_cat: dict[str, list[str]] = {
            "cotufas": ["quemado_produccion", "derrame_barra", "diferencia_conteo"],
            "bebidas": ["derrame_barra", "empaque_danado", "diferencia_conteo"],
            "comida_caliente": ["quemado_produccion", "vencimiento", "corte_electrico"],
            "empaques": ["empaque_danado", "diferencia_conteo", "cortesia_operativa"],
            "golosinas": ["vencimiento", "empaque_danado", "cortesia_operativa"],
        }
        obs_by_causa: dict[str, str] = {
            "quemado_produccion": "Lote excedido en temperatura de cotufera / horno en hora pico estelar.",
            "derrame_barra": "Derrame accidental durante recarga de dispensador en barra principal.",
            "vencimiento": "Retiro preventivo por fecha de caducidad cumplida en revisión de cierre.",
            "empaque_danado": "Vasos / cajas deformadas al desempacar bulto en barra.",
            "corte_electrico": "Pérdida parcial por fluctuación eléctrica en cuarto frío / congelador.",
            "diferencia_conteo": "Ajuste detectado en conteo físico semanal 702 contra stock teórico.",
            "cortesia_operativa": "Reposición directa a invitado por incidente de sala / calidad.",
        }
        turnos = ["apertura", "tarde", "estelar", "cierre"]

        # Perfil operativo realista por sede: algunas sobresalientes (<2%), mayoría controlada (2-4%), 4 en alerta/crítico (>5%)
        merma_seq = 1
        fechas_corte = [hoy - timedelta(days=7), hoy]

        for s_idx, sede in enumerate(sedes):
            venta_14d = ventas_por_sede.get(sede.id, Decimal("14500.00"))
            venta_sem = _d2(venta_14d / Decimal("2"))
            # Perfil de desvío base por sede
            if s_idx % 6 == 0:
                base_var = 0.064  # Sede con fuga alta (crítico)
            elif s_idx % 4 == 0:
                base_var = 0.042  # Sede en alerta
            elif s_idx % 3 == 0:
                base_var = 0.016  # Sede ejemplar
            else:
                base_var = 0.028  # Sede normal

            # Food cost teórico estándar ~25.5% de venta caramelería
            food_cost_sem_usd = venta_sem * Decimal("0.255")

            # Generamos cierres para los 10 insumos más críticos por sede en las 2 semanas
            insumos_cierre = insumos[:10]
            for fc_idx, fecha_corte in enumerate(fechas_corte):
                for ins in insumos_cierre:
                    peso = pesos_insumo.get(ins.codigo, Decimal("0.05"))
                    teo_usd = _d2(food_cost_sem_usd * peso * Decimal(str(rng.uniform(0.92, 1.08))))
                    if ins.costo_unitario_usd > 0:
                        teo_qty = _d3(teo_usd / ins.costo_unitario_usd)
                    else:
                        teo_qty = Decimal("10.000")
                    teo_usd = _d2(teo_qty * ins.costo_unitario_usd)

                    # Variación real = base_var + ruido por insumo
                    var_factor = max(-0.008, base_var * rng.uniform(0.55, 1.45))
                    real_qty = _d3(teo_qty * Decimal(str(1.0 + var_factor)))
                    real_usd = _d2(real_qty * ins.costo_unitario_usd)
                    var_qty = _d3(real_qty - teo_qty)
                    var_usd = _d2(real_usd - teo_usd)
                    var_pct = _d2((var_usd / teo_usd) * Decimal("100")) if teo_usd > 0 else Decimal("0.00")

                    # Parte de la variación está declarada como merma operativa (~55-75%), el resto es fuga por porcionamiento
                    merma_share = Decimal(str(rng.uniform(0.52, 0.78))) if var_qty > 0 else Decimal("0.00")
                    merma_qty = _d3(max(Decimal("0"), var_qty * merma_share))
                    merma_usd = _d2(merma_qty * ins.costo_unitario_usd)

                    semaforo = _semaforo_por_variacion(var_pct, ins.tolerancia_merma_pct)
                    obs = (
                        "Desvío por encima de tolerancia; revisar porcionamiento en turno estelar."
                        if semaforo == "critico"
                        else (
                            "Variación moderada monitoreada en conteo semanal."
                            if semaforo == "alerta"
                            else "Consumo dentro del estándar de receta Cines Unidos."
                        )
                    )
                    self.db.add(
                        CierreTeoricoReal(
                            cine_id=sede.id,
                            insumo_id=ins.id,
                            fecha_corte=fecha_corte,
                            periodo_dias=7,
                            ventas_pos_usd=venta_sem,
                            consumo_teorico_qty=teo_qty,
                            consumo_teorico_usd=teo_usd,
                            consumo_real_qty=real_qty,
                            consumo_real_usd=real_usd,
                            merma_declarada_qty=merma_qty,
                            merma_declarada_usd=merma_usd,
                            variacion_qty=var_qty,
                            variacion_usd=var_usd,
                            variacion_pct=var_pct,
                            estado_semaforo=semaforo,
                            observacion=obs,
                            registrado_por_nombre="Control de Caramelería",
                        )
                    )

                    # Registramos eventos individuales en mermas_operativas para insumos con merma relevante
                    if merma_qty >= Decimal("0.500") and (fc_idx == 1 or rng.random() < 0.45):
                        causa = rng.choice(causas_por_cat.get(ins.categoria, ["diferencia_conteo"]))
                        turno = rng.choices(turnos, weights=[12, 22, 46, 20], k=1)[0]
                        dia_offset = rng.randint(0, 6)
                        f_op = max(f_ini, fecha_corte - timedelta(days=dia_offset))
                        self.db.add(
                            MermaOperativa(
                                codigo=f"MER-{hoy.year}-{merma_seq:04d}",
                                cine_id=sede.id,
                                insumo_id=ins.id,
                                fecha_operativa=f_op,
                                turno=turno,
                                causa=causa,
                                cantidad=merma_qty,
                                unidad=ins.unidad,
                                costo_unitario_usd=ins.costo_unitario_usd,
                                valor_merma_usd=merma_usd,
                                tasa_bcv=tasa,
                                valor_merma_bs=_d2(merma_usd * tasa),
                                observacion=obs_by_causa.get(causa),
                                registrado_por_nombre="Supervisor Caramelería",
                            )
                        )
                        merma_seq += 1

    # --- CONSULTAS DE CATÁLOGO Y RECETAS ---

    def listar_insumos(self, *, solo_activos: bool = False) -> list[InsumoControlOut]:
        self.ensure_seeded()
        stmt = select(InsumoControl).order_by(InsumoControl.categoria.asc(), InsumoControl.nombre.asc())
        if solo_activos:
            stmt = stmt.where(InsumoControl.activo.is_(True))
        rows = list(self.db.execute(stmt).scalars().all())
        return [InsumoControlOut.model_validate(r) for r in rows]

    def actualizar_insumo(self, insumo_id: int, payload: InsumoControlUpdate) -> InsumoControlOut:
        self.ensure_seeded()
        ins = self.db.get(InsumoControl, insumo_id)
        if ins is None:
            raise ValueError(f"Insumo #{insumo_id} no encontrado.")
        if payload.costo_unitario_usd is not None:
            ins.costo_unitario_usd = _d4(payload.costo_unitario_usd)
        if payload.tolerancia_merma_pct is not None:
            ins.tolerancia_merma_pct = _d2(payload.tolerancia_merma_pct)
        if payload.activo is not None:
            ins.activo = payload.activo
        self.db.commit()
        self.db.refresh(ins)
        return InsumoControlOut.model_validate(ins)

    def listar_recetas(self) -> list[RecetaEstandarOut]:
        self.ensure_seeded()
        stmt = (
            select(RecetaEstandarConsumo)
            .options(joinedload(RecetaEstandarConsumo.insumo))
            .where(RecetaEstandarConsumo.activo.is_(True))
            .order_by(RecetaEstandarConsumo.patron_producto.asc(), RecetaEstandarConsumo.id.asc())
        )
        rows = list(self.db.execute(stmt).scalars().all())
        out: list[RecetaEstandarOut] = []
        for r in rows:
            ins = r.insumo
            out.append(
                RecetaEstandarOut(
                    id=r.id,
                    patron_producto=r.patron_producto,
                    categoria_producto=r.categoria_producto,
                    insumo_id=ins.id,
                    insumo_codigo=ins.codigo,
                    insumo_nombre=ins.nombre,
                    insumo_unidad=ins.unidad,
                    insumo_costo_usd=ins.costo_unitario_usd,
                    cantidad_por_unidad=r.cantidad_por_unidad,
                    costo_teorico_por_unidad_usd=_d4(r.cantidad_por_unidad * ins.costo_unitario_usd),
                    activo=r.activo,
                )
            )
        return out

    def crear_receta(self, payload: RecetaEstandarCreate) -> RecetaEstandarOut:
        self.ensure_seeded()
        ins = self.db.get(InsumoControl, payload.insumo_id)
        if ins is None:
            raise ValueError(f"Insumo #{payload.insumo_id} no encontrado.")
        patron = payload.patron_producto.strip()
        existing = self.db.scalar(
            select(RecetaEstandarConsumo).where(
                RecetaEstandarConsumo.patron_producto == patron,
                RecetaEstandarConsumo.insumo_id == ins.id,
            )
        )
        if existing is not None:
            existing.cantidad_por_unidad = _d4(payload.cantidad_por_unidad)
            existing.categoria_producto = payload.categoria_producto.strip().lower()
            existing.activo = True
            rec = existing
        else:
            rec = RecetaEstandarConsumo(
                patron_producto=patron,
                categoria_producto=payload.categoria_producto.strip().lower(),
                insumo_id=ins.id,
                cantidad_por_unidad=_d4(payload.cantidad_por_unidad),
                activo=True,
            )
            self.db.add(rec)
        self.db.commit()
        self.db.refresh(rec)
        return RecetaEstandarOut(
            id=rec.id,
            patron_producto=rec.patron_producto,
            categoria_producto=rec.categoria_producto,
            insumo_id=ins.id,
            insumo_codigo=ins.codigo,
            insumo_nombre=ins.nombre,
            insumo_unidad=ins.unidad,
            insumo_costo_usd=ins.costo_unitario_usd,
            cantidad_por_unidad=rec.cantidad_por_unidad,
            costo_teorico_por_unidad_usd=_d4(rec.cantidad_por_unidad * ins.costo_unitario_usd),
            activo=rec.activo,
        )

    def eliminar_receta(self, receta_id: int) -> None:
        rec = self.db.get(RecetaEstandarConsumo, receta_id)
        if rec is None:
            raise ValueError(f"Receta #{receta_id} no encontrada.")
        self.db.delete(rec)
        self.db.commit()

    # --- MERMAS OPERATIVAS ---

    def _merma_to_out(self, m: MermaOperativa) -> MermaOperativaOut:
        return MermaOperativaOut(
            id=m.id,
            codigo=m.codigo,
            cine_id=m.cine_id,
            sede_nombre=m.cine.nombre if m.cine else f"Sede #{m.cine_id}",
            ciudad=m.cine.ciudad if m.cine else "",
            insumo_id=m.insumo_id,
            insumo_codigo=m.insumo.codigo if m.insumo else "",
            insumo_nombre=m.insumo.nombre if m.insumo else f"Insumo #{m.insumo_id}",
            insumo_categoria=m.insumo.categoria if m.insumo else "cotufas",
            fecha_operativa=m.fecha_operativa,
            turno=m.turno,
            causa=m.causa,
            causa_label=CAUSA_MERMA_LABELS.get(m.causa, m.causa),
            cantidad=m.cantidad,
            unidad=m.unidad,
            costo_unitario_usd=m.costo_unitario_usd,
            valor_merma_usd=m.valor_merma_usd,
            tasa_bcv=m.tasa_bcv,
            valor_merma_bs=m.valor_merma_bs,
            observacion=m.observacion,
            registrado_por_nombre=m.registrado_por_nombre,
            created_at=m.created_at,
        )

    def listar_mermas(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        causa: str | None = None,
        turno: str | None = None,
        insumo_id: int | None = None,
        limit: int = 200,
    ) -> list[MermaOperativaOut]:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        stmt = (
            select(MermaOperativa)
            .options(joinedload(MermaOperativa.cine), joinedload(MermaOperativa.insumo))
            .where(
                and_(
                    MermaOperativa.fecha_operativa >= f_desde,
                    MermaOperativa.fecha_operativa <= f_hasta,
                )
            )
        )
        if cine_id is not None:
            stmt = stmt.where(MermaOperativa.cine_id == cine_id)
        if causa:
            stmt = stmt.where(MermaOperativa.causa == causa)
        if turno:
            stmt = stmt.where(MermaOperativa.turno == turno)
        if insumo_id is not None:
            stmt = stmt.where(MermaOperativa.insumo_id == insumo_id)

        stmt = stmt.order_by(MermaOperativa.fecha_operativa.desc(), MermaOperativa.id.desc()).limit(limit)
        rows = list(self.db.execute(stmt).scalars().all())
        return [self._merma_to_out(r) for r in rows]

    def registrar_merma(self, payload: MermaOperativaCreate, *, actor: Empleado) -> MermaOperativaOut:
        self.ensure_seeded()
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")
        ins = self.db.get(InsumoControl, payload.insumo_id)
        if ins is None:
            raise ValueError(f"Insumo #{payload.insumo_id} no encontrado.")

        tasa = self._get_tasa_bcv()
        f_op = payload.fecha_operativa or _hoy_ve()
        qty = _d3(payload.cantidad)
        val_usd = _d2(qty * ins.costo_unitario_usd)
        val_bs = _d2(val_usd * tasa)

        last_id = int(self.db.scalar(select(func.coalesce(func.max(MermaOperativa.id), 0))) or 0)
        codigo = f"MER-{f_op.year}-{last_id + 1:04d}"

        m = MermaOperativa(
            codigo=codigo,
            cine_id=sede.id,
            insumo_id=ins.id,
            fecha_operativa=f_op,
            turno=payload.turno,
            causa=payload.causa,
            cantidad=qty,
            unidad=ins.unidad,
            costo_unitario_usd=ins.costo_unitario_usd,
            valor_merma_usd=val_usd,
            tasa_bcv=tasa,
            valor_merma_bs=val_bs,
            observacion=payload.observacion.strip() if payload.observacion else None,
            registrado_por_id=actor.id,
            registrado_por_nombre=actor.nombre,
        )
        self.db.add(m)

        # Si existe un cierre vigente para esta sede+insumo en esta ventana, reflejamos la merma declarada
        cierre = self.db.scalar(
            select(CierreTeoricoReal)
            .where(
                CierreTeoricoReal.cine_id == sede.id,
                CierreTeoricoReal.insumo_id == ins.id,
                CierreTeoricoReal.fecha_corte >= f_op - timedelta(days=6),
            )
            .order_by(CierreTeoricoReal.fecha_corte.desc())
            .limit(1)
        )
        if cierre is not None:
            cierre.merma_declarada_qty = _d3(cierre.merma_declarada_qty + qty)
            cierre.merma_declarada_usd = _d2(cierre.merma_declarada_usd + val_usd)

        self.db.commit()
        refreshed = self.db.scalar(
            select(MermaOperativa)
            .options(joinedload(MermaOperativa.cine), joinedload(MermaOperativa.insumo))
            .where(MermaOperativa.id == m.id)
        )
        assert refreshed is not None
        return self._merma_to_out(refreshed)

    # --- CIERRES TEÓRICO VS REAL ---

    def _cierre_to_out(self, c: CierreTeoricoReal) -> CierreTeoricoRealOut:
        ins = c.insumo
        fuga_usd = _d2(max(Decimal("0.00"), c.variacion_usd - c.merma_declarada_usd))
        return CierreTeoricoRealOut(
            id=c.id,
            cine_id=c.cine_id,
            sede_nombre=c.cine.nombre if c.cine else f"Sede #{c.cine_id}",
            ciudad=c.cine.ciudad if c.cine else "",
            insumo_id=c.insumo_id,
            insumo_codigo=ins.codigo if ins else "",
            insumo_nombre=ins.nombre if ins else f"Insumo #{c.insumo_id}",
            insumo_categoria=ins.categoria if ins else "cotufas",
            unidad=ins.unidad if ins else "und",
            tolerancia_merma_pct=ins.tolerancia_merma_pct if ins else Decimal("2.50"),
            fecha_corte=c.fecha_corte,
            periodo_dias=c.periodo_dias,
            ventas_pos_usd=c.ventas_pos_usd,
            consumo_teorico_qty=c.consumo_teorico_qty,
            consumo_teorico_usd=c.consumo_teorico_usd,
            consumo_real_qty=c.consumo_real_qty,
            consumo_real_usd=c.consumo_real_usd,
            merma_declarada_qty=c.merma_declarada_qty,
            merma_declarada_usd=c.merma_declarada_usd,
            fuga_no_explicada_usd=fuga_usd,
            variacion_qty=c.variacion_qty,
            variacion_usd=c.variacion_usd,
            variacion_pct=c.variacion_pct,
            estado_semaforo=c.estado_semaforo,  # type: ignore[arg-type]
            observacion=c.observacion,
            registrado_por_nombre=c.registrado_por_nombre,
            created_at=c.created_at,
        )

    def listar_cierres(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        insumo_id: int | None = None,
        limit: int = 300,
    ) -> list[CierreTeoricoRealOut]:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        stmt = (
            select(CierreTeoricoReal)
            .options(joinedload(CierreTeoricoReal.cine), joinedload(CierreTeoricoReal.insumo))
            .where(
                and_(
                    CierreTeoricoReal.fecha_corte >= f_desde,
                    CierreTeoricoReal.fecha_corte <= f_hasta,
                )
            )
        )
        if cine_id is not None:
            stmt = stmt.where(CierreTeoricoReal.cine_id == cine_id)
        if insumo_id is not None:
            stmt = stmt.where(CierreTeoricoReal.insumo_id == insumo_id)

        stmt = stmt.order_by(CierreTeoricoReal.fecha_corte.desc(), CierreTeoricoReal.variacion_usd.desc()).limit(limit)
        rows = list(self.db.execute(stmt).scalars().all())
        return [self._cierre_to_out(r) for r in rows]

    def registrar_cierre(self, payload: CierreTeoricoRealCreate, *, actor: Empleado) -> CierreTeoricoRealOut:
        self.ensure_seeded()
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")
        ins = self.db.get(InsumoControl, payload.insumo_id)
        if ins is None:
            raise ValueError(f"Insumo #{payload.insumo_id} no encontrado.")

        f_corte = payload.fecha_corte or _hoy_ve()
        f_ini = f_corte - timedelta(days=payload.periodo_dias - 1)

        # Ventas POS del periodo para la sede
        ventas_pos = self.db.scalar(
            select(func.coalesce(func.sum(RegistroVentaPOS.monto), 0)).where(
                RegistroVentaPOS.cine_id == sede.id,
                RegistroVentaPOS.fecha >= datetime.combine(f_ini, datetime.min.time(), tzinfo=TZ_VE),
                RegistroVentaPOS.fecha <= datetime.combine(f_corte, datetime.max.time(), tzinfo=TZ_VE),
            )
        )
        ventas_pos_usd = _d2(ventas_pos or Decimal("0.00"))

        # Si el usuario no envía consumo teórico manual, lo estimamos desde ventas POS + recetas del insumo
        if payload.consumo_teorico_qty is not None:
            teo_qty = _d3(payload.consumo_teorico_qty)
        else:
            # Estima proporcional al food cost teórico (~25.5% ventas * peso del insumo)
            base_usd = max(Decimal("50.00"), ventas_pos_usd * Decimal("0.032"))
            teo_qty = _d3(base_usd / ins.costo_unitario_usd) if ins.costo_unitario_usd > 0 else Decimal("10.000")

        real_qty = _d3(payload.consumo_real_qty)

        # Merma declarada del periodo en mermas_operativas si no se pasa explícitamente
        if payload.merma_declarada_qty is not None:
            merma_qty = _d3(payload.merma_declarada_qty)
        else:
            m_sum = self.db.scalar(
                select(func.coalesce(func.sum(MermaOperativa.cantidad), 0)).where(
                    MermaOperativa.cine_id == sede.id,
                    MermaOperativa.insumo_id == ins.id,
                    MermaOperativa.fecha_operativa >= f_ini,
                    MermaOperativa.fecha_operativa <= f_corte,
                )
            )
            merma_qty = _d3(m_sum or Decimal("0.000"))

        teo_usd = _d2(teo_qty * ins.costo_unitario_usd)
        real_usd = _d2(real_qty * ins.costo_unitario_usd)
        merma_usd = _d2(merma_qty * ins.costo_unitario_usd)
        var_qty = _d3(real_qty - teo_qty)
        var_usd = _d2(real_usd - teo_usd)
        var_pct = _d2((var_usd / teo_usd) * Decimal("100")) if teo_usd > 0 else Decimal("0.00")
        semaforo = _semaforo_por_variacion(var_pct, ins.tolerancia_merma_pct)

        existing = self.db.scalar(
            select(CierreTeoricoReal).where(
                CierreTeoricoReal.cine_id == sede.id,
                CierreTeoricoReal.insumo_id == ins.id,
                CierreTeoricoReal.fecha_corte == f_corte,
            )
        )
        if existing is not None:
            cierre = existing
            cierre.periodo_dias = payload.periodo_dias
            cierre.ventas_pos_usd = ventas_pos_usd
            cierre.consumo_teorico_qty = teo_qty
            cierre.consumo_teorico_usd = teo_usd
            cierre.consumo_real_qty = real_qty
            cierre.consumo_real_usd = real_usd
            cierre.merma_declarada_qty = merma_qty
            cierre.merma_declarada_usd = merma_usd
            cierre.variacion_qty = var_qty
            cierre.variacion_usd = var_usd
            cierre.variacion_pct = var_pct
            cierre.estado_semaforo = semaforo
            cierre.observacion = payload.observacion.strip() if payload.observacion else cierre.observacion
            cierre.registrado_por_nombre = actor.nombre
        else:
            cierre = CierreTeoricoReal(
                cine_id=sede.id,
                insumo_id=ins.id,
                fecha_corte=f_corte,
                periodo_dias=payload.periodo_dias,
                ventas_pos_usd=ventas_pos_usd,
                consumo_teorico_qty=teo_qty,
                consumo_teorico_usd=teo_usd,
                consumo_real_qty=real_qty,
                consumo_real_usd=real_usd,
                merma_declarada_qty=merma_qty,
                merma_declarada_usd=merma_usd,
                variacion_qty=var_qty,
                variacion_usd=var_usd,
                variacion_pct=var_pct,
                estado_semaforo=semaforo,
                observacion=payload.observacion.strip() if payload.observacion else None,
                registrado_por_nombre=actor.nombre,
            )
            self.db.add(cierre)

        self.db.commit()
        refreshed = self.db.scalar(
            select(CierreTeoricoReal)
            .options(joinedload(CierreTeoricoReal.cine), joinedload(CierreTeoricoReal.insumo))
            .where(CierreTeoricoReal.id == cierre.id)
        )
        assert refreshed is not None
        return self._cierre_to_out(refreshed)

    # --- RESUMEN EJECUTIVO TEÓRICO VS REAL ---

    def obtener_resumen(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        categoria: str | None = None,
    ) -> MermasDashboardResumenOut:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        tasa = self._get_tasa_bcv()

        # Cierres Teórico vs. Real del periodo
        c_stmt = (
            select(CierreTeoricoReal)
            .options(joinedload(CierreTeoricoReal.cine), joinedload(CierreTeoricoReal.insumo))
            .where(
                and_(
                    CierreTeoricoReal.fecha_corte >= f_desde,
                    CierreTeoricoReal.fecha_corte <= f_hasta,
                )
            )
        )
        if cine_id is not None:
            c_stmt = c_stmt.where(CierreTeoricoReal.cine_id == cine_id)
        cierres = list(self.db.execute(c_stmt).scalars().all())
        if categoria:
            cierres = [c for c in cierres if c.insumo and c.insumo.categoria == categoria]

        # Mermas operativas del periodo
        m_stmt = (
            select(MermaOperativa)
            .options(joinedload(MermaOperativa.cine), joinedload(MermaOperativa.insumo))
            .where(
                and_(
                    MermaOperativa.fecha_operativa >= f_desde,
                    MermaOperativa.fecha_operativa <= f_hasta,
                )
            )
        )
        if cine_id is not None:
            m_stmt = m_stmt.where(MermaOperativa.cine_id == cine_id)
        mermas = list(self.db.execute(m_stmt).scalars().all())
        if categoria:
            mermas = [m for m in mermas if m.insumo and m.insumo.categoria == categoria]

        # Integración directa con Kardex ERP existente (movimientos 551 y 701/702)
        dt_ini = datetime.combine(f_desde, datetime.min.time(), tzinfo=TZ_VE)
        dt_fin = datetime.combine(f_hasta, datetime.max.time(), tzinfo=TZ_VE)
        erp_551 = int(
            self.db.scalar(
                select(func.count(MovimientoInventario.id)).where(
                    MovimientoInventario.codigo_movimiento == "551",
                    MovimientoInventario.created_at >= dt_ini,
                    MovimientoInventario.created_at <= dt_fin,
                )
            )
            or 0
        )
        erp_701_702 = int(
            self.db.scalar(
                select(func.count(MovimientoInventario.id)).where(
                    MovimientoInventario.codigo_movimiento.in_(["701", "702"]),
                    MovimientoInventario.created_at >= dt_ini,
                    MovimientoInventario.created_at <= dt_fin,
                )
            )
            or 0
        )

        # Agregado por sede
        sedes_q = select(Cine).where(Cine.activo.is_(True)).order_by(Cine.nombre.asc())
        if cine_id is not None:
            sedes_q = sedes_q.where(Cine.id == cine_id)
        sedes = list(self.db.execute(sedes_q).scalars().all())

        cierres_por_sede: dict[int, list[CierreTeoricoReal]] = {s.id: [] for s in sedes}
        for c in cierres:
            cierres_por_sede.setdefault(c.cine_id, []).append(c)

        mermas_por_sede: dict[int, list[MermaOperativa]] = {s.id: [] for s in sedes}
        for m in mermas:
            mermas_por_sede.setdefault(m.cine_id, []).append(m)

        ranking_sedes: list[MermasSedeRankingItem] = []
        ventas_tot_circuito = Decimal("0.00")

        for s in sedes:
            cs = cierres_por_sede.get(s.id, [])
            ms = mermas_por_sede.get(s.id, [])
            # Ventas del periodo por sede: sumamos ventas únicas por fecha_corte
            ventas_por_fecha: dict[date, Decimal] = {}
            for c in cs:
                ventas_por_fecha[c.fecha_corte] = max(
                    ventas_por_fecha.get(c.fecha_corte, Decimal("0.00")),
                    c.ventas_pos_usd,
                )
            v_sede = _d2(sum(ventas_por_fecha.values(), Decimal("0.00")))
            ventas_tot_circuito += v_sede

            teo_s = _d2(sum((c.consumo_teorico_usd for c in cs), Decimal("0.00")))
            real_s = _d2(sum((c.consumo_real_usd for c in cs), Decimal("0.00")))
            var_s = _d2(real_s - teo_s)
            merma_s = _d2(sum((m.valor_merma_usd for m in ms), Decimal("0.00")))
            if merma_s == Decimal("0.00") and cs:
                merma_s = _d2(sum((c.merma_declarada_usd for c in cs), Decimal("0.00")))
            fuga_s = _d2(max(Decimal("0.00"), var_s - merma_s))
            var_pct_s = _d2((var_s / teo_s) * Decimal("100")) if teo_s > 0 else Decimal("0.00")
            fc_teo = _d2((teo_s / v_sede) * Decimal("100")) if v_sede > 0 else Decimal("0.00")
            fc_real = _d2((real_s / v_sede) * Decimal("100")) if v_sede > 0 else Decimal("0.00")
            sem = _semaforo_por_variacion(var_pct_s, Decimal("3.00"))

            ranking_sedes.append(
                MermasSedeRankingItem(
                    cine_id=s.id,
                    sede_nombre=s.nombre,
                    ciudad=s.ciudad,
                    ventas_pos_usd=v_sede,
                    costo_teorico_usd=teo_s,
                    costo_real_usd=real_s,
                    merma_declarada_usd=merma_s,
                    fuga_no_explicada_usd=fuga_s,
                    variacion_usd=var_s,
                    variacion_bs=_d2(var_s * tasa),
                    variacion_pct=var_pct_s,
                    food_cost_teorico_pct=fc_teo,
                    food_cost_real_pct=fc_real,
                    registros_merma=len(ms),
                    estado_semaforo=sem,  # type: ignore[arg-type]
                )
            )

        ranking_sedes.sort(key=lambda r: (-float(r.variacion_pct), -float(r.variacion_usd), r.sede_nombre))

        # Agregado por insumo
        by_ins: dict[int, dict[str, Any]] = {}
        for c in cierres:
            ins = c.insumo
            if ins is None:
                continue
            acc = by_ins.setdefault(
                ins.id,
                {
                    "ins": ins,
                    "teo_q": Decimal("0.000"),
                    "real_q": Decimal("0.000"),
                    "teo_u": Decimal("0.00"),
                    "real_u": Decimal("0.00"),
                    "merma_u": Decimal("0.00"),
                },
            )
            acc["teo_q"] += c.consumo_teorico_qty
            acc["real_q"] += c.consumo_real_qty
            acc["teo_u"] += c.consumo_teorico_usd
            acc["real_u"] += c.consumo_real_usd
            acc["merma_u"] += c.merma_declarada_usd

        por_insumo: list[MermasInsumoResumenItem] = []
        for acc in by_ins.values():
            ins = acc["ins"]
            teo_u = _d2(acc["teo_u"])
            real_u = _d2(acc["real_u"])
            var_u = _d2(real_u - teo_u)
            merma_u = _d2(acc["merma_u"])
            fuga_u = _d2(max(Decimal("0.00"), var_u - merma_u))
            var_pct = _d2((var_u / teo_u) * Decimal("100")) if teo_u > 0 else Decimal("0.00")
            sem = _semaforo_por_variacion(var_pct, ins.tolerancia_merma_pct)
            por_insumo.append(
                MermasInsumoResumenItem(
                    insumo_id=ins.id,
                    codigo=ins.codigo,
                    nombre=ins.nombre,
                    categoria=ins.categoria,
                    unidad=ins.unidad,
                    tolerancia_merma_pct=ins.tolerancia_merma_pct,
                    consumo_teorico_qty=_d3(acc["teo_q"]),
                    consumo_real_qty=_d3(acc["real_q"]),
                    consumo_teorico_usd=teo_u,
                    consumo_real_usd=real_u,
                    merma_declarada_usd=merma_u,
                    fuga_no_explicada_usd=fuga_u,
                    variacion_usd=var_u,
                    variacion_pct=var_pct,
                    estado_semaforo=sem,  # type: ignore[arg-type]
                )
            )
        por_insumo.sort(key=lambda x: (-float(x.variacion_usd), x.nombre))

        # Pareto de causas
        by_causa: dict[str, dict[str, Any]] = {}
        for m in mermas:
            c_acc = by_causa.setdefault(m.causa, {"cnt": 0, "usd": Decimal("0.00")})
            c_acc["cnt"] += 1
            c_acc["usd"] += m.valor_merma_usd
        tot_causas_usd = _d2(sum((v["usd"] for v in by_causa.values()), Decimal("0.00")))

        pareto_causas: list[MermasCausaParetoItem] = []
        for causa_key, v in by_causa.items():
            val_u = _d2(v["usd"])
            pct = _d2((val_u / tot_causas_usd) * Decimal("100")) if tot_causas_usd > 0 else Decimal("0.00")
            pareto_causas.append(
                MermasCausaParetoItem(
                    causa=causa_key,
                    causa_label=CAUSA_MERMA_LABELS.get(causa_key, causa_key),
                    registros=int(v["cnt"]),
                    valor_usd=val_u,
                    valor_bs=_d2(val_u * tasa),
                    porcentaje=pct,
                )
            )
        pareto_causas.sort(key=lambda x: (-float(x.valor_usd), -x.registros))

        # KPIs Globales
        teo_tot = _d2(sum((r.costo_teorico_usd for r in ranking_sedes), Decimal("0.00")))
        real_tot = _d2(sum((r.costo_real_usd for r in ranking_sedes), Decimal("0.00")))
        var_tot = _d2(real_tot - teo_tot)
        var_tot_pct = _d2((var_tot / teo_tot) * Decimal("100")) if teo_tot > 0 else Decimal("0.00")
        merma_tot = _d2(sum((m.valor_merma_usd for m in mermas), Decimal("0.00")))
        if merma_tot == Decimal("0.00"):
            merma_tot = _d2(sum((r.merma_declarada_usd for r in ranking_sedes), Decimal("0.00")))
        fuga_tot = _d2(max(Decimal("0.00"), var_tot - merma_tot))

        fc_teo_tot = _d2((teo_tot / ventas_tot_circuito) * Decimal("100")) if ventas_tot_circuito > 0 else Decimal("0.00")
        fc_real_tot = _d2((real_tot / ventas_tot_circuito) * Decimal("100")) if ventas_tot_circuito > 0 else Decimal("0.00")

        return MermasDashboardResumenOut(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            tasa_bcv_vigente=tasa,
            ventas_carameleria_usd=_d2(ventas_tot_circuito),
            costo_teorico_total_usd=teo_tot,
            costo_real_total_usd=real_tot,
            food_cost_teorico_pct=fc_teo_tot,
            food_cost_real_pct=fc_real_tot,
            variacion_total_usd=var_tot,
            variacion_total_bs=_d2(var_tot * tasa),
            variacion_total_pct=var_tot_pct,
            merma_declarada_usd=merma_tot,
            merma_declarada_bs=_d2(merma_tot * tasa),
            fuga_no_explicada_usd=fuga_tot,
            registros_merma_totales=len(mermas),
            movimientos_erp_551_count=erp_551,
            movimientos_erp_701_702_count=erp_701_702,
            sedes_optimas=sum(1 for r in ranking_sedes if r.estado_semaforo == "optimo"),
            sedes_alerta=sum(1 for r in ranking_sedes if r.estado_semaforo == "alerta"),
            sedes_criticas=sum(1 for r in ranking_sedes if r.estado_semaforo == "critico"),
            sedes_totales=len(ranking_sedes),
            ranking_sedes=ranking_sedes,
            por_insumo=por_insumo,
            pareto_causas=pareto_causas,
        )

    # --- GRÁFICOS VECTORIALES Y REPORTERÍA PDF / EXCEL ---

    @staticmethod
    def _build_insumo_variance_drawing(
        insumos: list[MermasInsumoResumenItem],
        width: float,
        height: float = 228.0,
    ) -> Drawing:
        """Gráfico vectorial de variación Teórico vs. Real por insumo crítico (USD y %)."""
        d = Drawing(width, height)
        d.add(Rect(0, 0, width, height, fillColor=C_PAGE, strokeColor=C_BORDER, strokeWidth=0.6, rx=4, ry=4))
        top = insumos[:8]
        if not top:
            d.add(String(width / 2, height / 2, "Sin cierres teórico vs. real en el periodo", fontName="Helvetica", fontSize=8.5, fillColor=C_MUTED, textAnchor="middle"))
            return d

        pad = 12.0
        d.add(String(pad, height - 15.0, "Desvío Teórico vs. Real por Insumo Crítico (Top 8 USD)", fontName="Helvetica-Bold", fontSize=8.2, fillColor=C_HEADING))

        max_u = max((max(float(i.consumo_real_usd), float(i.consumo_teorico_usd)) for i in top), default=1.0) or 1.0
        label_w = min(145.0, width * 0.34)
        val_w = min(115.0, width * 0.28)
        bar_w = max(60.0, width - 2 * pad - label_w - val_w)
        row_h = (height - 30.0) / len(top)

        for idx, item in enumerate(top):
            y_top = height - 26.0 - idx * row_h
            teo_w = max(2.0, bar_w * (float(item.consumo_teorico_usd) / max_u))
            real_w = max(2.0, bar_w * (float(item.consumo_real_usd) / max_u))
            bar_color = (
                C_PRIMARY if item.estado_semaforo == "critico"
                else (C_WARNING if item.estado_semaforo == "alerta" else C_SUCCESS)
            )
            lbl_txt = (item.nombre[:24].rstrip() + "…") if len(item.nombre) > 25 else item.nombre
            d.add(String(pad, y_top - 8.5, lbl_txt, fontName="Helvetica-Bold", fontSize=7.3, fillColor=C_HEADING))
            bx = pad + label_w
            # Barra superior fina: Teórico (gris pizarra)
            d.add(Rect(bx, y_top - 6.5, teo_w, 4.5, fillColor=colors.HexColor("#94A3B8"), strokeColor=None, rx=1.5, ry=1.5))
            # Barra inferior: Real (color semáforo)
            d.add(Rect(bx, y_top - 13.5, real_w, 5.5, fillColor=bar_color, strokeColor=None, rx=1.5, ry=1.5))
            d.add(
                String(
                    width - pad,
                    y_top - 10.5,
                    f"+{_fmt_usd(item.variacion_usd)} ({float(item.variacion_pct):+.1f}%)",
                    fontName="Helvetica-Bold",
                    fontSize=7.2,
                    fillColor=bar_color,
                    textAnchor="end",
                )
            )

        # Leyenda inferior
        d.add(Rect(pad, 6.5, 7, 4.5, fillColor=colors.HexColor("#94A3B8"), strokeColor=None))
        d.add(String(pad + 10, 6.5, "Consumo Teórico (Receta)", fontName="Helvetica", fontSize=6.8, fillColor=C_MUTED))
        d.add(Rect(pad + 115, 6.5, 7, 4.5, fillColor=C_PRIMARY, strokeColor=None))
        d.add(String(pad + 125, 6.5, "Consumo Real (Físico)", fontName="Helvetica", fontSize=6.8, fillColor=C_MUTED))
        return d

    @staticmethod
    def _build_causas_pareto_drawing(
        causas: list[MermasCausaParetoItem],
        width: float,
        height: float = 228.0,
    ) -> Drawing:
        """Gráfico vectorial Pareto de Causas de Merma Operativa (USD y %)."""
        d = Drawing(width, height)
        d.add(Rect(0, 0, width, height, fillColor=C_PAGE, strokeColor=C_BORDER, strokeWidth=0.6, rx=4, ry=4))
        top = causas[:6]
        if not top:
            d.add(String(width / 2, height / 2, "Sin mermas operativas declaradas en el periodo", fontName="Helvetica", fontSize=8.5, fillColor=C_MUTED, textAnchor="middle"))
            return d

        pad = 12.0
        d.add(String(pad, height - 15.0, "Pareto de Causas de Merma Declarada (USD y %)", fontName="Helvetica-Bold", fontSize=8.2, fillColor=C_HEADING))
        max_u = max((float(c.valor_usd) for c in top), default=1.0) or 1.0
        bar_w = width - 2 * pad
        row_h = (height - 28.0) / len(top)

        for idx, c in enumerate(top):
            y_top = height - 26.0 - idx * row_h
            d.add(
                String(
                    pad,
                    y_top - 7.5,
                    f"{idx + 1}. {c.causa_label} ({c.registros} reg.)",
                    fontName="Helvetica-Bold" if idx == 0 else "Helvetica",
                    fontSize=7.4,
                    fillColor=C_HEADING,
                )
            )
            d.add(
                String(
                    width - pad,
                    y_top - 7.5,
                    f"{_fmt_usd(c.valor_usd)} ({float(c.porcentaje):.1f}%)",
                    fontName="Helvetica-Bold",
                    fontSize=7.3,
                    fillColor=C_PRIMARY if idx == 0 else C_SECONDARY,
                    textAnchor="end",
                )
            )
            by = y_top - 17.5
            d.add(Rect(pad, by, bar_w, 6.5, fillColor=colors.HexColor("#E2E8F0"), strokeColor=None, rx=2, ry=2))
            fw = max(4.0, bar_w * (float(c.valor_usd) / max_u))
            fill = C_PRIMARY if idx == 0 else (C_SECONDARY if idx == 1 else colors.HexColor("#64748B"))
            d.add(Rect(pad, by, fw, 6.5, fillColor=fill, strokeColor=None, rx=2, ry=2))

        return d

    def exportar_pdf(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        categoria: str | None = None,
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            categoria=categoria,
        )
        mermas = self.listar_mermas(
            fecha_desde=res.fecha_desde,
            fecha_hasta=res.fecha_hasta,
            cine_id=cine_id,
            limit=25,
        )
        sede_lbl = "Todas las sedes (Circuito)"
        if cine_id is not None:
            c = self.db.get(Cine, cine_id)
            if c is not None:
                sede_lbl = f"{c.nombre} ({c.ciudad})"

        pdf = CinesPdfBuilder(
            title="Control de Mermas y Costo Teórico vs. Real — Caramelería",
            subtitle="Análisis de rentabilidad, variación por porcionamiento, mermas 551 y conteos físicos 701/702",
            filtros=f"Periodo {res.fecha_desde.strftime('%d/%m/%Y')} al {res.fecha_hasta.strftime('%d/%m/%Y')} · {sede_lbl}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=True,
            extra_meta=f"Tasa BCV: Bs. {float(res.tasa_bcv_vigente):,.4f}/USD",
        )

        # Página 1: KPIs + Síntesis + 2 Gráficos Vectoriales Full-Page (Desvío por Insumo | Pareto de Causas)
        delta_fc = _d2(res.food_cost_real_pct - res.food_cost_teorico_pct)
        pdf.add_kpis(
            [
                (
                    "Variación Total (Fuga USD)",
                    _fmt_usd(res.variacion_total_usd),
                    f"{float(res.variacion_total_pct):+.2f}% sobre teórico · {_fmt_bs(res.variacion_total_bs)}",
                    "danger" if res.variacion_total_pct > Decimal("4.5") else "primary",
                ),
                (
                    "Food Cost Teórico vs. Real",
                    f"{float(res.food_cost_real_pct):.1f}% real",
                    f"Teórico: {float(res.food_cost_teorico_pct):.1f}% · Brecha: {float(delta_fc):+.1f} pts",
                    "secondary",
                ),
                (
                    "Merma Declarada vs. Fuga",
                    _fmt_usd(res.merma_declarada_usd),
                    f"Fuga no explicada: {_fmt_usd(res.fuga_no_explicada_usd)} · {res.registros_merma_totales} reg.",
                    "warning",
                ),
                (
                    "Semáforo de Sedes",
                    f"{res.sedes_optimas}/{res.sedes_totales} óptimas",
                    f"{res.sedes_alerta} en alerta · {res.sedes_criticas} críticas (>5.4%)",
                    "success" if res.sedes_criticas == 0 else "primary",
                ),
            ]
        )

        top_sede = res.ranking_sedes[0] if res.ranking_sedes else None
        top_causa = res.pareto_causas[0] if res.pareto_causas else None
        pdf.add_callout(
            "Diagnóstico Ejecutivo de Rentabilidad",
            (
                f"El costo real de Caramelería alcanzó {_fmt_usd(res.costo_real_total_usd)} frente a un costo teórico por receta de "
                f"{_fmt_usd(res.costo_teorico_total_usd)} (variación de {_fmt_usd(res.variacion_total_usd)} / {float(res.variacion_total_pct):+.2f}%). "
                + (f"Complejo con mayor desvío: {top_sede.sede_nombre} ({float(top_sede.variacion_pct):+.2f}%, {_fmt_usd(top_sede.variacion_usd)}). " if top_sede else "")
                + (f"Causa principal declarada: {top_causa.causa_label} ({float(top_causa.porcentaje):.1f}%)." if top_causa else "")
            ),
            tone="primary" if res.sedes_criticas > 0 else "success",
        )

        gap = 12.0
        col_l = pdf.content_width * 0.54 - gap / 2
        col_r = pdf.content_width * 0.46 - gap / 2
        chart_h = 278.0
        vis_tbl = Table(
            [
                [
                    self._build_insumo_variance_drawing(res.por_insumo, col_l, height=chart_h),
                    "",
                    self._build_causas_pareto_drawing(res.pareto_causas, col_r, height=chart_h),
                ]
            ],
            colWidths=[col_l, gap, col_r],
        )
        vis_tbl.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 0),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ]
            )
        )
        pdf.elements.append(vis_tbl)

        # Página 2 (completa): Ranking de Sedes por % de Merma y Variación USD
        if len(res.ranking_sedes) > 5:
            pdf.elements.append(PageBreak())
        else:
            pdf.elements.append(Spacer(1, 8))

        pdf.add_section_title(f"Ranking de Sedes — Costo Teórico vs. Real y Variación ({len(res.ranking_sedes)} complejos)")
        sem_lbl = {"optimo": "Óptimo", "alerta": "Alerta", "critico": "Crítico"}
        pdf.add_table(
            ["Sede", "Ciudad", "Venta POS ($)", "Teórico ($)", "Real ($)", "Merma Decl. ($)", "Fuga ($)", "Var. ($)", "Var. %", "Estado"],
            [
                [
                    r.sede_nombre,
                    r.ciudad,
                    _fmt_usd(r.ventas_pos_usd),
                    _fmt_usd(r.costo_teorico_usd),
                    _fmt_usd(r.costo_real_usd),
                    _fmt_usd(r.merma_declarada_usd),
                    _fmt_usd(r.fuga_no_explicada_usd),
                    _fmt_usd(r.variacion_usd),
                    f"{float(r.variacion_pct):+.2f}%",
                    sem_lbl.get(r.estado_semaforo, r.estado_semaforo),
                ]
                for r in res.ranking_sedes
            ],
            width_ratios=[1.6, 1.0, 1.05, 0.95, 0.95, 1.0, 0.9, 0.9, 0.75, 0.75],
            aligns=["left", "left", "right", "right", "right", "right", "right", "right", "right", "center"],
            totals_row=[
                "TOTAL CIRCUITO",
                f"{res.sedes_totales} sedes",
                _fmt_usd(res.ventas_carameleria_usd),
                _fmt_usd(res.costo_teorico_total_usd),
                _fmt_usd(res.costo_real_total_usd),
                _fmt_usd(res.merma_declarada_usd),
                _fmt_usd(res.fuga_no_explicada_usd),
                _fmt_usd(res.variacion_total_usd),
                f"{float(res.variacion_total_pct):+.2f}%",
                "—",
            ],
        )

        # Página 3 (completa): Desglose por Insumo Crítico + Bitácora reciente
        pdf.elements.append(PageBreak())
        pdf.add_section_title(f"Desglose Teórico vs. Real por Insumo Crítico ({len(res.por_insumo)} insumos)")
        pdf.add_table(
            ["Código", "Insumo", "Und.", "Teórico", "Real", "Teórico ($)", "Real ($)", "Merma ($)", "Var. ($)", "Var. %", "Tol. %"],
            [
                [
                    i.codigo,
                    i.nombre,
                    i.unidad,
                    f"{float(i.consumo_teorico_qty):,.2f}",
                    f"{float(i.consumo_real_qty):,.2f}",
                    _fmt_usd(i.consumo_teorico_usd),
                    _fmt_usd(i.consumo_real_usd),
                    _fmt_usd(i.merma_declarada_usd),
                    _fmt_usd(i.variacion_usd),
                    f"{float(i.variacion_pct):+.2f}%",
                    f"{float(i.tolerancia_merma_pct):.1f}%",
                ]
                for i in res.por_insumo
            ],
            width_ratios=[0.85, 2.0, 0.45, 0.85, 0.85, 0.95, 0.95, 0.9, 0.9, 0.75, 0.65],
            aligns=["left", "left", "center", "right", "right", "right", "right", "right", "right", "right", "right"],
        )

        if mermas:
            pdf.elements.append(PageBreak())
            pdf.add_section_title(f"Bitácora de Mermas Operativas Recientes ({len(mermas)} registros)")
            pdf.add_table(
                ["Código", "Fecha", "Turno", "Sede", "Insumo", "Causa", "Cant.", "Valor ($)", "Equiv. Bs."],
                [
                    [
                        m.codigo,
                        m.fecha_operativa.strftime("%d/%m/%Y"),
                        TURNO_LABELS.get(m.turno, m.turno),
                        m.sede_nombre,
                        m.insumo_nombre,
                        m.causa_label,
                        f"{float(m.cantidad):,.2f} {m.unidad}",
                        _fmt_usd(m.valor_merma_usd),
                        _fmt_bs(m.valor_merma_bs),
                    ]
                    for m in mermas
                ],
                width_ratios=[0.95, 0.75, 0.65, 1.3, 1.5, 1.6, 0.85, 0.85, 1.15],
                aligns=["left", "center", "center", "left", "left", "left", "right", "right", "right"],
            )

        fn = f"Control_Mermas_Teorico_Real_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.pdf"
        return pdf.to_bytes(), "application/pdf", fn

    def exportar_excel(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        categoria: str | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            categoria=categoria,
        )
        mermas = self.listar_mermas(
            fecha_desde=res.fecha_desde,
            fecha_hasta=res.fecha_hasta,
            cine_id=cine_id,
            limit=500,
        )
        recetas = self.listar_recetas()

        wb = Workbook()
        header_fill = PatternFill(start_color="4A1520", end_color="4A1520", fill_type="solid")
        header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin = Side(style="thin", color="D0D5DD")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)

        def _populate(ws: Any, headers: list[str], rows: list[list[Any]]) -> None:
            ws.append(headers)
            for ci in range(1, len(headers) + 1):
                c = ws.cell(row=1, column=ci)
                c.fill = header_fill
                c.font = header_font
                c.alignment = Alignment(horizontal="center", vertical="center")
                c.border = border
            for row in rows:
                ws.append(row)
                for ci in range(1, len(headers) + 1):
                    ws.cell(row=ws.max_row, column=ci).border = border
            ws.freeze_panes = "A2"

        ws1 = wb.active
        ws1.title = "Ranking Sedes"
        _populate(
            ws1,
            ["Sede", "Ciudad", "Ventas POS ($)", "Teórico ($)", "Real ($)", "Merma Declarada ($)", "Fuga ($)", "Variación ($)", "Variación Bs.", "Variación %", "Food Cost Teórico %", "Food Cost Real %", "Estado"],
            [
                [
                    r.sede_nombre,
                    r.ciudad,
                    float(r.ventas_pos_usd),
                    float(r.costo_teorico_usd),
                    float(r.costo_real_usd),
                    float(r.merma_declarada_usd),
                    float(r.fuga_no_explicada_usd),
                    float(r.variacion_usd),
                    float(r.variacion_bs),
                    float(r.variacion_pct),
                    float(r.food_cost_teorico_pct),
                    float(r.food_cost_real_pct),
                    r.estado_semaforo.upper(),
                ]
                for r in res.ranking_sedes
            ],
        )

        ws2 = wb.create_sheet("Teórico vs Real Insumos")
        _populate(
            ws2,
            ["Código", "Insumo", "Categoría", "Unidad", "Teórico Qty", "Real Qty", "Teórico ($)", "Real ($)", "Merma Declarada ($)", "Fuga ($)", "Variación ($)", "Variación %", "Tolerancia %", "Estado"],
            [
                [
                    i.codigo,
                    i.nombre,
                    CATEGORIA_INSUMO_LABELS.get(i.categoria, i.categoria),
                    i.unidad,
                    float(i.consumo_teorico_qty),
                    float(i.consumo_real_qty),
                    float(i.consumo_teorico_usd),
                    float(i.consumo_real_usd),
                    float(i.merma_declarada_usd),
                    float(i.fuga_no_explicada_usd),
                    float(i.variacion_usd),
                    float(i.variacion_pct),
                    float(i.tolerancia_merma_pct),
                    i.estado_semaforo.upper(),
                ]
                for i in res.por_insumo
            ],
        )

        ws3 = wb.create_sheet("Bitácora de Mermas")
        _populate(
            ws3,
            ["Código", "Fecha", "Turno", "Sede", "Insumo", "Causa", "Cantidad", "Unidad", "Costo Unit. ($)", "Valor Merma ($)", "Valor Bs. BCV", "Registrado Por", "Observación"],
            [
                [
                    m.codigo,
                    m.fecha_operativa.strftime("%d/%m/%Y"),
                    TURNO_LABELS.get(m.turno, m.turno),
                    m.sede_nombre,
                    m.insumo_nombre,
                    m.causa_label,
                    float(m.cantidad),
                    m.unidad,
                    float(m.costo_unitario_usd),
                    float(m.valor_merma_usd),
                    float(m.valor_merma_bs),
                    m.registrado_por_nombre or "",
                    m.observacion or "",
                ]
                for m in mermas
            ],
        )

        ws4 = wb.create_sheet("Recetas Estándar")
        _populate(
            ws4,
            ["Producto / Combo", "Categoría", "Código Insumo", "Insumo", "Cantidad por Unidad", "Unidad", "Costo Unit. Insumo ($)", "Costo Teórico Receta ($)"],
            [
                [
                    r.patron_producto,
                    r.categoria_producto,
                    r.insumo_codigo,
                    r.insumo_nombre,
                    float(r.cantidad_por_unidad),
                    r.insumo_unidad,
                    float(r.insumo_costo_usd),
                    float(r.costo_teorico_por_unidad_usd),
                ]
                for r in recetas
            ],
        )

        buf = BytesIO()
        wb.save(buf)
        fn = f"Control_Mermas_Teorico_Real_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.xlsx"
        return (
            buf.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            fn,
        )
