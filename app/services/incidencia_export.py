from __future__ import annotations

from collections import Counter
from datetime import datetime

from app.schemas.operaciones import IncidenciaRead
from app.services.reportes.excel_builder import FMT_INT, CinesExcelBuilder, fmt_fecha
from app.services.reportes.pdf_builder import CinesPdfBuilder


def generar_excel_incidencias(
    items: list[IncidenciaRead],
    *,
    filtros_resumen: str = "Todos los registros",
) -> bytes:
    """Genera reporte Excel (.xlsx) ejecutivo con hoja de detalle y resumen por sede/estatus."""
    abiertas = sum(1 for i in items if not i.estado_es_cierre)
    cerradas = len(items) - abiertas
    alta = sum(1 for i in items if i.prioridad == "alta")

    eb = CinesExcelBuilder()
    ws1, r1 = eb.new_sheet(
        "Incidencias Detalle",
        banner_title="REPORTE DE INCIDENCIAS OPERATIVAS",
        subtitle=f"Filtros: {filtros_resumen} · Generado: {fmt_fecha(datetime.now())}",
        total_cols=10,
        kpis=[
            ("Total incidencias", len(items), FMT_INT),
            ("Abiertas / en curso", abiertas, FMT_INT),
            ("Prioridad alta", alta, FMT_INT),
            ("Cerradas / resueltas", cerradas, FMT_INT),
        ],
    )
    eb.write_table(
        ws1,
        r1,
        [
            "Código",
            "Fecha",
            "Sede",
            "Sala",
            "Asunto",
            "Prioridad",
            "Estatus",
            "Responsable",
            "Orden CMMS",
            "Gestiones",
        ],
        [
            [
                f"INC-{it.id:05d}",
                fmt_fecha(it.created_at),
                it.sede_nombre or "—",
                it.sala_nombre or f"Sala #{it.sala_id}",
                it.asunto,
                it.prioridad.upper(),
                (it.estado_nombre or it.estado).upper(),
                it.responsable_nombre or "Sin asignar",
                f"OT-{it.orden_de_trabajo_id:05d}" if it.orden_de_trabajo_id else "—",
                it.total_eventos,
            ]
            for it in items
        ],
        col_widths=[14, 18, 22, 14, 38, 12, 18, 22, 14, 12],
        col_aligns=["left", "left", "left", "left", "left", "center", "center", "left", "center", "right"],
        col_formats=[None, None, None, None, None, None, None, None, None, FMT_INT],
    )

    # Hoja 2: Resumen por Sede y Estatus
    por_sede = Counter(it.sede_nombre or "Sin sede" for it in items)
    ws2, r2 = eb.new_sheet(
        "Resumen por Sede",
        banner_title="RESUMEN DE INCIDENCIAS POR SEDE",
        subtitle=f"Filtros: {filtros_resumen}",
        total_cols=4,
    )
    resumen_rows = []
    for sede_n, total_s in por_sede.most_common():
        ab_s = sum(1 for i in items if (i.sede_nombre or "Sin sede") == sede_n and not i.estado_es_cierre)
        alta_s = sum(1 for i in items if (i.sede_nombre or "Sin sede") == sede_n and i.prioridad == "alta")
        resumen_rows.append([sede_n, total_s, ab_s, alta_s])
    eb.write_table(
        ws2,
        r2,
        ["Sede", "Total", "Abiertas", "Prioridad alta"],
        resumen_rows,
        col_widths=[30, 14, 14, 16],
        col_aligns=["left", "right", "right", "right"],
        col_formats=[None, FMT_INT, FMT_INT, FMT_INT],
    )
    return eb.to_bytes()


def generar_pdf_incidencias(
    items: list[IncidenciaRead],
    *,
    filtros_resumen: str = "Todos los registros",
) -> bytes:
    """Genera reporte PDF ejecutivo membretado Cines Unidos (ReportLab)."""
    abiertas = sum(1 for i in items if not i.estado_es_cierre)
    cerradas = len(items) - abiertas
    alta = sum(1 for i in items if i.prioridad == "alta")

    pdf = CinesPdfBuilder(
        title="Reporte Ejecutivo de Incidencias Operativas",
        subtitle="Seguimiento de fallas en salas, prioridades, responsables y órdenes CMMS vinculadas",
        filtros=filtros_resumen,
        is_landscape=True,
    )
    pdf.add_kpis(
        [
            ("Total incidencias", str(len(items)), "Registros filtrados", "primary"),
            ("Abiertas", str(abiertas), "En atención activa", "warning"),
            ("Prioridad alta", str(alta), "Impacto en sala", "danger" if alta else "success"),
            ("Cerradas", str(cerradas), "Resueltas", "success"),
        ]
    )
    pdf.add_table(
        ["Código", "Fecha", "Sede / Sala", "Asunto", "Prioridad", "Estatus", "Responsable", "OT"],
        [
            [
                f"INC-{it.id:05d}",
                fmt_fecha(it.created_at),
                f"{it.sede_nombre or '—'} · {it.sala_nombre or it.sala_id}",
                it.asunto,
                it.prioridad.upper(),
                (it.estado_nombre or it.estado).upper(),
                it.responsable_nombre or "Sin asignar",
                f"OT-{it.orden_de_trabajo_id:05d}" if it.orden_de_trabajo_id else "—",
            ]
            for it in items
        ],
        width_ratios=[1.1, 1.4, 2.2, 3.2, 0.9, 1.3, 1.8, 1.0],
        aligns=["left", "left", "left", "left", "center", "center", "left", "center"],
    )
    return pdf.to_bytes()
