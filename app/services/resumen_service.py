from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.cache import catalog_cache, dashboard_cache
from app.models.checklist import ChecklistAuditoria
from app.models.enums import EstadoIncidencia
from app.models.eventos import EventoB2B
from app.models.inventario import Producto
from app.models.mermas import CierreTeoricoReal
from app.models.operaciones import Cine, Incidencia, Sala
from app.models.pos import FuncionVista, RegistroVentaPOS
from app.schemas.facturacion import FacturacionDiaSemanaItem, FacturacionHorarioItem
from app.schemas.resumen import (
    ResumenDashboardResponse,
    ResumenKpis,
    ResumenRankingComplejo,
    ResumenRankingFormato,
    ResumenRankingMerma,
    ResumenRankingPelicula,
)
from app.services.bcv_service import get_tasa_bcv_from_db

VET_TZ = timezone(timedelta(hours=-4))
Q2 = Decimal("0.01")
IVA_DIV = Decimal("1.16")

DIAS_ES: tuple[tuple[str, str], ...] = (
    ("L", "Lunes"),
    ("M", "Martes"),
    ("M", "Miércoles"),
    ("J", "Jueves"),
    ("V", "Viernes"),
    ("S", "Sábado"),
    ("D", "Domingo"),
)


def _d2(val: Any) -> Decimal:
    return Decimal(str(val or 0)).quantize(Q2, rounding=ROUND_HALF_UP)


def _base_sin_iva(total_con_iva: Decimal) -> Decimal:
    if total_con_iva <= 0:
        return Decimal("0.00")
    return _d2(total_con_iva / IVA_DIV)


def _fmt_hora_corta(h: int) -> str:
    if h == 0:
        return "12a"
    if h < 12:
        return f"{h}a"
    if h == 12:
        return "12p"
    return f"{h - 12}p"


def _rango_vet_utc(fecha_desde: date, fecha_hasta: date) -> tuple[datetime, datetime]:
    ini = datetime.combine(fecha_desde, time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
    fin = datetime.combine(fecha_hasta + timedelta(days=1), time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
    return ini, fin


def _build_dias(buckets: dict[int, dict[str, Any]], total_usd: Decimal) -> list[FacturacionDiaSemanaItem]:
    max_usd = max((buckets[i]["usd"] for i in range(7)), default=Decimal("0.00"))
    items: list[FacturacionDiaSemanaItem] = []
    for idx, (letra, nombre) in enumerate(DIAS_ES):
        b = buckets[idx]
        tot_u = _d2(b["usd"])
        pct = _d2((tot_u / total_usd) * Decimal("100")) if total_usd > 0 else Decimal("0.00")
        items.append(
            FacturacionDiaSemanaItem(
                dia_idx=idx,
                letra=letra,
                nombre=nombre,
                porcentaje=pct,
                total_con_iva_usd=tot_u,
                base_sin_iva_usd=_base_sin_iva(tot_u),
                total_con_iva_bs=_d2(b["bs"]),
                volumen=int(b["vol"]),
                es_pico=(max_usd > 0 and b["usd"] == max_usd),
            )
        )
    return items


def _build_horarios(buckets: dict[int, dict[str, Any]], total_usd: Decimal) -> list[FacturacionHorarioItem]:
    horas_activas = {h for h, v in buckets.items() if v["usd"] > 0 or v["ops"] > 0}
    horas_rango = sorted(set(range(11, 24)) | horas_activas)
    max_usd = max((buckets[h]["usd"] for h in horas_rango), default=Decimal("0.00"))
    items: list[FacturacionHorarioItem] = []
    for h in horas_rango:
        b = buckets[h]
        tot_u = _d2(b["usd"])
        pct = _d2((tot_u / total_usd) * Decimal("100")) if total_usd > 0 else Decimal("0.00")
        items.append(
            FacturacionHorarioItem(
                hora=h,
                etiqueta=f"{h:02d}:00 - {h:02d}:59",
                etiqueta_corta=_fmt_hora_corta(h),
                total_con_iva_usd=tot_u,
                base_sin_iva_usd=_base_sin_iva(tot_u),
                total_con_iva_bs=_d2(b["bs"]),
                volumen=int(b["vol"]),
                operaciones=int(b["ops"]),
                porcentaje=pct,
                es_pico=(max_usd > 0 and b["usd"] == max_usd),
            )
        )
    return items


class ResumenService:
    """Servicio consolidado 100% SQL GROUP BY para /v1/resumen/dashboard (reemplaza 10 requests)."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def _cines_map(self) -> dict[int, tuple[str, str, bool]]:
        def _load() -> dict[int, tuple[str, str, bool]]:
            rows = self.db.execute(select(Cine.id, Cine.nombre, Cine.ciudad, Cine.activo)).all()
            return {int(r.id): (str(r.nombre), str(r.ciudad), bool(r.activo)) for r in rows}

        return catalog_cache.get_or_set("cines_map", 300.0, _load)

    def obtener_dashboard(
        self,
        *,
        fecha_desde: date,
        fecha_hasta: date,
        cine_id: int | None,
        can_fact: bool,
        can_cartelera: bool,
        can_checklists: bool,
        can_eventos: bool,
        can_mermas: bool,
        can_productos: bool,
        can_incidencias: bool,
    ) -> ResumenDashboardResponse:
        cache_key = (
            f"resumen:{fecha_desde}:{fecha_hasta}:{cine_id}:"
            f"{int(can_fact)}{int(can_cartelera)}{int(can_checklists)}"
            f"{int(can_eventos)}{int(can_mermas)}{int(can_productos)}{int(can_incidencias)}"
        )
        cached = dashboard_cache.get(cache_key)
        if cached is not None:
            return cached

        start_utc, end_utc = _rango_vet_utc(fecha_desde, fecha_hasta)
        hoy_vet = datetime.now(VET_TZ).date()
        hoy_ini_utc, hoy_fin_utc = _rango_vet_utc(hoy_vet, hoy_vet)

        bcv = get_tasa_bcv_from_db(self.db)
        tasa_bcv = _d2(bcv.tasa_usd) if bcv and bcv.tasa_usd and bcv.tasa_usd > 0 else Decimal("1.00")
        cines_map = self._cines_map()
        sedes_activas = sum(1 for _, _, act in cines_map.values() if act)

        # 1. Salas e incidencias abiertas (COUNT directo SQL)
        salas_q = select(func.count(Sala.id)).where(Sala.activa.is_(True))
        if cine_id is not None:
            salas_q = salas_q.where(Sala.cine_id == cine_id)
        salas_totales = int(self.db.scalar(salas_q) or 0)

        incidencias_abiertas = 0
        salas_afectadas = 0
        if can_incidencias:
            inc_q = select(
                func.count(Incidencia.id),
                func.count(func.distinct(Incidencia.sala_id)),
            ).join(Sala, Sala.id == Incidencia.sala_id).where(
                Incidencia.estado == EstadoIncidencia.ABIERTA
            )
            if cine_id is not None:
                inc_q = inc_q.where(Sala.cine_id == cine_id)
            row_inc = self.db.execute(inc_q).first()
            if row_inc:
                incidencias_abiertas = int(row_inc[0] or 0)
                salas_afectadas = int(row_inc[1] or 0)
        salas_operativas = max(0, salas_totales - salas_afectadas)

        # 2. Productos bajo stock (COUNT directo SQL)
        bajo_stock_count = 0
        if can_productos:
            prod_q = select(func.count(Producto.id)).where(
                Producto.stock_actual <= Producto.stock_minimo
            )
            if cine_id is not None:
                prod_q = prod_q.where(Producto.cine_id == cine_id)
            bajo_stock_count = int(self.db.scalar(prod_q) or 0)

        # 3. Funciones hoy (COUNT directo SQL)
        funciones_hoy = 0
        if can_cartelera:
            fh_q = select(func.count(FuncionVista.id)).where(
                FuncionVista.inicio_utc >= hoy_ini_utc,
                FuncionVista.inicio_utc < hoy_fin_utc,
                FuncionVista.estado != "cancelada",
            )
            if cine_id is not None:
                fh_q = fh_q.where(FuncionVista.cine_id == cine_id)
            funciones_hoy = int(self.db.scalar(fh_q) or 0)

        # 4. Taquilla + Cartelera (agregaciones SQL GROUP BY en PostgreSQL)
        taquilla_usd = Decimal("0.00")
        boletos_totales = 0
        capacidad_total = 0
        horarios_taquilla: list[FacturacionHorarioItem] = []
        dias_taquilla: list[FacturacionDiaSemanaItem] = []
        ranking_formatos: list[ResumenRankingFormato] = []
        ranking_peliculas: list[ResumenRankingPelicula] = []
        taq_por_cine: dict[int, tuple[Decimal, int, int]] = {}

        if can_fact or can_cartelera:
            fv_filters = [
                FuncionVista.inicio_utc >= start_utc,
                FuncionVista.inicio_utc < end_utc,
                FuncionVista.estado != "cancelada",
            ]
            if cine_id is not None:
                fv_filters.append(FuncionVista.cine_id == cine_id)

            bs_expr = case(
                (FuncionVista.recaudacion_bs > 0, FuncionVista.recaudacion_bs),
                else_=FuncionVista.recaudacion_usd * tasa_bcv,
            )

            # 4a. Por cine (también entrega totales globales sin query extra)
            rows_cine = self.db.execute(
                select(
                    FuncionVista.cine_id,
                    func.coalesce(func.sum(FuncionVista.recaudacion_usd), 0).label("usd"),
                    func.coalesce(func.sum(FuncionVista.boletos_vendidos), 0).label("bol"),
                    func.coalesce(func.sum(FuncionVista.capacidad_sala), 0).label("cap"),
                )
                .where(*fv_filters)
                .group_by(FuncionVista.cine_id)
            ).all()
            for r in rows_cine:
                u = _d2(r.usd)
                b = int(r.bol or 0)
                c = int(r.cap or 0)
                taq_por_cine[int(r.cine_id)] = (u, b, c)
                taquilla_usd += u
                boletos_totales += b
                capacidad_total += c

            if can_fact:
                # 4b. Por hora VET
                vet_dt = func.timezone("America/Caracas", FuncionVista.inicio_utc)
                h_col = func.extract("hour", vet_dt).label("hora")
                rows_h = self.db.execute(
                    select(
                        h_col,
                        func.coalesce(func.sum(FuncionVista.recaudacion_usd), 0).label("usd"),
                        func.coalesce(func.sum(bs_expr), 0).label("bs"),
                        func.coalesce(func.sum(FuncionVista.boletos_vendidos), 0).label("vol"),
                        func.count(FuncionVista.id).label("ops"),
                    )
                    .where(*fv_filters)
                    .group_by(h_col)
                ).all()
                h_buckets: dict[int, dict[str, Any]] = defaultdict(
                    lambda: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0, "ops": 0}
                )
                for r in rows_h:
                    hh = int(r.hora)
                    h_buckets[hh] = {
                        "usd": _d2(r.usd),
                        "bs": _d2(r.bs),
                        "vol": int(r.vol or 0),
                        "ops": int(r.ops or 0),
                    }
                horarios_taquilla = _build_horarios(h_buckets, taquilla_usd)

                # 4c. Por día de semana L–D (ISODOW 1..7 -> 0..6)
                d_col = func.extract("isodow", vet_dt).label("isodow")
                rows_d = self.db.execute(
                    select(
                        d_col,
                        func.coalesce(func.sum(FuncionVista.recaudacion_usd), 0).label("usd"),
                        func.coalesce(func.sum(bs_expr), 0).label("bs"),
                        func.coalesce(func.sum(FuncionVista.boletos_vendidos), 0).label("vol"),
                    )
                    .where(*fv_filters)
                    .group_by(d_col)
                ).all()
                d_buckets: dict[int, dict[str, Any]] = {
                    i: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0} for i in range(7)
                }
                for r in rows_d:
                    idx = max(0, min(6, int(r.isodow) - 1))
                    d_buckets[idx] = {
                        "usd": _d2(r.usd),
                        "bs": _d2(r.bs),
                        "vol": int(r.vol or 0),
                    }
                dias_taquilla = _build_dias(d_buckets, taquilla_usd)

            if can_cartelera:
                # 4d. Por formato oficial VE
                fmt_col = func.coalesce(func.nullif(func.trim(FuncionVista.formato), ""), "2D").label("fmt")
                rows_fmt = self.db.execute(
                    select(
                        fmt_col,
                        func.count(FuncionVista.id).label("func_cnt"),
                        func.coalesce(func.sum(FuncionVista.boletos_vendidos), 0).label("bol"),
                        func.coalesce(func.sum(FuncionVista.capacidad_sala), 0).label("cap"),
                        func.coalesce(func.sum(FuncionVista.recaudacion_usd), 0).label("usd"),
                    )
                    .where(*fv_filters)
                    .group_by(fmt_col)
                    .order_by(func.sum(FuncionVista.recaudacion_usd).desc())
                ).all()
                for r in rows_fmt:
                    u = _d2(r.usd)
                    b = int(r.bol or 0)
                    c = int(r.cap or 0)
                    ranking_formatos.append(
                        ResumenRankingFormato(
                            formato=str(r.fmt),
                            funciones=int(r.func_cnt or 0),
                            boletos_vendidos=b,
                            ocupacion_pct=_d2((Decimal(b) / Decimal(c)) * 100) if c > 0 else Decimal("0.00"),
                            recaudacion_usd=u,
                            ticket_promedio_usd=_d2(u / Decimal(b)) if b > 0 else Decimal("0.00"),
                            revpas_usd=_d2(u / Decimal(c)) if c > 0 else Decimal("0.00"),
                        )
                    )

                # 4e. Top 6 Películas
                rows_pel = self.db.execute(
                    select(
                        func.trim(FuncionVista.pelicula_titulo).label("titulo"),
                        func.array_agg(func.distinct(func.coalesce(FuncionVista.formato, "2D"))).label("fmts"),
                        func.count(FuncionVista.id).label("func_cnt"),
                        func.coalesce(func.sum(FuncionVista.boletos_vendidos), 0).label("bol"),
                        func.coalesce(func.sum(FuncionVista.capacidad_sala), 0).label("cap"),
                        func.coalesce(func.sum(FuncionVista.recaudacion_usd), 0).label("usd"),
                    )
                    .where(*fv_filters)
                    .group_by(func.trim(FuncionVista.pelicula_titulo))
                    .order_by(func.sum(FuncionVista.recaudacion_usd).desc())
                    .limit(6)
                ).all()
                for r in rows_pel:
                    b = int(r.bol or 0)
                    c = int(r.cap or 0)
                    ranking_peliculas.append(
                        ResumenRankingPelicula(
                            pelicula_titulo=str(r.titulo),
                            formatos=sorted([str(x) for x in (r.fmts or []) if x]),
                            funciones=int(r.func_cnt or 0),
                            boletos_vendidos=b,
                            ocupacion_pct=_d2((Decimal(b) / Decimal(c)) * 100) if c > 0 else Decimal("0.00"),
                            recaudacion_usd=_d2(r.usd),
                        )
                    )

        # 5. Caramelería (RegistroVentaPOS — 100% SQL GROUP BY)
        barra_usd = Decimal("0.00")
        horarios_barra: list[FacturacionHorarioItem] = []
        dias_barra: list[FacturacionDiaSemanaItem] = []
        barra_por_cine: dict[int, Decimal] = {}

        if can_fact:
            pos_filters = [
                RegistroVentaPOS.fecha >= start_utc,
                RegistroVentaPOS.fecha < end_utc,
                RegistroVentaPOS.tipo_transaccion == "venta",
            ]
            if cine_id is not None:
                pos_filters.append(RegistroVentaPOS.cine_id == cine_id)

            bs_pos_expr = RegistroVentaPOS.monto * func.coalesce(
                func.nullif(RegistroVentaPOS.tasa_bcv_aplicada, 0), tasa_bcv
            )

            rows_pc = self.db.execute(
                select(
                    RegistroVentaPOS.cine_id,
                    func.coalesce(func.sum(RegistroVentaPOS.monto), 0).label("usd"),
                )
                .where(*pos_filters)
                .group_by(RegistroVentaPOS.cine_id)
            ).all()
            for r in rows_pc:
                u = _d2(r.usd)
                barra_por_cine[int(r.cine_id)] = u
                barra_usd += u

            vet_pos = func.timezone("America/Caracas", RegistroVentaPOS.fecha)
            ph_col = func.extract("hour", vet_pos).label("hora")
            rows_ph = self.db.execute(
                select(
                    ph_col,
                    func.coalesce(func.sum(RegistroVentaPOS.monto), 0).label("usd"),
                    func.coalesce(func.sum(bs_pos_expr), 0).label("bs"),
                    func.coalesce(func.sum(RegistroVentaPOS.cantidad), 0).label("vol"),
                    func.count(RegistroVentaPOS.id).label("ops"),
                )
                .where(*pos_filters)
                .group_by(ph_col)
            ).all()
            ph_buckets: dict[int, dict[str, Any]] = defaultdict(
                lambda: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0, "ops": 0}
            )
            for r in rows_ph:
                ph_buckets[int(r.hora)] = {
                    "usd": _d2(r.usd),
                    "bs": _d2(r.bs),
                    "vol": int(r.vol or 0),
                    "ops": int(r.ops or 0),
                }
            horarios_barra = _build_horarios(ph_buckets, barra_usd)

            pd_col = func.extract("isodow", vet_pos).label("isodow")
            rows_pd = self.db.execute(
                select(
                    pd_col,
                    func.coalesce(func.sum(RegistroVentaPOS.monto), 0).label("usd"),
                    func.coalesce(func.sum(bs_pos_expr), 0).label("bs"),
                    func.coalesce(func.sum(RegistroVentaPOS.cantidad), 0).label("vol"),
                )
                .where(*pos_filters)
                .group_by(pd_col)
            ).all()
            pd_buckets: dict[int, dict[str, Any]] = {
                i: {"usd": Decimal("0.00"), "bs": Decimal("0.00"), "vol": 0} for i in range(7)
            }
            for r in rows_pd:
                idx = max(0, min(6, int(r.isodow) - 1))
                pd_buckets[idx] = {
                    "usd": _d2(r.usd),
                    "bs": _d2(r.bs),
                    "vol": int(r.vol or 0),
                }
            dias_barra = _build_dias(pd_buckets, barra_usd)

        # 6. Top 8 Complejos combinados
        ventas_totales_usd = _d2(taquilla_usd + barra_usd)
        cine_ids_union = set(taq_por_cine.keys()) | set(barra_por_cine.keys())
        ranking_complejos: list[ResumenRankingComplejo] = []
        for cid in cine_ids_union:
            t_usd, t_bol, t_cap = taq_por_cine.get(cid, (Decimal("0.00"), 0, 0))
            b_usd = barra_por_cine.get(cid, Decimal("0.00"))
            tot = _d2(t_usd + b_usd)
            nombre, ciudad, _ = cines_map.get(cid, (f"Sede #{cid}", "", True))
            ranking_complejos.append(
                ResumenRankingComplejo(
                    cine_id=cid,
                    nombre=nombre,
                    ciudad=ciudad,
                    total_usd=tot,
                    taquilla_usd=t_usd,
                    barra_usd=b_usd,
                    boletos=t_bol,
                    ocupacion_pct=_d2((Decimal(t_bol) / Decimal(t_cap)) * 100) if t_cap > 0 else Decimal("0.00"),
                    share_pct=_d2((tot / ventas_totales_usd) * 100) if ventas_totales_usd > 0 else Decimal("0.00"),
                )
            )
        ranking_complejos.sort(key=lambda x: (-x.total_usd, x.nombre))
        ranking_complejos = ranking_complejos[:8]

        # 7. Checklists (AVG directo SQL)
        checklists_score_pct: Decimal | None = None
        if can_checklists:
            chk_q = select(func.avg(ChecklistAuditoria.score_cumplimiento)).where(
                ChecklistAuditoria.fecha_operativa >= fecha_desde,
                ChecklistAuditoria.fecha_operativa <= fecha_hasta,
            )
            if cine_id is not None:
                chk_q = chk_q.where(ChecklistAuditoria.cine_id == cine_id)
            avg_chk = self.db.scalar(chk_q)
            if avg_chk is not None:
                checklists_score_pct = _d2(avg_chk)

        # 8. Eventos B2B confirmados (COUNT + SUM directo SQL)
        eventos_confirmados = 0
        eventos_confirmados_usd = Decimal("0.00")
        if can_eventos:
            ev_q = select(
                func.count(EventoB2B.id),
                func.coalesce(func.sum(EventoB2B.total_con_iva_usd), 0),
            ).where(
                EventoB2B.fecha_evento >= fecha_desde,
                EventoB2B.fecha_evento <= fecha_hasta,
                EventoB2B.estado.in_(("confirmado", "ejecutado")),
            )
            if cine_id is not None:
                ev_q = ev_q.where(EventoB2B.cine_id == cine_id)
            row_ev = self.db.execute(ev_q).first()
            if row_ev:
                eventos_confirmados = int(row_ev[0] or 0)
                eventos_confirmados_usd = _d2(row_ev[1] or 0)

        # 9. Top 6 Sedes con mayor variación de merma (GROUP BY directo SQL)
        ranking_mermas: list[ResumenRankingMerma] = []
        if can_mermas:
            mer_filters = [
                CierreTeoricoReal.fecha_corte >= fecha_desde,
                CierreTeoricoReal.fecha_corte <= fecha_hasta,
            ]
            if cine_id is not None:
                mer_filters.append(CierreTeoricoReal.cine_id == cine_id)

            rows_mer = self.db.execute(
                select(
                    CierreTeoricoReal.cine_id,
                    func.coalesce(func.sum(CierreTeoricoReal.consumo_teorico_usd), 0).label("teo"),
                    func.coalesce(func.sum(CierreTeoricoReal.variacion_usd), 0).label("var_usd"),
                )
                .where(*mer_filters)
                .group_by(CierreTeoricoReal.cine_id)
            ).all()
            for r in rows_mer:
                cid = int(r.cine_id)
                teo = Decimal(str(r.teo or 0))
                var_u = _d2(r.var_usd)
                var_p = _d2((var_u / teo) * 100) if teo > 0 else Decimal("0.00")
                semaforo = "critico" if var_p >= Decimal("5.00") else ("alerta" if var_p >= Decimal("3.00") else "optimo")
                nombre, ciudad, _ = cines_map.get(cid, (f"Sede #{cid}", "", True))
                ranking_mermas.append(
                    ResumenRankingMerma(
                        cine_id=cid,
                        sede_nombre=nombre,
                        ciudad=ciudad,
                        variacion_pct=var_p,
                        variacion_usd=var_u,
                        estado_semaforo=semaforo,
                    )
                )
            ranking_mermas.sort(key=lambda x: (-x.variacion_pct, x.sede_nombre))
            ranking_mermas = ranking_mermas[:6]

        ocupacion_promedio_pct = (
            _d2((Decimal(boletos_totales) / Decimal(capacidad_total)) * 100)
            if capacidad_total > 0
            else Decimal("0.00")
        )

        resp = ResumenDashboardResponse(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            tasa_bcv=tasa_bcv,
            kpis=ResumenKpis(
                ventas_totales_usd=ventas_totales_usd,
                taquilla_usd=taquilla_usd,
                barra_usd=barra_usd,
                boletos_vendidos=boletos_totales,
                ocupacion_promedio_pct=ocupacion_promedio_pct,
                funciones_hoy=funciones_hoy,
                pelicula_lider=ranking_peliculas[0].pelicula_titulo if ranking_peliculas else None,
                salas_totales=salas_totales,
                salas_operativas=salas_operativas,
                incidencias_abiertas=incidencias_abiertas,
                bajo_stock_count=bajo_stock_count,
                checklists_score_pct=checklists_score_pct,
                eventos_confirmados=eventos_confirmados,
                eventos_confirmados_usd=eventos_confirmados_usd,
                sedes_activas=sedes_activas,
            ),
            horarios_taquilla=horarios_taquilla,
            horarios_barra=horarios_barra,
            dias_taquilla=dias_taquilla,
            dias_barra=dias_barra,
            ranking_complejos=ranking_complejos,
            ranking_peliculas=ranking_peliculas,
            ranking_formatos=ranking_formatos,
            ranking_mermas=ranking_mermas,
        )
        dashboard_cache.set(cache_key, resp, ttl_seconds=30.0)
        return resp
