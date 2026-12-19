"""
Generador del Reporte Ejecutivo Diario (06:00 AM VET) en PDF vectorial — Cines Unidos.
Consolida en un único informe ejecutivo:
  1. Tasa oficial BCV del día (USD y EUR) y verificación del cron de la 01:00 AM.
  2. Valorización ERP del circuito (Sedes + Inventario en Tránsito = Total Empresa).
  3. Desglose por sede (Depósito Principal, Barra Caramelería, Cuarto Frío y valorización).
  4. Despachos activos en tránsito (TRN-CIRCUITO) con horas en ruta y alertas >24h / >48h.
  5. Alertas críticas de Caramelería (agotados y bajo mínimo).
  6. Incidencias abiertas / en proceso y órdenes de mantenimiento activas.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.enums import EstadoOrdenTrabajo, TipoAlmacen, TipoOperacionInventario
from app.models.finanzas import CronEjecucionLog
from app.models.inventario import Almacen, DocumentoInventario, Producto, StockAlmacen
from app.models.mantenimiento import Activo, OrdenDeTrabajo
from app.models.operaciones import Cine, Incidencia, Sala
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.facturacion_service import FacturacionService
from app.services.inventario_erp_service import InventarioERPService
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))


def _fmt_usd(val: Decimal | float | int | None) -> str:
    n = float(val or 0)
    return f"${n:,.2f}"


def _fmt_bs(val: Decimal | float | int | None) -> str:
    n = float(val or 0)
    s = f"{n:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {s}"


def _fmt_int(val: int | None) -> str:
    return f"{int(val or 0):,}".replace(",", ".")


@dataclass
class ReporteEjecutivoDiarioBundle:
    fecha_corte_str: str
    fecha_iso: str
    pdf_filename: str
    pdf_bytes: bytes
    bcv_line: str
    kpis_email: list[tuple[str, str, str]]
    highlights: list[str]
    metricas: dict[str, Any]
    extra_attachments: list[tuple[str, bytes]] = field(default_factory=list)
    facturacion_resumen: dict[str, Any] | None = None


def build_reporte_ejecutivo_diario(
    db: Session,
    *,
    autor: str = "Cines Unidos · Automatización 06:00 AM VET",
    incluir_todos_pdfs_facturacion: bool = False,
) -> ReporteEjecutivoDiarioBundle:
    """Genera el PDF ejecutivo diario y el resumen estructurado para correo electrónico."""
    now_ve = datetime.now(TZ_VE)
    fecha_iso = now_ve.strftime("%Y-%m-%d")
    fecha_corte_str = now_ve.strftime("%d/%m/%Y %H:%M VET")

    # 1. Tasa BCV + estado de verificación del cron de la 1:00 AM
    bcv_snap = get_tasa_bcv_from_db(db, force_refresh=False)
    tasa_usd = Decimal(str(bcv_snap.tasa_usd))
    tasa_eur = Decimal(str(bcv_snap.tasa_eur)) if bcv_snap.tasa_eur else None

    cron_bcv_hoy = (
        db.execute(
            select(CronEjecucionLog)
            .where(
                CronEjecucionLog.job_name == "bcv_1am",
                CronEjecucionLog.fecha_operativa == now_ve.date(),
                CronEjecucionLog.verificado.is_(True),
            )
            .order_by(CronEjecucionLog.id.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    verif_label = "Verificado 01:00 AM ✓" if cron_bcv_hoy else "Tasa vigente en BD"
    eur_txt = f" · EUR: Bs. {float(tasa_eur):,.4f}" if tasa_eur else ""
    bcv_line = f"BCV Oficial ({bcv_snap.fecha}): USD Bs. {float(tasa_usd):,.4f}{eur_txt} · {verif_label}"

    # 2. Resumen valorizado ERP (Sedes + Tránsito = Total Empresa)
    erp_service = InventarioERPService(db)
    resumen = erp_service.obtener_resumen_erp(cine_id=None)
    auditoria_trn = erp_service.obtener_auditoria_transito()

    # 3. Consolidado de stock físico por sede (Depósito / Caramelería / Cuarto Frío)
    sedes = list(db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.nombre.asc())).scalars().all())
    almacenes_fisicos = erp_service.listar_almacenes(
        incluir_virtuales=False,
        incluir_transito=False,
        solo_activos=True,
    )
    sede_agg: dict[int, dict[str, Any]] = {
        s.id: {
            "nombre": s.nombre,
            "ciudad": s.ciudad,
            "dep": 0,
            "car": 0,
            "fri": 0,
            "total_u": 0,
            "valor_usd": Decimal("0.00"),
            "valor_bs": Decimal("0.00"),
        }
        for s in sedes
    }
    for alm in almacenes_fisicos:
        if alm.cine_id not in sede_agg:
            continue
        row = sede_agg[alm.cine_id]
        if alm.tipo == TipoAlmacen.DEPOSITO:
            row["dep"] += alm.total_unidades
        elif alm.tipo == TipoAlmacen.CARAMELERIA:
            row["car"] += alm.total_unidades
        elif alm.tipo == TipoAlmacen.CUARTO_FRIO:
            row["fri"] += alm.total_unidades
        row["total_u"] += alm.total_unidades
        row["valor_usd"] += alm.valor_usd
        row["valor_bs"] += alm.valor_bs

    # 4. Alertas críticas de Caramelería (agotados y bajo mínimo)
    productos_criticos = list(
        db.execute(
            select(Producto)
            .options(joinedload(Producto.cine))
            .where(Producto.stock_actual <= Producto.stock_minimo)
            .order_by(Producto.stock_actual.asc(), Producto.nombre.asc())
        )
        .scalars()
        .all()
    )
    total_agotados = sum(1 for p in productos_criticos if p.stock_actual == 0)
    total_bajo_min = sum(1 for p in productos_criticos if p.stock_actual > 0)

    # 5. Operación Técnica: Incidencias abiertas / en proceso y Órdenes activas
    incidencias_abiertas = list(
        db.execute(
            select(Incidencia)
            .options(joinedload(Incidencia.sala).joinedload(Sala.cine))
            .where(Incidencia.estado != "cerrada")
            .order_by(Incidencia.created_at.desc())
        )
        .scalars()
        .all()
    )
    incidencias_criticas = sum(
        1 for inc in incidencias_abiertas if (inc.prioridad or "").lower() in ("alta", "critica")
    )

    ordenes_activas = list(
        db.execute(
            select(OrdenDeTrabajo)
            .options(
                joinedload(OrdenDeTrabajo.activo).joinedload(Activo.sala).joinedload(Sala.cine),
                joinedload(OrdenDeTrabajo.tecnico),
            )
            .where(
                OrdenDeTrabajo.estado.in_(
                    [EstadoOrdenTrabajo.PENDIENTE, EstadoOrdenTrabajo.ASIGNADA, EstadoOrdenTrabajo.EN_PROCESO]
                )
            )
            .order_by(OrdenDeTrabajo.fecha_programada.asc())
        )
        .scalars()
        .all()
    )

    # 6. Movimientos / Documentos ERP registrados en las últimas 24 horas (incluye cierre 11:00 PM)
    desde_24h = datetime.now(timezone.utc) - timedelta(hours=24)
    docs_24h = list(
        db.execute(
            select(DocumentoInventario)
            .options(
                joinedload(DocumentoInventario.almacen_origen),
                joinedload(DocumentoInventario.almacen_destino),
            )
            .where(DocumentoInventario.created_at >= desde_24h)
            .order_by(DocumentoInventario.created_at.desc(), DocumentoInventario.id.desc())
        )
        .scalars()
        .all()
    )
    conteo_ops_24h: dict[str, int] = {}
    unidades_movidas_24h = 0
    valor_movido_24h = Decimal("0.00")
    for d in docs_24h:
        k = d.tipo_operacion.value
        conteo_ops_24h[k] = conteo_ops_24h.get(k, 0) + 1
        unidades_movidas_24h += int(d.total_unidades or 0)
        valor_movido_24h += Decimal(str(d.valor_total_usd or 0))

    TIPO_DOC_ETIQUETA = {
        TipoOperacionInventario.RECEPCION: "101 · Recepción",
        TipoOperacionInventario.TRASLADO_INTERNO: "311 · Surtido Interno",
        TipoOperacionInventario.TRANSFERENCIA_SEDE: "303 · Transferencia Sede",
        TipoOperacionInventario.SALIDA_POS: "261 · Salida POS",
        TipoOperacionInventario.CONSUMO_INTERNO: "201 · Consumo Interno",
        TipoOperacionInventario.MERMA: "551 · Merma",
        TipoOperacionInventario.AJUSTE_FISICO: "701/702 · Ajuste Físico",
        TipoOperacionInventario.REVERSO: "102 · Reverso",
    }

    # --- Construcción del PDF vectorial con CinesPdfBuilder (Cines Unidos) ---
    pdf = CinesPdfBuilder(
        title="Reporte Ejecutivo Diario — Circuito Cines Unidos",
        subtitle="Corte Operativo 06:00 AM VET · Inventario ERP, Tránsito, Caramelería y Salas",
        filtros=f"Todas las sedes activas ({len(sedes)})",
        autor=autor,
        extra_meta=bcv_line,
        is_landscape=True,
    )

    # KPIs principales (5 tarjetas)
    pdf.add_kpis(
        [
            (
                "Total Empresa (ERP)",
                _fmt_usd(resumen.valor_total_empresa_usd),
                f"{_fmt_int(resumen.total_unidades_empresa)} u. · {_fmt_bs(resumen.valor_total_empresa_bs)}",
                "primary",
            ),
            (
                "Disponible en Sedes",
                _fmt_usd(resumen.valor_sedes_usd),
                f"{_fmt_int(resumen.total_unidades_sedes)} u. en {len(sedes)} sedes",
                "secondary",
            ),
            (
                "Inventario en Tránsito",
                _fmt_usd(resumen.valor_transito_usd),
                f"{_fmt_int(resumen.total_unidades_transito)} u. · {resumen.documentos_en_transito} despacho(s)",
                "warning" if resumen.total_unidades_transito > 0 else "success",
            ),
            (
                "Caramelería Crítica",
                f"{len(productos_criticos)} SKUs",
                f"{total_agotados} agotados · {total_bajo_min} bajo mínimo",
                "danger" if total_agotados > 0 else ("warning" if total_bajo_min > 0 else "success"),
            ),
            (
                "Operación Salas / CMMS",
                f"{len(incidencias_abiertas)} inc. / {len(ordenes_activas)} OT",
                f"{incidencias_criticas} incidencia(s) alta/crítica",
                "danger" if incidencias_criticas > 0 else "success",
            ),
        ]
    )

    # Callout de integridad contable y alertas
    if not auditoria_trn.cuadrado:
        pdf.add_callout(
            "ALERTA DE INTEGRIDAD TRN-CIRCUITO",
            (
                f"Diferencia detectada en tránsito: stock={auditoria_trn.unidades_en_stock_transito} u. vs "
                f"documentos={auditoria_trn.unidades_pendientes_documentos} u. (dif. {auditoria_trn.diferencia_unidades} u.)."
            ),
            tone="danger",
        )
    elif auditoria_trn.documentos_criticos_48h > 0 or auditoria_trn.documentos_demorados_24h > 0:
        pdf.add_callout(
            "SEGUIMIENTO DE DESPACHOS EN RUTA",
            (
                f"Cuadre contable TRN-CIRCUITO exacto ({auditoria_trn.unidades_en_stock_transito} u. = "
                f"{auditoria_trn.unidades_pendientes_documentos} u.). Hay {auditoria_trn.documentos_demorados_24h} "
                f"despacho(s) con más de 24 h y {auditoria_trn.documentos_criticos_48h} crítico(s) con más de 48 h en tránsito."
            ),
            tone="warning",
        )
    else:
        pdf.add_callout(
            "INTEGRIDAD ERP VERIFICADA",
            (
                f"Cuadre contable TRN-CIRCUITO exacto al 100% ({auditoria_trn.unidades_en_stock_transito} u. conciliadas). "
                f"Tasa oficial BCV aplicada: USD Bs. {float(tasa_usd):,.4f}."
            ),
            tone="success",
        )

    # Sección 1: Consolidado ERP por Sede
    pdf.add_section_title("1. Inventario ERP Valorizado por Sede (Depósito · Barra · Cuarto Frío)")
    rows_sedes: list[list[Any]] = []
    tot_dep = tot_car = tot_fri = tot_u = 0
    tot_usd = Decimal("0.00")
    tot_bs = Decimal("0.00")
    for s in sedes:
        r = sede_agg[s.id]
        tot_dep += r["dep"]
        tot_car += r["car"]
        tot_fri += r["fri"]
        tot_u += r["total_u"]
        tot_usd += r["valor_usd"]
        tot_bs += r["valor_bs"]
        rows_sedes.append(
            [
                r["nombre"],
                r["ciudad"],
                _fmt_int(r["dep"]),
                _fmt_int(r["car"]),
                _fmt_int(r["fri"]),
                _fmt_int(r["total_u"]),
                _fmt_usd(r["valor_usd"]),
                _fmt_bs(r["valor_bs"]),
            ]
        )
    pdf.add_table(
        ["Sede", "Ciudad", "Depósito", "Barra", "Cuarto Frío", "Total u.", "Valor USD", "Valor Bs."],
        rows_sedes,
        width_ratios=[2.2, 1.3, 0.85, 0.85, 0.9, 0.9, 1.15, 1.5],
        aligns=["left", "left", "right", "right", "right", "right", "right", "right"],
        totals_row=[
            f"TOTAL CIRCUITO ({len(sedes)} sedes)",
            "—",
            _fmt_int(tot_dep),
            _fmt_int(tot_car),
            _fmt_int(tot_fri),
            _fmt_int(tot_u),
            _fmt_usd(tot_usd),
            _fmt_bs(tot_bs),
        ],
    )

    # Sección 2: Actividad ERP de las Últimas 24 Horas (Recepciones, Surtidos, POS, Mermas, Transferencias)
    pdf.add_section_title(
        f"2. Movimientos ERP Registrados en las Últimas 24 Horas ({len(docs_24h)} documento(s) · "
        f"{_fmt_int(unidades_movidas_24h)} u. · {_fmt_usd(valor_movido_24h)})"
    )
    rows_docs_24h = [
        [
            d.correlativo,
            TIPO_DOC_ETIQUETA.get(d.tipo_operacion, d.tipo_operacion.value),
            f"{d.almacen_origen.nombre if d.almacen_origen else '—'} -> {d.almacen_destino.nombre if d.almacen_destino else '—'}",
            d.referencia_externa or "—",
            _fmt_int(d.total_unidades),
            _fmt_usd(d.valor_total_usd),
            d.estado.value.replace("_", " ").upper(),
        ]
        for d in docs_24h[:30]
    ]
    pdf.add_table(
        ["Documento", "Operación", "Origen -> Destino", "Referencia", "Unidades", "Valor USD", "Estado"],
        rows_docs_24h,
        width_ratios=[1.2, 1.35, 2.7, 1.25, 0.75, 0.95, 0.9],
        aligns=["left", "left", "left", "left", "right", "right", "center"],
        totals_row=(
            [
                f"TOTAL 24H ({len(docs_24h)} doc.)",
                f"101:{conteo_ops_24h.get('recepcion', 0)} · 311:{conteo_ops_24h.get('traslado_interno', 0)} · 303:{conteo_ops_24h.get('transferencia_sede', 0)} · 261:{conteo_ops_24h.get('salida_pos', 0)}",
                "—",
                "—",
                _fmt_int(unidades_movidas_24h),
                _fmt_usd(valor_movido_24h),
                "—",
            ]
            if rows_docs_24h
            else None
        ),
    )

    # Sección 3: Mercancía en Tránsito Activa
    pdf.add_section_title(f"3. Mercancía en Tránsito Activa (TRN-CIRCUITO · {len(resumen.items_en_transito)} línea(s))")
    rows_trn = [
        [
            it.correlativo,
            it.producto_nombre,
            it.lote,
            f"{it.almacen_origen_nombre} -> {it.almacen_destino_nombre}",
            f"{it.cantidad_enviada} / {it.cantidad_recibida} / {it.cantidad_pendiente}",
            f"{it.horas_en_transito:.1f} h",
            _fmt_usd(it.valor_pendiente_usd),
        ]
        for it in resumen.items_en_transito[:25]
    ]
    pdf.add_table(
        ["Documento", "Producto", "Lote", "Ruta (Origen -> Destino)", "Env / Rec / Pend", "Tiempo", "Valor Pend. USD"],
        rows_trn,
        width_ratios=[1.2, 1.7, 0.8, 2.8, 1.15, 0.75, 1.1],
        aligns=["left", "left", "center", "left", "right", "right", "right"],
        totals_row=(
            [
                "TOTAL EN TRÁNSITO",
                f"{resumen.documentos_en_transito} doc(s).",
                "—",
                "Custodia TRN-CIRCUITO",
                f"{_fmt_int(resumen.total_unidades_transito)} u. pend.",
                "—",
                _fmt_usd(resumen.valor_transito_usd),
            ]
            if rows_trn
            else None
        ),
    )

    # Sección 4: Top Alertas de Stock Crítico en Caramelería
    pdf.add_section_title(f"4. Alertas de Stock Crítico en Caramelería ({len(productos_criticos)} SKUs)")
    rows_crit = [
        [
            p.cine.nombre if p.cine else "Sin sede",
            p.nombre,
            p.categoria.value.capitalize(),
            _fmt_int(p.stock_actual),
            _fmt_int(p.stock_minimo),
            "AGOTADO" if p.stock_actual == 0 else "BAJO MÍNIMO",
        ]
        for p in productos_criticos[:20]
    ]
    pdf.add_table(
        ["Sede", "Producto", "Categoría", "Stock actual", "Stock mínimo", "Estado"],
        rows_crit,
        width_ratios=[1.9, 2.5, 1.1, 0.9, 0.9, 1.1],
        aligns=["left", "left", "left", "right", "right", "center"],
    )

    # Sección 5: Incidencias Abiertas y Órdenes de Mantenimiento Activas
    pdf.add_section_title(
        f"5. Operación Técnica de Salas ({len(incidencias_abiertas)} Incidencias abiertas · {len(ordenes_activas)} Órdenes activas)"
    )
    rows_inc = [
        [
            f"INC-{inc.id:04d}",
            inc.sala.cine.nombre if (inc.sala and inc.sala.cine) else "—",
            inc.sala.nombre if inc.sala else "—",
            inc.asunto,
            (inc.prioridad or "media").upper(),
            inc.estado.replace("_", " ").upper(),
            inc.responsable_nombre or "Sin asignar",
        ]
        for inc in incidencias_abiertas[:15]
    ]
    pdf.add_table(
        ["Ticket", "Sede", "Sala", "Asunto", "Prioridad", "Estado", "Responsable"],
        rows_inc,
        width_ratios=[0.85, 1.6, 0.95, 2.5, 0.85, 1.0, 1.3],
        aligns=["left", "left", "left", "left", "center", "center", "left"],
    )

    pdf_bytes = pdf.to_bytes()
    pdf_filename = f"CinesUnidos_Reporte_Ejecutivo_Diario_{fecha_iso}.pdf"

    # 7. Resumen Ejecutivo de Facturación (Taquilla + Caramelería) + PDF Consolidado adjunto
    fac_svc = FacturacionService.from_session(db)
    ayer_ve = now_ve.date() - timedelta(days=1)
    taq_dia = fac_svc.obtener_taquilla(fecha_desde=ayer_ve, fecha_hasta=ayer_ve)
    car_dia = fac_svc.obtener_carameleria(fecha_desde=ayer_ve, fecha_hasta=ayer_ve)
    fecha_fac_corte = ayer_ve
    if taq_dia.insights.total_con_iva_usd == 0 and car_dia.insights.total_con_iva_usd == 0:
        hoy_ve = now_ve.date()
        taq_hoy = fac_svc.obtener_taquilla(fecha_desde=hoy_ve, fecha_hasta=hoy_ve)
        car_hoy = fac_svc.obtener_carameleria(fecha_desde=hoy_ve, fecha_hasta=hoy_ve)
        if taq_hoy.insights.total_con_iva_usd > 0 or car_hoy.insights.total_con_iva_usd > 0:
            taq_dia = taq_hoy
            car_dia = car_hoy
            fecha_fac_corte = hoy_ve

    pel_dia = fac_svc.obtener_peliculas(fecha_desde=fecha_fac_corte, fecha_hasta=fecha_fac_corte)
    fac_desde_pdf = fecha_fac_corte - timedelta(days=6)
    taq_semana = fac_svc.obtener_taquilla(fecha_desde=fac_desde_pdf, fecha_hasta=fecha_fac_corte)
    car_semana = fac_svc.obtener_carameleria(fecha_desde=fac_desde_pdf, fecha_hasta=fecha_fac_corte)
    pel_semana = fac_svc.obtener_peliculas(fecha_desde=fac_desde_pdf, fecha_hasta=fecha_fac_corte)

    fac_pdf_bytes, _, fac_pdf_filename = fac_svc.exportar_pdf(
        vista="consolidado",
        fecha_desde=fac_desde_pdf,
        fecha_hasta=fecha_fac_corte,
        actor=None,
    )
    extra_pdfs: list[tuple[str, bytes]] = [(fac_pdf_filename, fac_pdf_bytes)]
    if incluir_todos_pdfs_facturacion:
        for vista_extra in ("resumen_ejecutivo", "taquilla", "carameleria", "peliculas"):
            p_bytes, _, p_fn = fac_svc.exportar_pdf(
                vista=vista_extra,  # type: ignore[arg-type]
                fecha_desde=fac_desde_pdf,
                fecha_hasta=fecha_fac_corte,
                actor=None,
            )
            extra_pdfs.append((p_fn, p_bytes))

    t_ins = taq_dia.insights
    c_ins = car_dia.insights
    tot_fac_base_usd = t_ins.base_sin_iva_usd + c_ins.base_sin_iva_usd
    tot_fac_iva_usd = t_ins.iva_usd + c_ins.iva_usd
    tot_fac_con_iva_usd = t_ins.total_con_iva_usd + c_ins.total_con_iva_usd
    tot_fac_base_bs = t_ins.base_sin_iva_bs + c_ins.base_sin_iva_bs
    tot_fac_con_iva_bs = t_ins.total_con_iva_bs + c_ins.total_con_iva_bs

    taq_pct_mix = float((t_ins.total_con_iva_usd / tot_fac_con_iva_usd) * Decimal("100")) if tot_fac_con_iva_usd > 0 else 50.0
    car_pct_mix = 100.0 - taq_pct_mix if tot_fac_con_iva_usd > 0 else 50.0
    sph_dia = (c_ins.total_con_iva_usd / Decimal(t_ins.volumen_total)) if t_ins.volumen_total > 0 else Decimal("0.00")

    top_tiendas_taq = [
        {
            "sede": t.sede_nombre,
            "ciudad": t.ciudad,
            "usd": _fmt_usd(t.total_con_iva_usd),
            "boletos": _fmt_int(t.volumen),
            "pct": f"{float(t.porcentaje_participacion):.1f}%",
        }
        for t in taq_dia.por_tienda[:5]
        if t.total_con_iva_usd > 0
    ]

    # Datos para gráficos embebidos en el cuerpo HTML del correo (ventana semanal L–D y horarios 11h–22h)
    dias_semana_chart = [
        {
            "letra": d.letra,
            "nombre": d.nombre,
            "pct": float(d.porcentaje),
            "usd": _fmt_usd(d.total_con_iva_usd),
            "es_pico": bool(d.es_pico and float(d.porcentaje) > 0),
        }
        for d in taq_semana.por_dia_semana
    ]

    horarios_vis = [h for h in taq_semana.por_horario if 11 <= h.hora <= 22]
    max_h_usd = max((float(h.total_con_iva_usd) for h in horarios_vis), default=0.0)
    tot_h_usd = sum(float(h.total_con_iva_usd) for h in horarios_vis)
    avg_h_usd = (tot_h_usd / len([h for h in horarios_vis if float(h.total_con_iva_usd) > 0])) if tot_h_usd > 0 else 0.0
    horarios_chart = [
        {
            "hora": f"{h.hora}h",
            "pct": float(h.porcentaje),
            "usd_val": float(h.total_con_iva_usd),
            "usd": _fmt_usd(h.total_con_iva_usd),
            "bar_px": max(4, int(round((float(h.total_con_iva_usd) / max_h_usd) * 76))) if max_h_usd > 0 and float(h.total_con_iva_usd) > 0 else 3,
            "es_pico": bool(h.es_pico and float(h.total_con_iva_usd) > 0),
            "sobre_promedio": float(h.total_con_iva_usd) >= avg_h_usd > 0,
        }
        for h in horarios_vis
    ]
    franjas_def = [
        ("Matinée", "11–14h", 0, 13),
        ("Tarde", "14–17h", 14, 16),
        ("Estelar", "17–21h", 17, 20),
        ("Nocturna", "21–24h", 21, 23),
    ]
    franjas_raw = []
    for f_nom, f_rng, h_min, h_max in franjas_def:
        s_usd = sum(float(h.total_con_iva_usd) for h in taq_semana.por_horario if h_min <= h.hora <= h_max)
        s_pct = (s_usd / tot_h_usd * 100.0) if tot_h_usd > 0 else 0.0
        franjas_raw.append((f_nom, f_rng, s_usd, s_pct))
    max_franja = max((x[2] for x in franjas_raw), default=0.0)
    franjas_chart = [
        {
            "nombre": f_nom,
            "rango": f_rng,
            "usd": _fmt_usd(s_usd),
            "pct": f"{s_pct:.0f}%",
            "es_pico": max_franja > 0 and s_usd == max_franja,
        }
        for f_nom, f_rng, s_usd, s_pct in franjas_raw
    ]

    top_peliculas_src = pel_semana.peliculas[:5]
    max_pel_usd = max((float(p.total_con_iva_usd) for p in top_peliculas_src), default=1.0)
    top_peliculas_chart = [
        {
            "titulo": p.pelicula_titulo,
            "formato": ", ".join(p.formatos[:2]) if p.formatos else "2D",
            "boletos": _fmt_int(p.boletos_vendidos),
            "ocupacion": f"{float(p.ocupacion_pct):.0f}%",
            "usd": _fmt_usd(p.total_con_iva_usd),
            "pct": f"{float(p.porcentaje_participacion):.1f}%",
            "bar_pct": max(6, int(round((float(p.total_con_iva_usd) / max_pel_usd) * 100))) if max_pel_usd > 0 else 6,
            "es_lider": idx == 0,
        }
        for idx, p in enumerate(top_peliculas_src)
    ]

    tot_sem_con_iva = taq_semana.insights.total_con_iva_usd + car_semana.insights.total_con_iva_usd
    facturacion_resumen: dict[str, Any] = {
        "fecha_corte_label": fecha_fac_corte.strftime("%d/%m/%Y"),
        "periodo_pdf_label": f"{fac_desde_pdf.strftime('%d/%m/%Y')} al {fecha_fac_corte.strftime('%d/%m/%Y')}",
        "pdf_filename": fac_pdf_filename,
        "pelicula_lider": pel_dia.pelicula_lider or "Sin cartelera registrada",
        "pelicula_lider_pct": f"{float(pel_dia.pelicula_lider_pct):.1f}%",
        "taquilla_mix_pct": round(taq_pct_mix, 1),
        "carameleria_mix_pct": round(car_pct_mix, 1),
        "sph_usd": _fmt_usd(sph_dia),
        "semana_total_usd": _fmt_usd(tot_sem_con_iva),
        "semana_taquilla_usd": _fmt_usd(taq_semana.insights.total_con_iva_usd),
        "semana_carameleria_usd": _fmt_usd(car_semana.insights.total_con_iva_usd),
        "semana_boletos": _fmt_int(taq_semana.insights.volumen_total),
        "taquilla": {
            "base_sin_iva_usd": _fmt_usd(t_ins.base_sin_iva_usd),
            "iva_usd": _fmt_usd(t_ins.iva_usd),
            "total_con_iva_usd": _fmt_usd(t_ins.total_con_iva_usd),
            "base_sin_iva_bs": _fmt_bs(t_ins.base_sin_iva_bs),
            "total_con_iva_bs": _fmt_bs(t_ins.total_con_iva_bs),
            "volumen": f"{_fmt_int(t_ins.volumen_total)} bol.",
            "hora_pico": t_ins.hora_pico_label or "—",
        },
        "carameleria": {
            "base_sin_iva_usd": _fmt_usd(c_ins.base_sin_iva_usd),
            "iva_usd": _fmt_usd(c_ins.iva_usd),
            "total_con_iva_usd": _fmt_usd(c_ins.total_con_iva_usd),
            "base_sin_iva_bs": _fmt_bs(c_ins.base_sin_iva_bs),
            "total_con_iva_bs": _fmt_bs(c_ins.total_con_iva_bs),
            "volumen": f"{_fmt_int(c_ins.volumen_total)} u.",
            "hora_pico": c_ins.hora_pico_label or "—",
        },
        "total": {
            "base_sin_iva_usd": _fmt_usd(tot_fac_base_usd),
            "iva_usd": _fmt_usd(tot_fac_iva_usd),
            "total_con_iva_usd": _fmt_usd(tot_fac_con_iva_usd),
            "base_sin_iva_bs": _fmt_bs(tot_fac_base_bs),
            "total_con_iva_bs": _fmt_bs(tot_fac_con_iva_bs),
        },
        "top_tiendas": top_tiendas_taq,
        "dias_semana_chart": dias_semana_chart,
        "horarios_chart": horarios_chart,
        "franjas_chart": franjas_chart,
        "top_peliculas_chart": top_peliculas_chart,
    }

    # KPIs 3x2 y highlights para el cuerpo HTML del correo
    kpis_email = [
        (
            f"Facturación Taquilla ({fecha_fac_corte.strftime('%d/%m')})",
            _fmt_usd(t_ins.total_con_iva_usd),
            f"Sin IVA: {_fmt_usd(t_ins.base_sin_iva_usd)} · {_fmt_bs(t_ins.total_con_iva_bs)} · {_fmt_int(t_ins.volumen_total)} bol.",
        ),
        (
            f"Facturación Caramelería ({fecha_fac_corte.strftime('%d/%m')})",
            _fmt_usd(c_ins.total_con_iva_usd),
            f"Sin IVA: {_fmt_usd(c_ins.base_sin_iva_usd)} · {_fmt_bs(c_ins.total_con_iva_bs)} · {_fmt_int(c_ins.volumen_total)} u.",
        ),
        (
            "Valorización Total Empresa (ERP)",
            _fmt_usd(resumen.valor_total_empresa_usd),
            f"{_fmt_int(resumen.total_unidades_empresa)} u. · {_fmt_bs(resumen.valor_total_empresa_bs)}",
        ),
        (
            "Inventario en Tránsito (TRN-CIRCUITO)",
            _fmt_usd(resumen.valor_transito_usd),
            f"{_fmt_int(resumen.total_unidades_transito)} u. en {resumen.documentos_en_transito} despacho(s) · "
            f"{'Cuadrado ✓' if auditoria_trn.cuadrado else 'Descuadre ⚠'}",
        ),
        (
            "Alertas de Caramelería",
            f"{len(productos_criticos)} SKUs",
            f"{total_agotados} agotados · {total_bajo_min} bajo mínimo en {len(sedes)} sedes",
        ),
        (
            "Incidencias y Mantenimiento (CMMS)",
            f"{len(incidencias_abiertas)} inc. · {len(ordenes_activas)} OT",
            f"{incidencias_criticas} incidencia(s) de prioridad alta/crítica",
        ),
    ]

    highlights: list[str] = [
        f"<strong>Facturación Total del Corte ({fecha_fac_corte.strftime('%d/%m/%Y')}):</strong> "
        f"{_fmt_usd(tot_fac_con_iva_usd)} Con IVA 16% (Sin IVA: {_fmt_usd(tot_fac_base_usd)} · {_fmt_bs(tot_fac_con_iva_bs)}) — "
        f"Taquilla {_fmt_usd(t_ins.total_con_iva_usd)} ({_fmt_int(t_ins.volumen_total)} bol.) + "
        f"Caramelería {_fmt_usd(c_ins.total_con_iva_usd)} ({_fmt_int(c_ins.volumen_total)} u.). "
        + (f"Película líder: <em>{pel_dia.pelicula_lider}</em> ({float(pel_dia.pelicula_lider_pct):.1f}%)." if pel_dia.pelicula_lider else ""),
        f"<strong>Tasa Oficial BCV ({bcv_snap.fecha}):</strong> USD Bs. {float(tasa_usd):,.4f}"
        + (f" · EUR Bs. {float(tasa_eur):,.4f}" if tasa_eur else "")
        + f" ({verif_label}).",
        f"<strong>Actividad ERP Últimas 24h:</strong> {len(docs_24h)} documento(s) registrados "
        f"({_fmt_int(unidades_movidas_24h)} u. · {_fmt_usd(valor_movido_24h)}) — "
        f"{conteo_ops_24h.get('recepcion', 0)} recepciones (101), "
        f"{conteo_ops_24h.get('traslado_interno', 0)} surtidos (311), "
        f"{conteo_ops_24h.get('transferencia_sede', 0)} transferencias (303), "
        f"{conteo_ops_24h.get('salida_pos', 0)} cierres POS (261) y "
        f"{conteo_ops_24h.get('merma', 0)} mermas (551).",
        f"<strong>Consolidado de Sedes:</strong> {_fmt_int(resumen.total_unidades_sedes)} unidades valorizadas en "
        f"{_fmt_usd(resumen.valor_sedes_usd)} ({_fmt_bs(resumen.valor_sedes_bs)}) distribuidas en {len(sedes)} sedes activas.",
    ]
    if resumen.documentos_en_transito > 0:
        highlights.append(
            f"<strong>Control de Tránsito:</strong> {resumen.documentos_en_transito} despacho(s) activos en ruta "
            f"({_fmt_int(resumen.total_unidades_transito)} u. · {_fmt_usd(resumen.valor_transito_usd)}), con "
            f"{auditoria_trn.documentos_demorados_24h} >24h y {auditoria_trn.documentos_criticos_48h} críticos >48h."
        )
    else:
        highlights.append(
            "<strong>Control de Tránsito:</strong> Sin despachos pendientes en TRN-CIRCUITO; 100% del stock está conciliado en almacenes físicos."
        )
    if total_agotados > 0 or total_bajo_min > 0:
        highlights.append(
            f"<strong>Reposición Caramelería:</strong> Se detectaron {total_agotados} SKU(s) agotados y "
            f"{total_bajo_min} bajo stock mínimo. Consulte la sección 3 del PDF adjunto para generar órdenes 101 / surtido 311."
        )
    if incidencias_criticas > 0:
        highlights.append(
            f"<strong>Atención Técnica Prioritaria:</strong> Existen {incidencias_criticas} incidencia(s) abiertas con prioridad "
            f"alta/crítica y {len(ordenes_activas)} orden(es) de mantenimiento activas."
        )

    metricas = {
        "fecha_corte": fecha_corte_str,
        "tasa_bcv_usd": float(tasa_usd),
        "tasa_bcv_eur": float(tasa_eur) if tasa_eur else None,
        "bcv_verificado_1am": bool(cron_bcv_hoy),
        "sedes_activas": len(sedes),
        "valor_total_empresa_usd": float(resumen.valor_total_empresa_usd),
        "unidades_sedes": resumen.total_unidades_sedes,
        "unidades_transito": resumen.total_unidades_transito,
        "documentos_en_transito": resumen.documentos_en_transito,
        "transito_cuadrado": auditoria_trn.cuadrado,
        "skus_criticos": len(productos_criticos),
        "skus_agotados": total_agotados,
        "incidencias_abiertas": len(incidencias_abiertas),
        "incidencias_criticas": incidencias_criticas,
        "ordenes_activas": len(ordenes_activas),
        "documentos_24h": len(docs_24h),
        "unidades_movidas_24h": unidades_movidas_24h,
        "valor_movido_24h_usd": float(valor_movido_24h),
        "ops_24h_por_tipo": conteo_ops_24h,
        "pdf_filename": pdf_filename,
        "pdf_size_bytes": len(pdf_bytes),
        "facturacion_pdf_filename": fac_pdf_filename,
        "facturacion_pdf_size_bytes": len(fac_pdf_bytes),
        "facturacion_taquilla_con_iva_usd": float(t_ins.total_con_iva_usd),
        "facturacion_taquilla_sin_iva_usd": float(t_ins.base_sin_iva_usd),
        "facturacion_carameleria_con_iva_usd": float(c_ins.total_con_iva_usd),
        "facturacion_carameleria_sin_iva_usd": float(c_ins.base_sin_iva_usd),
    }

    return ReporteEjecutivoDiarioBundle(
        fecha_corte_str=fecha_corte_str,
        fecha_iso=fecha_iso,
        pdf_filename=pdf_filename,
        pdf_bytes=pdf_bytes,
        bcv_line=bcv_line,
        kpis_email=kpis_email,
        highlights=highlights,
        metricas=metricas,
        extra_attachments=extra_pdfs,
        facturacion_resumen=facturacion_resumen,
    )
