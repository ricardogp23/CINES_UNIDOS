from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, PageBreak, Paragraph, Spacer, Table, TableStyle
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.inventario import Producto
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado
from app.models.pos import FuncionVista, RegistroVentaPOS
from app.schemas.facturacion import (
    DemoSemanaFacturacionResponse,
    FacturacionCarameleriaResponse,
    FacturacionDiaSemanaItem,
    FacturacionHorarioItem,
    FacturacionInsights,
    FacturacionPeliculaItem,
    FacturacionPeliculasResponse,
    FacturacionTaquillaResponse,
    FacturacionTiendaItem,
    FacturacionTopProductoItem,
    VistaFacturacionPdf,
)
from app.schemas.pos import (
    FuncionVistaCreate,
    IngestaFuncionesRequest,
    IngestaPOSRequest,
    RegistroVentaPOSCreate,
)
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.ingesta_pos_service import IngestaPOSService
from app.services.pos_erp_processor import VistaOperacionesService
from app.services.reportes.facturacion_charts_pdf import (
    build_dayparts_drawing,
    build_hourly_bar_drawing,
    build_mix_bar_drawing,
    build_top_films_drawing,
)
from app.services.reportes.pdf_builder import (
    C_ACCENT,
    C_BORDER,
    C_HEADING,
    C_MUTED,
    C_PAGE,
    C_PRIMARY,
    CinesPdfBuilder,
)

Q2 = Decimal("0.01")
Q4 = Decimal("0.0001")
IVA_RATE = Decimal("0.16")
IVA_DIVISOR = Decimal("1.16")
VET_TZ = timezone(timedelta(hours=-4))

DIAS_SEMANA: tuple[tuple[int, str, str], ...] = (
    (0, "L", "Lunes"),
    (1, "M", "Martes"),
    (2, "M", "Miércoles"),
    (3, "J", "Jueves"),
    (4, "V", "Viernes"),
    (5, "S", "Sábado"),
    (6, "D", "Domingo"),
)


def _d2(val: Decimal | float | int | None) -> Decimal:
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(Q2, rounding=ROUND_HALF_UP)


def _d4(val: Decimal | float | int | None) -> Decimal:
    if val is None:
        return Decimal("0.0000")
    return Decimal(str(val)).quantize(Q4, rounding=ROUND_HALF_UP)


def _desglose_iva(total_con_iva: Decimal) -> tuple[Decimal, Decimal, Decimal]:
    """Devuelve (base_sin_iva, iva_16, total_con_iva) según alícuota general Venezuela 16%."""
    total = _d2(total_con_iva)
    base = _d2(total / IVA_DIVISOR)
    iva = _d2(total - base)
    return base, iva, total


def _to_vet(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(VET_TZ)


def _rango_vet_a_utc(fecha_desde: date, fecha_hasta: date) -> tuple[datetime, datetime]:
    start_vet = datetime(fecha_desde.year, fecha_desde.month, fecha_desde.day, 0, 0, 0, tzinfo=VET_TZ)
    end_vet = datetime(fecha_hasta.year, fecha_hasta.month, fecha_hasta.day, 0, 0, 0, tzinfo=VET_TZ) + timedelta(days=1)
    return start_vet.astimezone(timezone.utc), end_vet.astimezone(timezone.utc)


def _fmt_hora_corta(hora: int) -> str:
    if hora == 0:
        return "12 AM"
    if hora < 12:
        return f"{hora} AM"
    if hora == 12:
        return "12 PM"
    return f"{hora - 12} PM"


def _fmt_usd(val: Decimal) -> str:
    return f"${float(val):,.2f}"


def _fmt_bs(val: Decimal) -> str:
    txt = f"{float(val):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {txt}"


class FacturacionService:
    """Analítica ejecutiva y reportería PDF de Facturación (Taquilla, Caramelería y Películas)."""

    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> FacturacionService:
        return cls(db)

    def _tasa_bcv(self) -> tuple[Decimal, str | None]:
        try:
            snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
            return _d4(snap.tasa_usd), snap.fecha
        except Exception:
            return Decimal("0.0000"), None

    def _default_dates(
        self,
        fecha_desde: date | None,
        fecha_hasta: date | None,
    ) -> tuple[date, date]:
        hoy_vet = datetime.now(VET_TZ).date()
        end = fecha_hasta or hoy_vet
        start = fecha_desde or (end - timedelta(days=6))
        if start > end:
            start, end = end, start
        return start, end

    def _cines_activos(self, cine_id: int | None) -> list[Cine]:
        stmt = select(Cine).where(Cine.activo.is_(True)).order_by(Cine.nombre.asc())
        if cine_id is not None:
            stmt = stmt.where(Cine.id == cine_id)
        return list(self.db.scalars(stmt).all())

    def _build_dias_semana(
        self,
        buckets: dict[int, dict[str, Any]],
        total_usd: Decimal,
    ) -> tuple[list[FacturacionDiaSemanaItem], str | None, Decimal]:
        items: list[FacturacionDiaSemanaItem] = []
        max_usd = max((buckets[i]["usd"] for i in range(7)), default=Decimal("0.00"))
        pico_nombre: str | None = None
        pico_pct = Decimal("0.00")

        for idx, letra, nombre in DIAS_SEMANA:
            b = buckets[idx]
            base_u, _, tot_u = _desglose_iva(b["usd"])
            pct = _d2((tot_u / total_usd) * Decimal("100")) if total_usd > 0 else Decimal("0.00")
            es_pico = max_usd > 0 and b["usd"] == max_usd
            if es_pico and pico_nombre is None:
                pico_nombre = nombre
                pico_pct = pct
            items.append(
                FacturacionDiaSemanaItem(
                    dia_idx=idx,
                    letra=letra,
                    nombre=nombre,
                    porcentaje=pct,
                    total_con_iva_usd=tot_u,
                    base_sin_iva_usd=base_u,
                    total_con_iva_bs=_d2(b["bs"]),
                    volumen=int(b["vol"]),
                    es_pico=es_pico,
                )
            )
        return items, pico_nombre, pico_pct

    def _build_horarios(
        self,
        buckets: dict[int, dict[str, Any]],
        total_usd: Decimal,
    ) -> tuple[list[FacturacionHorarioItem], str | None, Decimal]:
        # Mostrar franja operativa estándar 11:00..23:00 más cualquier hora adicional con actividad
        horas_activas = {h for h, v in buckets.items() if v["usd"] > 0 or v["ops"] > 0}
        horas_rango = sorted(set(range(11, 24)) | horas_activas)
        max_usd = max((buckets[h]["usd"] for h in horas_rango), default=Decimal("0.00"))

        items: list[FacturacionHorarioItem] = []
        pico_label: str | None = None
        pico_usd = Decimal("0.00")

        for h in horas_rango:
            b = buckets[h]
            base_u, _, tot_u = _desglose_iva(b["usd"])
            pct = _d2((tot_u / total_usd) * Decimal("100")) if total_usd > 0 else Decimal("0.00")
            es_pico = max_usd > 0 and b["usd"] == max_usd
            etiq = f"{h:02d}:00 - {h:02d}:59"
            if es_pico and pico_label is None:
                pico_label = etiq
                pico_usd = tot_u
            items.append(
                FacturacionHorarioItem(
                    hora=h,
                    etiqueta=etiq,
                    etiqueta_corta=_fmt_hora_corta(h),
                    total_con_iva_usd=tot_u,
                    base_sin_iva_usd=base_u,
                    total_con_iva_bs=_d2(b["bs"]),
                    volumen=int(b["vol"]),
                    operaciones=int(b["ops"]),
                    porcentaje=pct,
                    es_pico=es_pico,
                )
            )
        return items, pico_label, pico_usd

    # ------------------------------------------------------------------
    # 1. FACTURACIÓN TAQUILLA
    # ------------------------------------------------------------------
    def obtener_taquilla(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
    ) -> FacturacionTaquillaResponse:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        start_utc, end_utc = _rango_vet_a_utc(f_desde, f_hasta)
        tasa_bcv, fecha_bcv = self._tasa_bcv()
        cines = self._cines_activos(cine_id)

        stmt = select(FuncionVista).where(
            FuncionVista.inicio_utc >= start_utc,
            FuncionVista.inicio_utc < end_utc,
            FuncionVista.estado != "cancelada",
        )
        if cine_id is not None:
            stmt = stmt.where(FuncionVista.cine_id == cine_id)
        funciones = list(self.db.scalars(stmt).all())

        dia_buckets: dict[int, dict[str, Any]] = {
            i: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0} for i in range(7)
        }
        hora_buckets: dict[int, dict[str, Any]] = defaultdict(
            lambda: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0, "ops": 0}
        )
        tienda_agg: dict[int, dict[str, Any]] = defaultdict(
            lambda: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0, "ops": 0, "cap": 0}
        )

        tot_usd = Decimal("0.00")
        tot_bs = Decimal("0.00")
        tot_bol = 0
        tot_cap = 0

        for f in funciones:
            dt_vet = _to_vet(f.inicio_utc)
            usd = _d2(f.recaudacion_usd)
            bs = _d2(f.recaudacion_bs) if f.recaudacion_bs and f.recaudacion_bs > 0 else _d2(usd * tasa_bcv)
            bol = int(f.boletos_vendidos or 0)
            cap = int(f.capacidad_sala or 0)

            tot_usd += usd
            tot_bs += bs
            tot_bol += bol
            tot_cap += cap

            d = dia_buckets[dt_vet.weekday()]
            d["usd"] += usd
            d["bs"] += bs
            d["vol"] += bol

            h = hora_buckets[dt_vet.hour]
            h["usd"] += usd
            h["bs"] += bs
            h["vol"] += bol
            h["ops"] += 1

            t = tienda_agg[f.cine_id]
            t["usd"] += usd
            t["bs"] += bs
            t["vol"] += bol
            t["ops"] += 1
            t["cap"] += cap

        por_dia, pico_dia, pico_dia_pct = self._build_dias_semana(dia_buckets, tot_usd)
        por_hora, pico_hora, pico_hora_usd = self._build_horarios(hora_buckets, tot_usd)

        por_tienda: list[FacturacionTiendaItem] = []
        tiendas_con_venta = 0
        for c in cines:
            t = tienda_agg.get(c.id)
            usd_c = t["usd"] if t else Decimal("0.00")
            bs_c = t["bs"] if t else Decimal("0.00")
            vol_c = int(t["vol"]) if t else 0
            ops_c = int(t["ops"]) if t else 0
            cap_c = int(t["cap"]) if t else 0
            if usd_c > 0:
                tiendas_con_venta += 1
            base_u, iva_u, tot_u = _desglose_iva(usd_c)
            base_b, iva_b, tot_b = _desglose_iva(bs_c)
            part = _d2((tot_u / tot_usd) * Decimal("100")) if tot_usd > 0 else Decimal("0.00")
            ocup = _d2((Decimal(vol_c) / Decimal(cap_c)) * Decimal("100")) if cap_c > 0 else Decimal("0.00")
            por_tienda.append(
                FacturacionTiendaItem(
                    cine_id=c.id,
                    codigo_externo=c.codigo_externo,
                    sede_nombre=c.nombre,
                    ciudad=c.ciudad,
                    operaciones=ops_c,
                    volumen=vol_c,
                    ocupacion_pct=ocup,
                    base_sin_iva_usd=base_u,
                    iva_usd=iva_u,
                    total_con_iva_usd=tot_u,
                    base_sin_iva_bs=base_b,
                    iva_bs=iva_b,
                    total_con_iva_bs=tot_b,
                    porcentaje_participacion=part,
                )
            )
        por_tienda.sort(key=lambda x: (-x.total_con_iva_usd, x.sede_nombre))

        base_u_tot, iva_u_tot, tot_u_tot = _desglose_iva(tot_usd)
        base_b_tot, iva_b_tot, tot_b_tot = _desglose_iva(tot_bs)
        ocup_tot = _d2((Decimal(tot_bol) / Decimal(tot_cap)) * Decimal("100")) if tot_cap > 0 else Decimal("0.00")
        tkt_usd = _d2(tot_u_tot / Decimal(tot_bol)) if tot_bol > 0 else Decimal("0.00")
        tkt_bs = _d2(tot_b_tot / Decimal(tot_bol)) if tot_bol > 0 else Decimal("0.00")

        return FacturacionTaquillaResponse(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            cine_id=cine_id,
            tasa_bcv=tasa_bcv,
            fecha_bcv=fecha_bcv,
            insights=FacturacionInsights(
                base_sin_iva_usd=base_u_tot,
                iva_usd=iva_u_tot,
                total_con_iva_usd=tot_u_tot,
                base_sin_iva_bs=base_b_tot,
                iva_bs=iva_b_tot,
                total_con_iva_bs=tot_b_tot,
                operaciones_totales=len(funciones),
                volumen_total=tot_bol,
                capacidad_total=tot_cap,
                ocupacion_pct=ocup_tot,
                ticket_promedio_usd=tkt_usd,
                ticket_promedio_bs=tkt_bs,
                tiendas_con_venta=tiendas_con_venta,
                tiendas_totales=len(cines),
                dia_pico_nombre=pico_dia,
                dia_pico_pct=pico_dia_pct,
                hora_pico_label=pico_hora,
                hora_pico_usd=pico_hora_usd,
            ),
            por_dia_semana=por_dia,
            por_horario=por_hora,
            por_tienda=por_tienda,
        )

    # ------------------------------------------------------------------
    # 2. FACTURACIÓN CARAMELERÍA
    # ------------------------------------------------------------------
    def obtener_carameleria(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
    ) -> FacturacionCarameleriaResponse:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        start_utc, end_utc = _rango_vet_a_utc(f_desde, f_hasta)
        tasa_bcv, fecha_bcv = self._tasa_bcv()
        cines = self._cines_activos(cine_id)

        stmt = select(RegistroVentaPOS).where(
            RegistroVentaPOS.fecha >= start_utc,
            RegistroVentaPOS.fecha < end_utc,
            RegistroVentaPOS.tipo_transaccion == "venta",
        )
        if cine_id is not None:
            stmt = stmt.where(RegistroVentaPOS.cine_id == cine_id)
        ventas = list(self.db.scalars(stmt).all())

        # Mapa SKU VISTA -> nombre legible del producto
        sku_to_name: dict[str, str] = {}
        for sku_code, p_nom in self.db.execute(
            select(Producto.vista_item_code, Producto.nombre).where(Producto.vista_item_code.is_not(None))
        ).all():
            if sku_code:
                sku_to_name.setdefault(sku_code.strip().lower(), p_nom)

        dia_buckets: dict[int, dict[str, Any]] = {
            i: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0} for i in range(7)
        }
        hora_buckets: dict[int, dict[str, Any]] = defaultdict(
            lambda: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0, "ops": 0}
        )
        tienda_agg: dict[int, dict[str, Any]] = defaultdict(
            lambda: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0, "ops": 0}
        )
        prod_agg: dict[str, dict[str, Any]] = defaultdict(
            lambda: {"sku": "", "nombre": "", "usd": Decimal("0.00"), "bs": Decimal("0.00"), "unidades": 0, "tx": 0}
        )

        tot_usd = Decimal("0.00")
        tot_bs = Decimal("0.00")
        tot_unid = 0

        for v in ventas:
            dt_vet = _to_vet(v.fecha)
            usd = _d2(v.monto)
            tasa_eff = v.tasa_bcv_aplicada if (v.tasa_bcv_aplicada and v.tasa_bcv_aplicada > 0) else tasa_bcv
            bs = _d2(usd * tasa_eff)
            qty = int(v.cantidad or 1)

            tot_usd += usd
            tot_bs += bs
            tot_unid += qty

            d = dia_buckets[dt_vet.weekday()]
            d["usd"] += usd
            d["bs"] += bs
            d["vol"] += qty

            h = hora_buckets[dt_vet.hour]
            h["usd"] += usd
            h["bs"] += bs
            h["vol"] += qty
            h["ops"] += 1

            t = tienda_agg[v.cine_id]
            t["usd"] += usd
            t["bs"] += bs
            t["vol"] += qty
            t["ops"] += 1

            sku_key = (v.producto_sku or "").strip()
            p = prod_agg[sku_key.lower()]
            p["sku"] = sku_key
            p["nombre"] = sku_to_name.get(sku_key.lower(), sku_key)
            p["usd"] += usd
            p["bs"] += bs
            p["unidades"] += qty
            p["tx"] += 1

        por_dia, pico_dia, pico_dia_pct = self._build_dias_semana(dia_buckets, tot_usd)
        por_hora, pico_hora, pico_hora_usd = self._build_horarios(hora_buckets, tot_usd)

        por_tienda: list[FacturacionTiendaItem] = []
        tiendas_con_venta = 0
        for c in cines:
            t = tienda_agg.get(c.id)
            usd_c = t["usd"] if t else Decimal("0.00")
            bs_c = t["bs"] if t else Decimal("0.00")
            vol_c = int(t["vol"]) if t else 0
            ops_c = int(t["ops"]) if t else 0
            if usd_c > 0:
                tiendas_con_venta += 1
            base_u, iva_u, tot_u = _desglose_iva(usd_c)
            base_b, iva_b, tot_b = _desglose_iva(bs_c)
            part = _d2((tot_u / tot_usd) * Decimal("100")) if tot_usd > 0 else Decimal("0.00")
            por_tienda.append(
                FacturacionTiendaItem(
                    cine_id=c.id,
                    codigo_externo=c.codigo_externo,
                    sede_nombre=c.nombre,
                    ciudad=c.ciudad,
                    operaciones=ops_c,
                    volumen=vol_c,
                    base_sin_iva_usd=base_u,
                    iva_usd=iva_u,
                    total_con_iva_usd=tot_u,
                    base_sin_iva_bs=base_b,
                    iva_bs=iva_b,
                    total_con_iva_bs=tot_b,
                    porcentaje_participacion=part,
                )
            )
        por_tienda.sort(key=lambda x: (-x.total_con_iva_usd, x.sede_nombre))

        top_productos: list[FacturacionTopProductoItem] = []
        for p in sorted(prod_agg.values(), key=lambda x: -x["usd"])[:15]:
            base_u, iva_u, tot_u = _desglose_iva(p["usd"])
            part = _d2((tot_u / tot_usd) * Decimal("100")) if tot_usd > 0 else Decimal("0.00")
            top_productos.append(
                FacturacionTopProductoItem(
                    sku=p["sku"],
                    nombre=p["nombre"],
                    transacciones=int(p["tx"]),
                    unidades=int(p["unidades"]),
                    base_sin_iva_usd=base_u,
                    iva_usd=iva_u,
                    total_con_iva_usd=tot_u,
                    total_con_iva_bs=_d2(p["bs"]),
                    porcentaje_participacion=part,
                )
            )

        base_u_tot, iva_u_tot, tot_u_tot = _desglose_iva(tot_usd)
        base_b_tot, iva_b_tot, tot_b_tot = _desglose_iva(tot_bs)
        tx_tot = len(ventas)
        tkt_usd = _d2(tot_u_tot / Decimal(tx_tot)) if tx_tot > 0 else Decimal("0.00")
        tkt_bs = _d2(tot_b_tot / Decimal(tx_tot)) if tx_tot > 0 else Decimal("0.00")

        return FacturacionCarameleriaResponse(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            cine_id=cine_id,
            tasa_bcv=tasa_bcv,
            fecha_bcv=fecha_bcv,
            insights=FacturacionInsights(
                base_sin_iva_usd=base_u_tot,
                iva_usd=iva_u_tot,
                total_con_iva_usd=tot_u_tot,
                base_sin_iva_bs=base_b_tot,
                iva_bs=iva_b_tot,
                total_con_iva_bs=tot_b_tot,
                operaciones_totales=tx_tot,
                volumen_total=tot_unid,
                ticket_promedio_usd=tkt_usd,
                ticket_promedio_bs=tkt_bs,
                tiendas_con_venta=tiendas_con_venta,
                tiendas_totales=len(cines),
                dia_pico_nombre=pico_dia,
                dia_pico_pct=pico_dia_pct,
                hora_pico_label=pico_hora,
                hora_pico_usd=pico_hora_usd,
            ),
            por_dia_semana=por_dia,
            por_horario=por_hora,
            por_tienda=por_tienda,
            top_productos=top_productos,
        )

    # ------------------------------------------------------------------
    # 3. FACTURACIÓN DE TAQUILLA POR PELÍCULA
    # ------------------------------------------------------------------
    def obtener_peliculas(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
    ) -> FacturacionPeliculasResponse:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        start_utc, end_utc = _rango_vet_a_utc(f_desde, f_hasta)
        tasa_bcv, fecha_bcv = self._tasa_bcv()
        cines = self._cines_activos(cine_id)

        stmt = select(FuncionVista).where(
            FuncionVista.inicio_utc >= start_utc,
            FuncionVista.inicio_utc < end_utc,
            FuncionVista.estado != "cancelada",
        )
        if cine_id is not None:
            stmt = stmt.where(FuncionVista.cine_id == cine_id)
        funciones = list(self.db.scalars(stmt).all())

        by_film: dict[str, dict[str, Any]] = {}
        tot_usd = Decimal("0.00")
        tot_bs = Decimal("0.00")
        tot_bol = 0
        tot_cap = 0
        sedes_set: set[int] = set()

        for f in funciones:
            key = (f.pelicula_titulo or "Sin título").strip().lower()
            entry = by_film.setdefault(
                key,
                {
                    "titulo": (f.pelicula_titulo or "Sin título").strip(),
                    "code": f.vista_film_code,
                    "formatos": set(),
                    "idiomas": set(),
                    "sedes": set(),
                    "funciones": 0,
                    "boletos": 0,
                    "cap": 0,
                    "usd": Decimal("0.00"),
                    "bs": Decimal("0.00"),
                },
            )
            usd = _d2(f.recaudacion_usd)
            bs = _d2(f.recaudacion_bs) if f.recaudacion_bs and f.recaudacion_bs > 0 else _d2(usd * tasa_bcv)
            bol = int(f.boletos_vendidos or 0)
            cap = int(f.capacidad_sala or 0)

            if f.formato:
                entry["formatos"].add(f.formato.strip())
            if getattr(f, "idioma", None):
                entry["idiomas"].add(str(f.idioma).strip().upper())
            if not entry["code"] and f.vista_film_code:
                entry["code"] = f.vista_film_code
            entry["sedes"].add(f.cine_id)
            entry["funciones"] += 1
            entry["boletos"] += bol
            entry["cap"] += cap
            entry["usd"] += usd
            entry["bs"] += bs

            tot_usd += usd
            tot_bs += bs
            tot_bol += bol
            tot_cap += cap
            sedes_set.add(f.cine_id)

        peliculas: list[FacturacionPeliculaItem] = []
        for e in sorted(by_film.values(), key=lambda x: (-x["usd"], x["titulo"])):
            base_u, iva_u, tot_u = _desglose_iva(e["usd"])
            base_b, iva_b, tot_b = _desglose_iva(e["bs"])
            ocup = _d2((Decimal(e["boletos"]) / Decimal(e["cap"])) * Decimal("100")) if e["cap"] > 0 else Decimal("0.00")
            part = _d2((tot_u / tot_usd) * Decimal("100")) if tot_usd > 0 else Decimal("0.00")
            peliculas.append(
                FacturacionPeliculaItem(
                    pelicula_titulo=e["titulo"],
                    vista_film_code=e["code"],
                    formatos=sorted(e["formatos"]),
                    idiomas=sorted(e["idiomas"]),
                    sedes_count=len(e["sedes"]),
                    funciones=e["funciones"],
                    boletos_vendidos=e["boletos"],
                    capacidad_total=e["cap"],
                    ocupacion_pct=ocup,
                    base_sin_iva_usd=base_u,
                    iva_usd=iva_u,
                    total_con_iva_usd=tot_u,
                    base_sin_iva_bs=base_b,
                    iva_bs=iva_b,
                    total_con_iva_bs=tot_b,
                    porcentaje_participacion=part,
                )
            )

        base_u_tot, iva_u_tot, tot_u_tot = _desglose_iva(tot_usd)
        base_b_tot, iva_b_tot, tot_b_tot = _desglose_iva(tot_bs)
        ocup_tot = _d2((Decimal(tot_bol) / Decimal(tot_cap)) * Decimal("100")) if tot_cap > 0 else Decimal("0.00")
        tkt_usd = _d2(tot_u_tot / Decimal(tot_bol)) if tot_bol > 0 else Decimal("0.00")
        tkt_bs = _d2(tot_b_tot / Decimal(tot_bol)) if tot_bol > 0 else Decimal("0.00")

        lider = peliculas[0].pelicula_titulo if peliculas else None
        lider_pct = peliculas[0].porcentaje_participacion if peliculas else Decimal("0.00")

        return FacturacionPeliculasResponse(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            cine_id=cine_id,
            tasa_bcv=tasa_bcv,
            fecha_bcv=fecha_bcv,
            pelicula_lider=lider,
            pelicula_lider_pct=lider_pct,
            total_peliculas=len(peliculas),
            insights=FacturacionInsights(
                base_sin_iva_usd=base_u_tot,
                iva_usd=iva_u_tot,
                total_con_iva_usd=tot_u_tot,
                base_sin_iva_bs=base_b_tot,
                iva_bs=iva_b_tot,
                total_con_iva_bs=tot_b_tot,
                operaciones_totales=len(funciones),
                volumen_total=tot_bol,
                capacidad_total=tot_cap,
                ocupacion_pct=ocup_tot,
                ticket_promedio_usd=tkt_usd,
                ticket_promedio_bs=tkt_bs,
                tiendas_con_venta=len(sedes_set),
                tiendas_totales=len(cines),
            ),
            peliculas=peliculas,
        )

    # ------------------------------------------------------------------
    # 4. GENERADOR DE PDF EJECUTIVO DE FACTURACIÓN (REPORTLAB)
    # ------------------------------------------------------------------
    @staticmethod
    def _build_week_tiles_table(dias: list[FacturacionDiaSemanaItem], total_width: float) -> Table:
        """Construye la tira visual L M M J V S D con porcentajes y día pico resaltado en rojo."""
        max_pct = max((float(d.porcentaje) for d in dias), default=0.0) or 1.0
        col_w = total_width / 7.0

        row_tiles: list[Any] = []
        row_pcts: list[Any] = []
        tile_styles: list[Any] = [
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("TOPPADDING", (0, 0), (-1, 0), 8),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
            ("TOPPADDING", (0, 1), (-1, 1), 4),
            ("BOTTOMPADDING", (0, 1), (-1, 1), 4),
            ("LEFTPADDING", (0, 0), (-1, -1), 1.5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 1.5),
            ("GRID", (0, 0), (-1, 0), 2, colors.white),
        ]

        s_letra = ParagraphStyle("wk_l", fontName="Helvetica-Bold", fontSize=12, alignment=TA_CENTER, textColor=colors.white)
        for idx, d in enumerate(dias):
            ratio = float(d.porcentaje) / max_pct
            if d.es_pico and float(d.porcentaje) > 0:
                bg = C_ACCENT
                pct_color = "#C00A25"
            else:
                shade = int(205 - ratio * 125)
                shade = max(55, min(215, shade))
                bg = colors.Color(shade / 255.0, shade / 255.0, shade / 255.0)
                pct_color = "#0F172A"
            tile_styles.append(("BACKGROUND", (idx, 0), (idx, 0), bg))
            row_tiles.append(Paragraph(d.letra, s_letra))
            row_pcts.append(
                Paragraph(
                    f"<b><font color='{pct_color}' size='8.5'>{float(d.porcentaje):.1f}%</font></b><br/>"
                    f"<font color='#475569' size='6.2'>{_fmt_usd(d.total_con_iva_usd)}</font>",
                    ParagraphStyle(f"wk_p_{idx}", fontName="Helvetica", alignment=TA_CENTER, leading=9.5),
                )
            )

        tbl = Table([row_tiles, row_pcts], colWidths=[col_w] * 7)
        tbl.setStyle(TableStyle(tile_styles))
        return tbl

    @classmethod
    def _add_week_tiles_to_pdf(cls, pdf: CinesPdfBuilder, dias: list[FacturacionDiaSemanaItem]) -> None:
        if not dias:
            return
        pdf.elements.append(cls._build_week_tiles_table(dias, pdf.content_width))
        pdf.elements.append(Spacer(1, 6))

    def exportar_pdf(
        self,
        *,
        vista: VistaFacturacionPdf,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        sede_label = "Todas las sedes (Circuito)"
        if cine_id is not None:
            c = self.db.get(Cine, cine_id)
            if c is not None:
                sede_label = f"{c.nombre} ({c.ciudad})"

        autor = actor.nombre if actor else "Sistema Cines Unidos"
        filtros_txt = f"Periodo {f_desde.strftime('%d/%m/%Y')} al {f_hasta.strftime('%d/%m/%Y')} · {sede_label} · IVA 16%"

        titulos = {
            "taquilla": ("Reporte de Facturación — Taquilla", "Ingresos en USD y Bs. (Con IVA 16% y Base Sin IVA), días pico, horarios y desglose por tienda"),
            "carameleria": ("Reporte de Facturación — Caramelería", "Ingresos POS en USD y Bs. (Con IVA 16% y Base Sin IVA), horarios, sedes y top productos"),
            "peliculas": ("Reporte de Facturación — Taquilla por Película", "Ranking de recaudación, asistencia, ocupación y desglose fiscal USD/Bs. por película"),
            "consolidado": ("Reporte Ejecutivo Consolidado de Facturación", "Taquilla, Caramelería y Ranking de Películas (Con IVA 16% y Sin IVA · Tasa BCV)"),
            "resumen_ejecutivo": ("Resumen Ejecutivo de Facturación", "Síntesis visual de alta gerencia: Ingresos Totales, Curva Horaria, L–D, Top Películas y Sedes Líderes"),
        }
        titulo, subtitulo = titulos[vista]

        taq = self.obtener_taquilla(fecha_desde=f_desde, fecha_hasta=f_hasta, cine_id=cine_id) if vista in ("taquilla", "consolidado", "resumen_ejecutivo") else None
        car = self.obtener_carameleria(fecha_desde=f_desde, fecha_hasta=f_hasta, cine_id=cine_id) if vista in ("carameleria", "consolidado", "resumen_ejecutivo") else None
        pel = self.obtener_peliculas(fecha_desde=f_desde, fecha_hasta=f_hasta, cine_id=cine_id) if vista in ("peliculas", "consolidado", "resumen_ejecutivo") else None

        tasa_ref = (taq or car or pel).tasa_bcv  # type: ignore[union-attr]
        pdf = CinesPdfBuilder(
            title=titulo,
            subtitle=subtitulo,
            filtros=filtros_txt,
            autor=autor,
            is_landscape=True,
            extra_meta=f"Tasa BCV: Bs. {float(tasa_ref):,.4f}/USD",
        )

        # --- MODO RESUMEN EJECUTIVO VISUAL (2 PÁGINAS DE LECTURA RÁPIDA) ---
        if vista == "resumen_ejecutivo" and taq is not None and car is not None and pel is not None:
            t_ins = taq.insights
            c_ins = car.insights
            tot_con_iva_usd = _d2(t_ins.total_con_iva_usd + c_ins.total_con_iva_usd)
            tot_sin_iva_usd = _d2(t_ins.base_sin_iva_usd + c_ins.base_sin_iva_usd)
            tot_iva_usd = _d2(t_ins.iva_usd + c_ins.iva_usd)
            tot_con_iva_bs = _d2(t_ins.total_con_iva_bs + c_ins.total_con_iva_bs)
            tot_sin_iva_bs = _d2(t_ins.base_sin_iva_bs + c_ins.base_sin_iva_bs)
            sph = _d2(c_ins.total_con_iva_usd / Decimal(t_ins.volumen_total)) if t_ins.volumen_total > 0 else Decimal("0.00")

            # Página 1: KPIs Globales + Insights Clave + Panel Visual (L-D + Mix | Gráfico Horario)
            pdf.add_kpis(
                [
                    ("Ingreso Total (Con IVA USD)", _fmt_usd(tot_con_iva_usd), f"Sin IVA: {_fmt_usd(tot_sin_iva_usd)} · IVA: {_fmt_usd(tot_iva_usd)}", "primary"),
                    ("Ingreso Total (Bs. BCV)", _fmt_bs(tot_con_iva_bs), f"Base Sin IVA: {_fmt_bs(tot_sin_iva_bs)}", "secondary"),
                    ("Gasto Caramelería (SPH)", f"{_fmt_usd(sph)} / bol.", f"Taq. {_fmt_usd(t_ins.total_con_iva_usd)} · {t_ins.volumen_total:,} bol.", "success"),
                    ("Película Líder y Día Pico", pel.pelicula_lider or "Sin dato", f"{float(pel.pelicula_lider_pct):.1f}% cartelera · Pico: {t_ins.dia_pico_nombre or '—'} ({float(t_ins.dia_pico_pct):.0f}%)", "warning"),
                ]
            )

            # Insights ejecutivos rápidos
            top_sede = taq.por_tienda[0] if taq.por_tienda else None
            estelar_usd = sum(float(h.total_con_iva_usd) for h in taq.por_horario if 17 <= h.hora <= 20)
            estelar_pct = (estelar_usd / float(t_ins.total_con_iva_usd) * 100.0) if float(t_ins.total_con_iva_usd) > 0 else 0.0
            insight_txt = (
                f"El circuito facturó {_fmt_usd(tot_con_iva_usd)} Con IVA ({_fmt_usd(tot_sin_iva_usd)} Sin IVA) en {t_ins.tiendas_con_venta}/{t_ins.tiendas_totales} sedes. "
                f"La franja Estelar (17h–21h) concentra el {estelar_pct:.1f}% de taquilla con pico en {t_ins.hora_pico_label or '—'} y día más fuerte {t_ins.dia_pico_nombre or '—'} ({float(t_ins.dia_pico_pct):.1f}%)."
                + (f" Sede líder: {top_sede.sede_nombre} ({_fmt_usd(top_sede.total_con_iva_usd)}, {float(top_sede.porcentaje_participacion):.1f}%)." if top_sede else "")
            )
            pdf.add_callout("Lectura Ejecutiva Rápida", insight_txt, tone="primary")

            # 2 columnas visuales full-page: Izquierda (L-D + Mix + Franjas), Derecha (Gráfico Horario grande 11h-22h)
            gap = 5 * mm
            left_w = pdf.content_width * 0.43 - gap / 2
            right_w = pdf.content_width * 0.57 - gap / 2

            left_col = [
                Paragraph("<b>Taquilla — Distribución Semanal (L–D)</b>", pdf.s_h2),
                self._build_week_tiles_table(taq.por_dia_semana, left_w),
                Spacer(1, 9),
                build_mix_bar_drawing(
                    t_ins.total_con_iva_usd,
                    c_ins.total_con_iva_usd,
                    width=left_w,
                    height=88.0,
                    base_sin_iva_usd=tot_sin_iva_usd,
                    iva_usd=tot_iva_usd,
                ),
                Spacer(1, 9),
                build_dayparts_drawing(
                    taq.por_horario,
                    car.por_horario,
                    width=left_w,
                    height=138.0,
                ),
            ]
            right_col = [
                Paragraph("<b>Horario de Facturación — Taquilla (Hora Venezuela VET)</b>", pdf.s_h2),
                build_hourly_bar_drawing(taq.por_horario, width=right_w, height=296.0),
            ]
            visual_grid = Table([[left_col, "", right_col]], colWidths=[left_w, gap, right_w])
            visual_grid.setStyle(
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
            pdf.elements.append(visual_grid)

            # Página 2: Ranking Visual Top 6 Películas (ampliado) + Top 8 Tiendas + Top 8 Combos Caramelería
            pdf.elements.append(PageBreak())
            pdf.add_section_title("Top 6 Películas en Cartelera — Participación de Taquilla")
            pdf.elements.append(build_top_films_drawing(pel.peliculas, width=pdf.content_width, height=204.0))
            pdf.elements.append(Spacer(1, 10))

            # Consolidado de ingreso total (Taquilla + Caramelería) por tienda -> Top 8
            car_by_cine = {t.cine_id: t for t in car.por_tienda}
            tiendas_comb = []
            for t in taq.por_tienda:
                c_item = car_by_cine.get(t.cine_id)
                c_usd = c_item.total_con_iva_usd if c_item else Decimal("0.00")
                tot_s = _d2(t.total_con_iva_usd + c_usd)
                pct_s = _d2((tot_s / tot_con_iva_usd) * Decimal("100")) if tot_con_iva_usd > 0 else Decimal("0.00")
                tiendas_comb.append((t.sede_nombre, t.ciudad, t.total_con_iva_usd, c_usd, tot_s, pct_s))
            tiendas_comb.sort(key=lambda x: -x[4])

            col_l_w = pdf.content_width * 0.56 - gap / 2
            col_r_w = pdf.content_width * 0.44 - gap / 2

            # Mini-tabla izquierda: Top 8 Tiendas
            def _mini_table(headers: list[str], rows_m: list[list[str]], ratios: list[float], aligns_m: list[str], total_w: float) -> Table:
                tot_r = sum(ratios)
                cws = [total_w * (r / tot_r) for r in ratios]
                tdata = [[Paragraph(h, pdf.s_th_right if aligns_m[i] == "right" else pdf.s_th) for i, h in enumerate(headers)]]
                for row in rows_m:
                    tdata.append([Paragraph(str(val), pdf.s_cell_right if aligns_m[i] == "right" else pdf.s_cell) for i, val in enumerate(row)])
                mt = Table(tdata, colWidths=cws, repeatRows=1)
                mt.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4A1520")),
                            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
                            ("LEFTPADDING", (0, 0), (-1, -1), 5),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                            ("TOPPADDING", (0, 0), (-1, -1), 6.2),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 6.2),
                            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ]
                    )
                )
                return mt

            tbl_top_sedes = _mini_table(
                ["Top 8 Tiendas", "Taquilla ($)", "Caramelería ($)", "Total ($)", "%"],
                [
                    [f"{nom} ({ciu})", _fmt_usd(tu), _fmt_usd(cu), _fmt_usd(totu), f"{float(ps):.1f}%"]
                    for nom, ciu, tu, cu, totu, ps in tiendas_comb[:8]
                ],
                [2.1, 1.0, 1.0, 1.1, 0.55],
                ["left", "right", "right", "right", "right"],
                col_l_w,
            )

            tbl_top_prods = _mini_table(
                ["Top 8 Productos Caramelería", "Unid.", "Total ($)", "%"],
                [
                    [
                        (p.nombre[:30].rstrip() + "…") if len(p.nombre) > 31 else p.nombre,
                        f"{p.unidades:,}",
                        _fmt_usd(p.total_con_iva_usd),
                        f"{float(p.porcentaje_participacion):.1f}%",
                    ]
                    for p in car.top_productos[:8]
                ] or [["Sin ventas POS registradas", "0", "$0.00", "0.0%"]],
                [2.2, 0.7, 1.0, 0.6],
                ["left", "right", "right", "right"],
                col_r_w,
            )

            bottom_grid = Table(
                [
                    [
                        [Paragraph("<b>Top 8 Tiendas (Ingreso Total Con IVA)</b>", pdf.s_h2), tbl_top_sedes],
                        "",
                        [Paragraph("<b>Top Productos / Combos Caramelería</b>", pdf.s_h2), tbl_top_prods],
                    ]
                ],
                colWidths=[col_l_w, gap, col_r_w],
            )
            bottom_grid.setStyle(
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
            pdf.elements.append(bottom_grid)

            content = pdf.to_bytes()
            filename = f"Resumen_Ejecutivo_Facturacion_{f_desde.strftime('%Y%m%d')}_{f_hasta.strftime('%Y%m%d')}.pdf"
            return content, "application/pdf", filename

        def _render_bloque_operativo(
            nombre_bloque: str,
            data: FacturacionTaquillaResponse | FacturacionCarameleriaResponse,
            etiqueta_vol: str,
            *,
            iniciar_nueva_hoja: bool = False,
        ) -> None:
            if iniciar_nueva_hoja:
                pdf.elements.append(PageBreak())
            ins = data.insights
            idx_inicio_resumen = len(pdf.elements)
            pdf.add_section_title(f"{nombre_bloque} — Resumen Fiscal (Con IVA 16% y Sin IVA)")
            pdf.add_kpis(
                [
                    ("Total Con IVA (USD)", _fmt_usd(ins.total_con_iva_usd), f"Base Sin IVA: {_fmt_usd(ins.base_sin_iva_usd)} · IVA: {_fmt_usd(ins.iva_usd)}", "primary"),
                    ("Total Con IVA (Bs.)", _fmt_bs(ins.total_con_iva_bs), f"Base Sin IVA: {_fmt_bs(ins.base_sin_iva_bs)}", "secondary"),
                    (etiqueta_vol, f"{ins.volumen_total:,}".replace(",", "."), f"{ins.operaciones_totales:,} operaciones · Ticket prom: {_fmt_usd(ins.ticket_promedio_usd)}", "success"),
                    ("Día y Horario Pico", ins.dia_pico_nombre or "Sin dato", f"{float(ins.dia_pico_pct):.1f}% · Hora pico: {ins.hora_pico_label or '—'}", "warning"),
                ]
            )
            bloque_resumen = pdf.elements[idx_inicio_resumen:]
            pdf.elements[idx_inicio_resumen:] = [KeepTogether(bloque_resumen)]

            pdf.add_section_title(f"{nombre_bloque} — Distribución de Venta por Día de la Semana (L–D)")
            self._add_week_tiles_to_pdf(pdf, data.por_dia_semana)

            # Gráfico vectorial de Horario de Facturación (aprovechando toda la primera hoja del bloque)
            horarios_act = [h for h in data.por_horario if h.total_con_iva_usd > 0 or h.operaciones > 0]
            if horarios_act:
                idx_hor = len(pdf.elements)
                pdf.add_section_title(f"{nombre_bloque} — Facturación por Horario (Hora Venezuela VET)")
                # Si la tabla de tiendas irá en la página siguiente (>5 sedes), ampliamos el gráfico para llenar la hoja
                chart_h = 248.0 if len(data.por_tienda) > 5 else 172.0
                pdf.elements.append(
                    build_hourly_bar_drawing(data.por_horario, width=pdf.content_width, height=chart_h)
                )
                pdf.elements.append(Spacer(1, 6))
                bloque_hor = pdf.elements[idx_hor:]
                pdf.elements[idx_hor:] = [KeepTogether(bloque_hor)]

            # Tabla completa de tiendas: si tiene >5 sedes, empieza en página nueva completa para no partirse a mitad de hoja
            if len(data.por_tienda) > 5:
                pdf.elements.append(PageBreak())
            pdf.add_section_title(f"{nombre_bloque} — Facturación por Tienda ({ins.tiendas_con_venta}/{ins.tiendas_totales} sedes activas)")
            pdf.add_table(
                ["Sede", "Ciudad", etiqueta_vol, "Base Sin IVA ($)", "IVA 16% ($)", "Total Con IVA ($)", "Base Sin IVA (Bs.)", "Total Con IVA (Bs.)", "%"],
                [
                    [
                        t.sede_nombre,
                        t.ciudad,
                        f"{t.volumen:,}",
                        _fmt_usd(t.base_sin_iva_usd),
                        _fmt_usd(t.iva_usd),
                        _fmt_usd(t.total_con_iva_usd),
                        _fmt_bs(t.base_sin_iva_bs),
                        _fmt_bs(t.total_con_iva_bs),
                        f"{float(t.porcentaje_participacion):.1f}%",
                    ]
                    for t in data.por_tienda
                ],
                width_ratios=[1.7, 1.0, 0.8, 1.0, 0.9, 1.1, 1.4, 1.4, 0.6],
                aligns=["left", "left", "right", "right", "right", "right", "right", "right", "right"],
                totals_row=[
                    "TOTAL CIRCUITO",
                    f"{ins.tiendas_totales} sedes",
                    f"{ins.volumen_total:,}",
                    _fmt_usd(ins.base_sin_iva_usd),
                    _fmt_usd(ins.iva_usd),
                    _fmt_usd(ins.total_con_iva_usd),
                    _fmt_bs(ins.base_sin_iva_bs),
                    _fmt_bs(ins.total_con_iva_bs),
                    "100.0%",
                ],
            )

        ya_hay_categoria = False
        if taq is not None:
            _render_bloque_operativo("Taquilla", taq, "Boletos", iniciar_nueva_hoja=False)
            ya_hay_categoria = True

        if car is not None:
            _render_bloque_operativo("Caramelería", car, "Unidades", iniciar_nueva_hoja=ya_hay_categoria)
            ya_hay_categoria = True
            if car.top_productos:
                if len(car.top_productos) > 5:
                    pdf.elements.append(PageBreak())
                pdf.add_section_title("Caramelería — Top Productos / SKUs Facturados")
                pdf.add_table(
                    ["SKU VISTA", "Producto", "Transacciones", "Unidades", "Base Sin IVA ($)", "IVA 16% ($)", "Total Con IVA ($)", "Total Bs.", "%"],
                    [
                        [
                            p.sku,
                            p.nombre,
                            f"{p.transacciones:,}",
                            f"{p.unidades:,}",
                            _fmt_usd(p.base_sin_iva_usd),
                            _fmt_usd(p.iva_usd),
                            _fmt_usd(p.total_con_iva_usd),
                            _fmt_bs(p.total_con_iva_bs),
                            f"{float(p.porcentaje_participacion):.1f}%",
                        ]
                        for p in car.top_productos
                    ],
                    width_ratios=[1.0, 2.0, 0.9, 0.8, 1.0, 0.9, 1.1, 1.4, 0.6],
                    aligns=["left", "left", "right", "right", "right", "right", "right", "right", "right"],
                )

        if pel is not None:
            if ya_hay_categoria:
                pdf.elements.append(PageBreak())
            ins_p = pel.insights
            idx_pel_ini = len(pdf.elements)
            pdf.add_section_title("Taquilla por Película — Ranking de Cartelera")
            pdf.add_kpis(
                [
                    ("Total Con IVA (USD)", _fmt_usd(ins_p.total_con_iva_usd), f"Sin IVA: {_fmt_usd(ins_p.base_sin_iva_usd)} · IVA: {_fmt_usd(ins_p.iva_usd)}", "primary"),
                    ("Total Con IVA (Bs.)", _fmt_bs(ins_p.total_con_iva_bs), f"Sin IVA: {_fmt_bs(ins_p.base_sin_iva_bs)}", "secondary"),
                    ("Película Líder", pel.pelicula_lider or "Sin dato", f"{float(pel.pelicula_lider_pct):.1f}% de taquilla · {pel.total_peliculas} títulos", "success"),
                    ("Asistencia y Ocupación", f"{ins_p.volumen_total:,} boletos", f"{ins_p.operaciones_totales:,} funciones · {float(ins_p.ocupacion_pct):.1f}% ocupación", "warning"),
                ]
            )
            bloque_pel = pdf.elements[idx_pel_ini:]
            pdf.elements[idx_pel_ini:] = [KeepTogether(bloque_pel)]
            pdf.add_table(
                ["Película", "Formatos", "Sedes", "Funciones", "Boletos", "Ocup. %", "Sin IVA ($)", "Con IVA ($)", "Con IVA (Bs.)", "%"],
                [
                    [
                        p.pelicula_titulo,
                        ", ".join(p.formatos) or "2D",
                        str(p.sedes_count),
                        f"{p.funciones:,}",
                        f"{p.boletos_vendidos:,}",
                        f"{float(p.ocupacion_pct):.1f}%",
                        _fmt_usd(p.base_sin_iva_usd),
                        _fmt_usd(p.total_con_iva_usd),
                        _fmt_bs(p.total_con_iva_bs),
                        f"{float(p.porcentaje_participacion):.1f}%",
                    ]
                    for p in pel.peliculas
                ],
                width_ratios=[2.1, 1.0, 0.55, 0.75, 0.8, 0.7, 0.95, 1.0, 1.35, 0.6],
                aligns=["left", "left", "right", "right", "right", "right", "right", "right", "right", "right"],
                totals_row=[
                    "TOTAL CARTELERA",
                    f"{pel.total_peliculas} títulos",
                    f"{ins_p.tiendas_con_venta}",
                    f"{ins_p.operaciones_totales:,}",
                    f"{ins_p.volumen_total:,}",
                    f"{float(ins_p.ocupacion_pct):.1f}%",
                    _fmt_usd(ins_p.base_sin_iva_usd),
                    _fmt_usd(ins_p.total_con_iva_usd),
                    _fmt_bs(ins_p.total_con_iva_bs),
                    "100.0%",
                ],
            )

        content = pdf.to_bytes()
        filename = f"Facturacion_{vista}_{f_desde.strftime('%Y%m%d')}_{f_hasta.strftime('%Y%m%d')}.pdf"
        return content, "application/pdf", filename

    # ------------------------------------------------------------------
    # 5. GENERADOR IDEMPOTENTE DE SEMANA COMPLETA (L-D) PARA DEMO VISTA
    # ------------------------------------------------------------------
    def poblar_semana_demo(self) -> DemoSemanaFacturacionResponse:
        """Pobla 7 días completos (L-D) de funciones VISTA y ventas Caramelería en todas las sedes
        de forma 100% idempotente (por vista_session_id y external_id) para pruebas ejecutivas.
        """
        vista_ops = VistaOperacionesService.from_session(self.db)
        vista_ops.auto_homologar_plantilla()

        sedes = self._cines_activos(None)
        if not sedes:
            hoy = datetime.now(VET_TZ).date()
            return DemoSemanaFacturacionResponse(
                dias_generados=0,
                sedes_cubiertas=0,
                funciones_insertadas=0,
                funciones_actualizadas=0,
                ventas_carameleria_insertadas=0,
                fecha_desde=hoy - timedelta(days=6),
                fecha_hasta=hoy,
            )

        tasa_bcv, _ = self._tasa_bcv()
        hoy_vet = datetime.now(VET_TZ).date()
        f_desde = hoy_vet - timedelta(days=6)

        peliculas = [
            ("F-AVTR3", "Avatar: Fuego y Ceniza", "Infinity Vision Atmos", "SUB", Decimal("7.50"), 1.38),
            ("F-DUNE3", "Duna: Mesías", "Dolby Atmos", "SUB", Decimal("7.00"), 1.18),
            ("F-ZOO2", "Zootopia 2", "2D", "DOB", Decimal("5.50"), 1.12),
            ("F-F1MOV", "F1: La Película", "Premium", "SUB", Decimal("8.00"), 0.96),
            ("F-MI08", "Misión Imposible: Sentencia Final", "2D", "SUB", Decimal("6.00"), 0.88),
            ("F-SPDR4", "Spider-Man: Nuevo Horizonte", "3D", "DOB", Decimal("6.50"), 1.05),
        ]

        # Pesos realistas de Cines Unidos por día de la semana (Lunes Popular + Fin de Semana fuertes)
        peso_dia = {0: 1.45, 1: 0.62, 2: 0.68, 3: 0.58, 4: 0.78, 5: 1.25, 6: 1.30}
        # Horarios VET y factor de asistencia (pico tarde-noche 17:00 - 21:00)
        horarios_vet = [
            (13, 0.34),
            (15, 0.52),
            (17, 0.78),
            (19, 0.94),
            (21, 0.86),
        ]

        # Pre-cargar salas y hasta 4 productos por sede
        salas_por_cine: dict[int, list[Sala]] = defaultdict(list)
        for s in self.db.scalars(select(Sala).where(Sala.activa.is_(True)).order_by(Sala.cine_id, Sala.id)).all():
            salas_por_cine[s.cine_id].append(s)

        prods_por_cine: dict[int, list[Producto]] = defaultdict(list)
        for p in self.db.scalars(select(Producto).order_by(Producto.cine_id, Producto.precio.desc())).all():
            if p.cine_id is not None and len(prods_por_cine[p.cine_id]) < 4:
                prods_por_cine[p.cine_id].append(p)

        funciones_batch: list[FuncionVistaCreate] = []
        ventas_batch: list[RegistroVentaPOSCreate] = []

        for d_off in range(7):
            dia_actual = f_desde + timedelta(days=d_off)
            wday = dia_actual.weekday()
            f_dia = peso_dia[wday]

            for s_idx, sede in enumerate(sedes):
                # Factor de tamaño de sede (primeras sedes como Sambil/Líder/Millennium facturan más)
                peso_sede = max(0.55, 1.28 - (s_idx * 0.035))
                salas = salas_por_cine.get(sede.id, [])[:2]
                prods = prods_por_cine.get(sede.id, [])

                for h_idx, (hora_v, f_hora) in enumerate(horarios_vet):
                    dt_vet = datetime(dia_actual.year, dia_actual.month, dia_actual.day, hora_v, 15 + (s_idx % 3) * 10, tzinfo=VET_TZ)
                    dt_utc = dt_vet.astimezone(timezone.utc)

                    if salas:
                        sala = salas[h_idx % len(salas)]
                        fcode, titulo, fmt, idioma, precio_tkt, f_film = peliculas[(s_idx + d_off + h_idx) % len(peliculas)]
                        cap = sala.capacidad or 140
                        ocup_ratio = min(0.96, max(0.16, 0.42 * f_dia * f_hora * peso_sede * f_film))
                        vendidos = max(10, min(cap, int(round(cap * ocup_ratio))))
                        rec_usd = _d2(Decimal(vendidos) * precio_tkt)
                        funciones_batch.append(
                            FuncionVistaCreate(
                                vista_session_id=f"VST-WK-{sede.id}-{sala.id}-{dia_actual.isoformat()}-{hora_v}",
                                cine_id=sede.id,
                                vista_cinema_code=sede.codigo_externo,
                                sala_id=sala.id,
                                vista_screen_number=sala.vista_screen_number,
                                vista_film_code=fcode,
                                pelicula_titulo=titulo,
                                formato=fmt,
                                idioma=idioma,
                                inicio_utc=dt_utc,
                                fin_utc=dt_utc + timedelta(hours=2, minutes=10),
                                capacidad_sala=cap,
                                boletos_vendidos=vendidos,
                                recaudacion_usd=rec_usd,
                                recaudacion_bs=_d2(rec_usd * tasa_bcv),
                                estado="programada",
                            )
                        )

                    # Ventas POS de Caramelería en el mismo bloque horario
                    if prods:
                        prod = prods[(d_off + h_idx) % len(prods)]
                        qty_v = max(1, int(round(3.5 * f_dia * f_hora * peso_sede)))
                        monto_v = _d2(Decimal(qty_v) * prod.precio)
                        ventas_batch.append(
                            RegistroVentaPOSCreate(
                                external_id=f"VST-POS-WK-{sede.id}-{dia_actual.isoformat()}-{hora_v}",
                                fecha=dt_utc,
                                monto=monto_v,
                                producto_sku=prod.vista_item_code or prod.nombre,
                                cine_id=sede.id,
                                cantidad=qty_v,
                                moneda="USD",
                                tasa_bcv_aplicada=tasa_bcv if tasa_bcv > 0 else None,
                                tipo_transaccion="venta",
                                vista_order_id=f"FAC-{sede.codigo_externo or sede.id}-{dia_actual.strftime('%m%d')}-{hora_v}",
                            )
                        )

        res_func = vista_ops.ingestar_funciones(IngestaFuncionesRequest(funciones_batch))
        res_pos = IngestaPOSService.from_session(self.db).procesar_ingesta(IngestaPOSRequest(ventas_batch))

        return DemoSemanaFacturacionResponse(
            dias_generados=7,
            sedes_cubiertas=len(sedes),
            funciones_insertadas=res_func.insertadas,
            funciones_actualizadas=res_func.actualizadas,
            ventas_carameleria_insertadas=res_pos.insertados,
            fecha_desde=f_desde,
            fecha_hasta=f_desde + timedelta(days=6),
        )
