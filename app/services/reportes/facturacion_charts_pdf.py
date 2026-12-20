from __future__ import annotations

from decimal import Decimal

from reportlab.graphics.shapes import Circle, Drawing, Line, PolyLine, Rect, String
from reportlab.lib import colors

from app.schemas.facturacion import FacturacionHorarioItem, FacturacionPeliculaItem
from app.services.reportes.pdf_builder import (
    C_ACCENT,
    C_BORDER,
    C_HEADING,
    C_MUTED,
    C_PAGE,
    C_PRIMARY,
    C_SECONDARY,
)


def _fmt_usd_short(val: float) -> str:
    if val >= 1_000_000:
        return f"${val / 1_000_000:.1f}M"
    if val >= 1_000:
        return f"${val / 1_000:.0f}k" if val >= 10_000 else f"${val / 1_000:.1f}k"
    return f"${val:.0f}"


def _fmt_usd(val: Decimal | float) -> str:
    return f"${float(val):,.2f}"


def build_hourly_bar_drawing(
    horarios: list[FacturacionHorarioItem],
    *,
    width: float,
    height: float = 152.0,
) -> Drawing:
    """Gráfico vectorial ReportLab de Horario de Facturación (11h–22h VET)
    con barras verticales, línea de promedio, curva de tendencia y 4 franjas ejecutivas.
    """
    d = Drawing(width, height)

    # Fondo suave con borde hairline
    d.add(Rect(0, 0, width, height, fillColor=C_PAGE, strokeColor=C_BORDER, strokeWidth=0.5, rx=4, ry=4))

    # Filtrar horas visibles útiles (desde primera activa o 11h hasta última activa o 22h)
    activos = [h for h in horarios if float(h.total_con_iva_usd) > 0]
    if activos:
        min_h = min(11, min(h.hora for h in activos))
        max_h = max(22, max(h.hora for h in activos))
        vis = [h for h in horarios if min_h <= h.hora <= max_h]
    else:
        vis = [h for h in horarios if 11 <= h.hora <= 22] or horarios

    if not vis:
        d.add(String(width / 2, height / 2, "Sin datos horarios en el periodo", fontName="Helvetica", fontSize=8.5, fillColor=C_MUTED, textAnchor="middle"))
        return d

    vals = [float(h.total_con_iva_usd) for h in vis]
    total_usd = sum(vals)
    max_val = max(vals, default=0.0)
    y_max = max_val * 1.22 if max_val > 0 else 100.0
    nz_vals = [v for v in vals if v > 0]
    avg_val = sum(nz_vals) / len(nz_vals) if nz_vals else 0.0

    # Área del gráfico (escala proporcional si el gráfico es más alto)
    is_tall = height >= 210.0
    franja_band_h = 36.0 if is_tall else 30.0
    pad_l = 44.0 if is_tall else 40.0
    pad_r = 14.0 if is_tall else 12.0
    pad_t = 22.0 if is_tall else 16.0
    pad_b = franja_band_h + (22.0 if is_tall else 18.0)
    plot_w = width - pad_l - pad_r
    plot_h = height - pad_t - pad_b
    y0 = pad_b

    # Rejilla horizontal + eje Y
    grid_fracs = (0.0, 0.25, 0.5, 0.75, 1.0) if is_tall else (0.0, 0.5, 1.0)
    for frac in grid_fracs:
        y = y0 + plot_h * frac
        line = Line(pad_l, y, width - pad_r, y, strokeColor=C_BORDER, strokeWidth=0.6 if frac == 0 else 0.4)
        if frac > 0:
            line.strokeDashArray = [2.5, 3]
        d.add(line)
        d.add(
            String(
                pad_l - 6,
                y - 2.5,
                _fmt_usd_short(y_max * frac),
                fontName="Helvetica",
                fontSize=7.4 if is_tall else 6.8,
                fillColor=C_MUTED,
                textAnchor="end",
            )
        )

    # Línea de promedio horario
    if avg_val > 0:
        avg_y = y0 + (avg_val / y_max) * plot_h
        avg_line = Line(pad_l, avg_y, width - pad_r, avg_y, strokeColor=C_PRIMARY, strokeWidth=0.7)
        avg_line.strokeDashArray = [3, 3]
        d.add(avg_line)
        d.add(
            String(
                width - pad_r,
                avg_y + 2.5,
                f"Prom. {_fmt_usd_short(avg_val)}",
                fontName="Helvetica-Bold",
                fontSize=6.5,
                fillColor=C_PRIMARY,
                textAnchor="end",
            )
        )

    # Barras + puntos de tendencia
    n = len(vis)
    step = plot_w / n
    bar_w = min(28.0 if is_tall else 24.0, max(8.0, step * 0.56))
    trend_pts: list[float] = []

    c_bar_muted = colors.HexColor("#94A3B8")
    c_bar_strong = colors.HexColor("#475569")

    for idx, slot in enumerate(vis):
        v = float(slot.total_con_iva_usd)
        pct = float(slot.porcentaje)
        is_peak = slot.es_pico and v > 0
        cx = pad_l + idx * step + step / 2.0
        bx = cx - bar_w / 2.0
        bh = max(2.5, (v / y_max) * plot_h) if v > 0 else 1.2

        if is_peak:
            fill = C_PRIMARY
        elif v >= avg_val and v > 0:
            fill = c_bar_strong
        elif v > 0:
            fill = c_bar_muted
        else:
            fill = C_BORDER

        d.add(Rect(bx, y0, bar_w, bh, fillColor=fill, strokeColor=None, rx=2, ry=2))
        trend_pts.extend([cx, y0 + bh])

        # % arriba de cada barra activa (por encima de la línea de tendencia)
        if v > 0:
            d.add(
                String(
                    cx,
                    y0 + bh + (9.5 if is_tall else 6.5),
                    f"{pct:.0f}%" if pct >= 1 else "<1%",
                    fontName="Helvetica-Bold" if is_peak else "Helvetica",
                    fontSize=(7.6 if is_peak else 6.9) if is_tall else (6.8 if is_peak else 6.2),
                    fillColor=C_PRIMARY if is_peak else C_MUTED,
                    textAnchor="middle",
                )
            )

        # Etiqueta eje X
        d.add(
            String(
                cx,
                y0 - (11.5 if is_tall else 9.5),
                f"{slot.hora}h",
                fontName="Helvetica-Bold" if is_peak else "Helvetica",
                fontSize=7.4 if is_tall else 6.8,
                fillColor=C_HEADING if is_peak else C_MUTED,
                textAnchor="middle",
            )
        )

    # Curva de tendencia sutil sobre las barras
    if len(trend_pts) >= 4 and total_usd > 0:
        d.add(PolyLine(trend_pts, strokeColor=C_ACCENT, strokeWidth=1.15))
        for i in range(0, len(trend_pts), 2):
            d.add(Circle(trend_pts[i], trend_pts[i + 1], 1.5, fillColor=C_ACCENT, strokeColor=colors.white, strokeWidth=0.4))

    # Banda inferior de 4 Franjas Cinematográficas (Matinée · Tarde · Estelar · Nocturna)
    d.add(Line(8, franja_band_h, width - 8, franja_band_h, strokeColor=C_BORDER, strokeWidth=0.5))
    franjas_def = [
        ("Matinée (11–14h)", 0, 13),
        ("Tarde (14–17h)", 14, 16),
        ("Estelar (17–21h)", 17, 20),
        ("Nocturna (21–24h)", 21, 23),
    ]
    franja_vals = []
    for nombre, h_min, h_max in franjas_def:
        s_usd = sum(float(h.total_con_iva_usd) for h in horarios if h_min <= h.hora <= h_max)
        s_pct = (s_usd / total_usd * 100.0) if total_usd > 0 else 0.0
        franja_vals.append((nombre, s_usd, s_pct))
    max_f = max((x[1] for x in franja_vals), default=0.0)

    fw = (width - 16) / 4.0
    for idx, (nombre, s_usd, s_pct) in enumerate(franja_vals):
        fx = 8 + idx * fw + 4
        is_top = max_f > 0 and s_usd == max_f
        d.add(
            String(
                fx,
                franja_band_h - (13.0 if is_tall else 11.5),
                nombre,
                fontName="Helvetica-Bold" if is_top else "Helvetica",
                fontSize=7.3 if is_tall else 6.8,
                fillColor=C_PRIMARY if is_top else C_MUTED,
            )
        )
        d.add(
            String(
                fx,
                franja_band_h - (25.5 if is_tall else 22.0),
                f"{_fmt_usd(s_usd)} ({s_pct:.0f}%)",
                fontName="Helvetica-Bold",
                fontSize=8.0 if is_tall else 7.4,
                fillColor=C_HEADING,
            )
        )

    return d


def build_mix_bar_drawing(
    taquilla_usd: Decimal,
    carameleria_usd: Decimal,
    *,
    width: float,
    height: float = 54.0,
    base_sin_iva_usd: Decimal | None = None,
    iva_usd: Decimal | None = None,
) -> Drawing:
    """Barra horizontal apilada comparando participación Taquilla vs. Caramelería y resumen fiscal."""
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=C_PAGE, strokeColor=C_BORDER, strokeWidth=0.5, rx=4, ry=4))

    t = float(taquilla_usd)
    c = float(carameleria_usd)
    tot = t + c
    t_pct = (t / tot * 100.0) if tot > 0 else 50.0
    c_pct = 100.0 - t_pct if tot > 0 else 50.0

    has_fiscal = base_sin_iva_usd is not None and iva_usd is not None
    is_tall = height >= 82.0
    pad = 11.0
    bar_w = width - 2 * pad
    bar_h = 15.0 if is_tall else 12.0
    bar_y = (height - 34.0) if is_tall else (38.0 if has_fiscal else 18.0)

    d.add(String(pad, height - 14.0, "Mix de Ingresos del Circuito (Con IVA 16%)", fontName="Helvetica-Bold", fontSize=8.0 if is_tall else 7.5, fillColor=C_HEADING))

    t_w = max(2.0, bar_w * (t_pct / 100.0)) if tot > 0 else bar_w / 2.0
    c_w = max(0.0, bar_w - t_w)

    d.add(Rect(pad, bar_y, t_w, bar_h, fillColor=C_PRIMARY, strokeColor=None, rx=2.5, ry=2.5))
    if c_w > 1:
        d.add(Rect(pad + t_w + 1, bar_y, max(1.0, c_w - 1), bar_h, fillColor=C_SECONDARY, strokeColor=None, rx=2.5, ry=2.5))

    # Leyenda del mix
    leg_y = (bar_y - 14.5) if is_tall else (25.0 if has_fiscal else 6.0)
    d.add(Rect(pad, leg_y, 6.5, 6.5, fillColor=C_PRIMARY, strokeColor=None))
    d.add(
        String(
            pad + 9.5,
            leg_y + 0.5,
            f"Taquilla: {_fmt_usd(t)} ({t_pct:.1f}%)",
            fontName="Helvetica-Bold",
            fontSize=7.4 if is_tall else 6.9,
            fillColor=C_HEADING,
        )
    )
    d.add(
        String(
            width - pad,
            leg_y + 0.5,
            f"Caramelería: {_fmt_usd(c)} ({c_pct:.1f}%)",
            fontName="Helvetica-Bold",
            fontSize=7.4 if is_tall else 6.9,
            fillColor=C_SECONDARY,
            textAnchor="end",
        )
    )

    if has_fiscal:
        line_y = 22.0 if is_tall else 19.0
        d.add(Line(pad, line_y, width - pad, line_y, strokeColor=C_BORDER, strokeWidth=0.45))
        d.add(
            String(
                pad,
                8.5 if is_tall else 7.5,
                f"Base Sin IVA: {_fmt_usd(float(base_sin_iva_usd))}",
                fontName="Helvetica-Bold",
                fontSize=7.3 if is_tall else 6.9,
                fillColor=C_MUTED,
            )
        )
        d.add(
            String(
                width - pad,
                8.5 if is_tall else 7.5,
                f"IVA 16% Venezuela: {_fmt_usd(float(iva_usd))}",
                fontName="Helvetica-Bold",
                fontSize=7.3 if is_tall else 6.9,
                fillColor=C_PRIMARY,
                textAnchor="end",
            )
        )
    return d


def build_dayparts_drawing(
    taquilla_horarios: list[FacturacionHorarioItem],
    carameleria_horarios: list[FacturacionHorarioItem],
    *,
    width: float,
    height: float = 136.0,
) -> Drawing:
    """Barras horizontales por franja cinematográfica (Matinée, Tarde, Estelar, Nocturna) combinando Taquilla + Caramelería."""
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=C_PAGE, strokeColor=C_BORDER, strokeWidth=0.5, rx=4, ry=4))

    pad = 11.0
    d.add(
        String(
            pad,
            height - 14.0,
            "Concentración Total por Franja Horaria (Taquilla + Caramelería)",
            fontName="Helvetica-Bold",
            fontSize=7.8,
            fillColor=C_HEADING,
        )
    )

    franjas_def = [
        ("Matinée (11–14h)", 0, 13),
        ("Tarde (14–17h)", 14, 16),
        ("Estelar (17–21h)", 17, 20),
        ("Nocturna (21–24h)", 21, 23),
    ]
    rows: list[tuple[str, float, float, float]] = []
    for lbl, h0, h1 in franjas_def:
        t_u = sum(float(h.total_con_iva_usd) for h in taquilla_horarios if h0 <= h.hora <= h1)
        c_u = sum(float(h.total_con_iva_usd) for h in carameleria_horarios if h0 <= h.hora <= h1)
        rows.append((lbl, t_u, c_u, t_u + c_u))

    tot_all = sum(r[3] for r in rows) or 1.0
    max_row = max((r[3] for r in rows), default=1.0) or 1.0
    bar_w = width - 2 * pad
    row_h = (height - 26.0) / 4.0

    for idx, (lbl, t_u, c_u, s_u) in enumerate(rows):
        y_top = height - 24.0 - idx * row_h
        pct = (s_u / tot_all) * 100.0
        is_top = s_u == max_row and s_u > 0

        d.add(
            String(
                pad,
                y_top - 7.0,
                lbl,
                fontName="Helvetica-Bold" if is_top else "Helvetica",
                fontSize=7.3,
                fillColor=C_PRIMARY if is_top else C_HEADING,
            )
        )
        d.add(
            String(
                width - pad,
                y_top - 7.0,
                f"{_fmt_usd(s_u)} ({pct:.1f}%)",
                fontName="Helvetica-Bold",
                fontSize=7.3,
                fillColor=C_PRIMARY if is_top else C_HEADING,
                textAnchor="end",
            )
        )
        by = y_top - 16.5
        d.add(Rect(pad, by, bar_w, 6.5, fillColor=colors.HexColor("#E2E8F0"), strokeColor=None, rx=2, ry=2))
        tot_bw = max(3.0, bar_w * (s_u / max_row)) if s_u > 0 else 0.0
        if tot_bw > 0:
            t_bw = tot_bw * (t_u / s_u) if s_u > 0 else tot_bw
            c_bw = max(0.0, tot_bw - t_bw)
            d.add(Rect(pad, by, max(2.0, t_bw), 6.5, fillColor=C_PRIMARY if is_top else colors.HexColor("#475569"), strokeColor=None, rx=2, ry=2))
            if c_bw > 1.5:
                d.add(Rect(pad + t_bw + 0.8, by, max(1.0, c_bw - 0.8), 6.5, fillColor=C_SECONDARY if is_top else colors.HexColor("#94A3B8"), strokeColor=None, rx=2, ry=2))

    return d


def build_top_films_drawing(
    peliculas: list[FacturacionPeliculaItem],
    *,
    width: float,
    height: float = 148.0,
) -> Drawing:
    """Gráfico vectorial horizontal de Top 6 Películas en Cartelera."""
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=C_PAGE, strokeColor=C_BORDER, strokeWidth=0.5, rx=4, ry=4))

    top = peliculas[:6]
    if not top:
        d.add(String(width / 2, height / 2, "Sin películas registradas en el periodo", fontName="Helvetica", fontSize=8.5, fillColor=C_MUTED, textAnchor="middle"))
        return d

    max_u = max(float(p.total_con_iva_usd) for p in top) or 1.0
    is_tall = height >= 180.0
    pad_l = 14.0 if is_tall else 12.0
    pad_r = 14.0 if is_tall else 12.0
    pad_t = 14.0 if is_tall else 12.0
    row_h = (height - pad_t - 10.0) / len(top)
    bar_max_w = width - pad_l - pad_r

    shades = [
        C_PRIMARY,
        colors.HexColor("#334155"),
        colors.HexColor("#475569"),
        colors.HexColor("#64748B"),
        colors.HexColor("#7C8BA1"),
        colors.HexColor("#94A3B8"),
    ]

    for idx, p in enumerate(top):
        y_top = height - pad_t - idx * row_h
        titulo = p.pelicula_titulo[:48] + ("…" if len(p.pelicula_titulo) > 48 else "")
        fmts = f" ({', '.join(p.formatos)})" if p.formatos else ""
        usd = float(p.total_con_iva_usd)
        pct = float(p.porcentaje_participacion)
        ocup = float(p.ocupacion_pct)

        # Línea de texto superior
        d.add(
            String(
                pad_l,
                y_top - (9.0 if is_tall else 7.5),
                f"{idx + 1}. {titulo}{fmts}",
                fontName="Helvetica-Bold" if idx == 0 else "Helvetica",
                fontSize=8.2 if is_tall else 7.4,
                fillColor=C_HEADING,
            )
        )
        d.add(
            String(
                width - pad_r,
                y_top - (9.0 if is_tall else 7.5),
                f"{p.boletos_vendidos:,} bol. ({ocup:.0f}% ocup.)  ·  {_fmt_usd(usd)}  ({pct:.1f}%)",
                fontName="Helvetica-Bold" if idx == 0 else "Helvetica",
                fontSize=8.0 if is_tall else 7.2,
                fillColor=C_PRIMARY if idx == 0 else C_HEADING,
                textAnchor="end",
            )
        )

        # Pista y barra proporcional
        bar_h = 8.0 if is_tall else 5.5
        by = y_top - (21.0 if is_tall else 16.5)
        d.add(Rect(pad_l, by, bar_max_w, bar_h, fillColor=colors.HexColor("#E2E8F0"), strokeColor=None, rx=2.5, ry=2.5))
        bw = max(4.0, bar_max_w * (usd / max_u))
        d.add(Rect(pad_l, by, bw, bar_h, fillColor=shades[min(idx, len(shades) - 1)], strokeColor=None, rx=2.5, ry=2.5))

    return d
