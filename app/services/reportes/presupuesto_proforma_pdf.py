from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    HRFlowable,
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.schemas.eventos import EventoB2BDetalleOut

# Identidad visual oficial Cines Unidos (brands/cines-unidos.md)
C_PRIMARY = colors.HexColor("#C00A25")
C_SECONDARY = colors.HexColor("#4A1520")
C_ACCENT = colors.HexColor("#E4002B")
C_SUCCESS = colors.HexColor("#15803D")
C_WARNING = colors.HexColor("#B45309")
C_PAGE = colors.HexColor("#FBFCFC")
C_SURFACE = colors.HexColor("#FFFFFF")
C_TINT = colors.HexColor("#FDF2F4")
C_ALT = colors.HexColor("#F8FAFC")
C_BORDER = colors.HexColor("#D0D5DD")
C_BORDER_STRONG = colors.HexColor("#98A2B3")
C_HEADING = colors.HexColor("#0F172A")
C_TEXT = colors.HexColor("#1E293B")
C_MUTED = colors.HexColor("#475569")

TIPO_EVENTO_LABELS: dict[str, str] = {
    "cumpleanos": "Cumpleaños",
    "colegio": "Colegio / Escolar",
    "premiere": "Premiere / Prensa",
    "corporativo": "Evento Corporativo",
    "privado": "Función Privada",
}

ESTADO_EVENTO_LABELS: dict[str, str] = {
    "prospecto": "PROSPECTO",
    "cotizado": "COTIZADO",
    "anticipo_recibido": "ANTICIPO RECIBIDO",
    "confirmado": "CONFIRMADO",
    "ejecutado": "EJECUTADO",
    "cancelado": "CANCELADO",
}


def _esc(val: Any) -> str:
    if val is None or val == "":
        return "Sin dato"
    return escape(str(val)).replace("\n", "<br/>")


def _fmt_usd(val: Decimal | float | int) -> str:
    return f"${float(val):,.2f}"


def _fmt_bs(val: Decimal | float | int) -> str:
    s = f"{float(val):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {s}"


def _fmt_bcv(val: Decimal | float | int) -> str:
    s = f"{float(val):,.4f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {s}/USD"


def _logo_path() -> Path | None:
    root = Path(__file__).resolve().parents[3]
    for candidate in ("images.png", "images (1).png", "frontend/public/logo.png"):
        p = root / candidate
        if p.exists():
            return p
    return None


class _ProformaCanvas(rl_canvas.Canvas):
    """Canvas limpio para Proforma Comercial: línea superior fina y pie discreto con numeración."""

    def __init__(self, *args: Any, codigo: str = "", sede: str = "", **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict[str, Any]] = []
        self._codigo = codigo
        self._sede = sede

    def showPage(self) -> None:  # noqa: N802
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(num_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, page_count: int) -> None:
        w, h = self._pagesize
        margin = 14 * mm
        self.saveState()

        # Filete superior corporativo discreto (2.5pt)
        self.setFillColor(C_PRIMARY)
        self.rect(0, h - 2.5, w, 2.5, stroke=0, fill=1)

        # Pie de página de proforma comercial
        y_line = 12 * mm
        self.setStrokeColor(C_BORDER)
        self.setLineWidth(0.5)
        self.line(margin, y_line, w - margin, y_line)

        self.setFont("Helvetica", 7.2)
        self.setFillColor(C_MUTED)
        self.drawString(
            margin,
            7.8 * mm,
            f"Cines Unidos, C.A. · Proforma Comercial B2B {self._codigo} · {self._sede} · Documento no fiscal",
        )
        self.drawRightString(
            w - margin,
            7.8 * mm,
            f"Página {self._pageNumber} de {page_count}",
        )
        self.restoreState()


def build_presupuesto_proforma_pdf(
    det: EventoB2BDetalleOut,
    *,
    autor: str = "Dirección Comercial B2B",
) -> bytes:
    """Genera un PDF de Presupuesto Comercial estilo Proforma (estructura Venelectronics + marca Cines Unidos)."""
    buf = BytesIO()
    margin = 14 * mm
    page_w, _ = A4
    content_w = page_w - 2 * margin

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=13 * mm,
        bottomMargin=17 * mm,
        title=f"Presupuesto Comercial {det.codigo} — Cines Unidos",
        author=autor,
    )

    # Tipografía limpia con jerarquía comercial (Helvetica / Helvetica-Bold)
    s_title = ParagraphStyle(
        "proforma_title",
        fontName="Helvetica-Bold",
        fontSize=15.5,
        leading=18.5,
        textColor=C_HEADING,
    )
    s_sub = ParagraphStyle(
        "proforma_sub",
        fontName="Helvetica",
        fontSize=8.0,
        leading=11.0,
        textColor=C_MUTED,
    )
    s_code_badge = ParagraphStyle(
        "proforma_code",
        fontName="Helvetica-Bold",
        fontSize=10.5,
        leading=13,
        textColor=C_SURFACE,
        alignment=TA_CENTER,
    )
    s_meta_r = ParagraphStyle(
        "proforma_meta_r",
        fontName="Helvetica",
        fontSize=8.0,
        leading=11.5,
        textColor=C_MUTED,
        alignment=TA_RIGHT,
    )
    s_box_title = ParagraphStyle(
        "proforma_box_title",
        fontName="Helvetica-Bold",
        fontSize=7.5,
        leading=10,
        textColor=C_PRIMARY,
        spaceAfter=4,
    )
    s_box_body = ParagraphStyle(
        "proforma_box_body",
        fontName="Helvetica",
        fontSize=8.3,
        leading=12.0,
        textColor=C_TEXT,
    )
    s_th = ParagraphStyle(
        "proforma_th",
        fontName="Helvetica-Bold",
        fontSize=7.5,
        leading=10,
        textColor=C_SURFACE,
        alignment=TA_LEFT,
    )
    s_th_r = ParagraphStyle(
        "proforma_th_r",
        parent=s_th,
        alignment=TA_RIGHT,
    )
    s_td = ParagraphStyle(
        "proforma_td",
        fontName="Helvetica",
        fontSize=8.2,
        leading=11.2,
        textColor=C_TEXT,
        alignment=TA_LEFT,
    )
    s_td_r = ParagraphStyle(
        "proforma_td_r",
        parent=s_td,
        alignment=TA_RIGHT,
    )
    s_td_rubro = ParagraphStyle(
        "proforma_td_rubro",
        fontName="Helvetica-Bold",
        fontSize=7.2,
        leading=10,
        textColor=C_SECONDARY,
        alignment=TA_LEFT,
    )
    s_tot_lbl = ParagraphStyle(
        "proforma_tot_lbl",
        fontName="Helvetica",
        fontSize=8.3,
        leading=11,
        textColor=C_TEXT,
        alignment=TA_LEFT,
    )
    s_tot_val = ParagraphStyle(
        "proforma_tot_val",
        fontName="Helvetica-Bold",
        fontSize=8.5,
        leading=11,
        textColor=C_HEADING,
        alignment=TA_RIGHT,
    )
    s_tot_grand_l = ParagraphStyle(
        "proforma_tot_grand_l",
        fontName="Helvetica-Bold",
        fontSize=9.6,
        leading=12,
        textColor=C_SURFACE,
        alignment=TA_LEFT,
    )
    s_tot_grand_r = ParagraphStyle(
        "proforma_tot_grand_r",
        parent=s_tot_grand_l,
        alignment=TA_RIGHT,
    )
    s_tot_bs_l = ParagraphStyle(
        "proforma_tot_bs_l",
        fontName="Helvetica-Bold",
        fontSize=8.4,
        leading=11,
        textColor=C_PRIMARY,
        alignment=TA_LEFT,
    )
    s_tot_bs_r = ParagraphStyle(
        "proforma_tot_bs_r",
        parent=s_tot_bs_l,
        alignment=TA_RIGHT,
    )
    s_notes = ParagraphStyle(
        "proforma_notes",
        fontName="Helvetica",
        fontSize=7.7,
        leading=11.0,
        textColor=C_TEXT,
    )
    s_sig = ParagraphStyle(
        "proforma_sig",
        fontName="Helvetica",
        fontSize=7.8,
        leading=11.0,
        textColor=C_MUTED,
        alignment=TA_CENTER,
    )

    elements: list[Any] = []

    # --- 1. CABECERA PROFORMA (Blanca limpia + borde inferior acento carmesí) ---
    fecha_emision = det.created_at.date() if det.created_at else date.today()
    fecha_vence = fecha_emision + timedelta(days=det.validez_dias)

    left_stack: list[Any] = []
    lp = _logo_path()
    if lp is not None:
        img = Image(str(lp))
        aspect = img.imageWidth / float(img.imageHeight or 1)
        target_h = 13.0 * mm
        img.drawHeight = target_h
        img.drawWidth = min(target_h * aspect, 54 * mm)
        img.hAlign = "LEFT"
        left_stack.append(img)
        left_stack.append(Spacer(1, 2.2 * mm))

    left_stack.append(Paragraph("PRESUPUESTO COMERCIAL", s_title))
    left_stack.append(
        Paragraph(
            f"Cines Unidos, C.A. · RIF J-00007290-0 · Complejo {_esc(det.sede_nombre)} ({_esc(det.ciudad)})",
            s_sub,
        )
    )

    # Pill oscuro con código de presupuesto (idéntico al .cot-code de Venelectronics)
    code_pill = Table(
        [[Paragraph(_esc(det.codigo), s_code_badge)]],
        colWidths=[38 * mm],
    )
    code_pill.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), C_SECONDARY),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("ROUNDEDCORNERS", [3, 3, 3, 3]),
            ]
        )
    )
    code_pill.hAlign = "RIGHT"

    estado_lbl = ESTADO_EVENTO_LABELS.get(det.estado, det.estado.upper())
    right_stack = [
        code_pill,
        Spacer(1, 2 * mm),
        Paragraph(
            f"Emisión: <b>{fecha_emision.strftime('%d/%m/%Y')}</b> · Vence: <b>{fecha_vence.strftime('%d/%m/%Y')}</b><br/>"
            f"Tasa BCV oficial: <b>{_fmt_bcv(det.tasa_bcv)}</b><br/>"
            f"Estatus: <b>{_esc(estado_lbl)}</b>",
            s_meta_r,
        ),
    ]

    hdr_tbl = Table(
        [[left_stack, right_stack]],
        colWidths=[content_w * 0.58, content_w * 0.42],
    )
    hdr_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(hdr_tbl)
    elements.append(HRFlowable(width="100%", thickness=2.2, color=C_ACCENT, spaceBefore=2, spaceAfter=12))

    # --- 2. DOS CAJAS DE INFORMACIÓN LADO A LADO (Datos Cliente | Detalles Evento & Condiciones) ---
    cliente_principal = det.cliente_empresa or det.cliente_nombre
    cliente_lines = [
        f"<b>{_esc(cliente_principal)}</b>",
        f"RIF / Cédula: <b>{_esc(det.cliente_rif)}</b>",
        f"Contacto: {_esc(det.cliente_nombre)}",
        f"Teléfono: {_esc(det.cliente_telefono)} · Correo: {_esc(det.cliente_email)}",
    ]

    tipo_lbl = TIPO_EVENTO_LABELS.get(det.tipo_evento, det.tipo_evento)
    cond_lines = [
        f"Evento: <b>{_esc(det.titulo_evento)}</b> ({_esc(tipo_lbl)})",
        f"Fecha: <b>{det.fecha_evento.strftime('%d/%m/%Y')}</b> · Horario: <b>{_esc(det.hora_inicio)} – {_esc(det.hora_fin)} VET</b>",
        f"Sala: <b>{_esc(det.sala_nombre or 'Por asignar')}</b> · Aforo: <b>{det.asistentes_estimados} pers.</b> · {_esc(det.formato_proyeccion)}",
        f"Ejecutivo: <b>{_esc(det.responsable_nombre or autor)}</b> · Validez: <b>{det.validez_dias} días</b>",
    ]

    gap = 4 * mm
    box_w = (content_w - gap) / 2.0
    box_left = [
        Paragraph("DATOS DEL CLIENTE", s_box_title),
        Paragraph("<br/>".join(cliente_lines), s_box_body),
    ]
    box_right = [
        Paragraph("EVENTO Y CONDICIONES COMERCIALES", s_box_title),
        Paragraph("<br/>".join(cond_lines), s_box_body),
    ]

    info_tbl = Table(
        [[box_left, "", box_right]],
        colWidths=[box_w, gap, box_w],
    )
    info_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (0, 0), C_PAGE),
                ("BOX", (0, 0), (0, 0), 0.6, C_BORDER),
                ("TOPPADDING", (0, 0), (0, 0), 8),
                ("BOTTOMPADDING", (0, 0), (0, 0), 8),
                ("LEFTPADDING", (0, 0), (0, 0), 10),
                ("RIGHTPADDING", (0, 0), (0, 0), 10),
                ("BACKGROUND", (2, 0), (2, 0), C_PAGE),
                ("BOX", (2, 0), (2, 0), 0.6, C_BORDER),
                ("TOPPADDING", (2, 0), (2, 0), 8),
                ("BOTTOMPADDING", (2, 0), (2, 0), 8),
                ("LEFTPADDING", (2, 0), (2, 0), 10),
                ("RIGHTPADDING", (2, 0), (2, 0), 10),
            ]
        )
    )
    elements.append(info_tbl)
    elements.append(Spacer(1, 5.5 * mm))

    # --- 3. TABLA COMERCIAL DE PARTIDAS (ESTILO PROFORMA VENELECTRONICS) ---
    col_ratios = [0.38, 1.04, 2.48, 0.64, 0.94, 1.12, 1.25]
    ratio_sum = sum(col_ratios)
    col_widths = [content_w * (r / ratio_sum) for r in col_ratios]

    table_data: list[list[Any]] = [
        [
            Paragraph("#", s_th_r),
            Paragraph("RUBRO", s_th),
            Paragraph("DESCRIPCIÓN / CONCEPTO", s_th),
            Paragraph("CANT.", s_th_r),
            Paragraph("P. UNIT USD", s_th_r),
            Paragraph("SUBTOTAL USD", s_th_r),
            Paragraph("EQUIV. Bs. BCV", s_th_r),
        ]
    ]

    # Fila 01: Alquiler de sala
    sala_desc = (
        f"<b>Alquiler {_esc(det.sala_nombre or 'Sala Privada')}</b> "
        f"({_esc(det.hora_inicio)}–{_esc(det.hora_fin)} VET · {_esc(det.formato_proyeccion)})"
    )
    if det.pelicula_o_contenido:
        sala_desc += f"<br/><font size='7.4' color='#475569'>Contenido: {_esc(det.pelicula_o_contenido)}</font>"

    table_data.append(
        [
            Paragraph("01", s_td_r),
            Paragraph("SALA B2B", s_td_rubro),
            Paragraph(sala_desc, s_td),
            Paragraph("1", s_td_r),
            Paragraph(_fmt_usd(det.tarifa_sala_sin_iva_usd), s_td_r),
            Paragraph(f"<b>{_fmt_usd(det.tarifa_sala_sin_iva_usd)}</b>", s_td_r),
            Paragraph(_fmt_bs(det.tarifa_sala_sin_iva_usd * det.tasa_bcv), s_td_r),
        ]
    )

    # Filas 02..N: Combos de caramelería y servicios
    for idx, it in enumerate(det.items, start=2):
        rubro = "CARAMELERÍA" if it.categoria == "carameleria" else "SERVICIO"
        table_data.append(
            [
                Paragraph(f"{idx:02d}", s_td_r),
                Paragraph(rubro, s_td_rubro),
                Paragraph(f"<b>{_esc(it.descripcion)}</b>", s_td),
                Paragraph(str(it.cantidad), s_td_r),
                Paragraph(_fmt_usd(it.precio_unitario_sin_iva_usd), s_td_r),
                Paragraph(f"<b>{_fmt_usd(it.subtotal_sin_iva_usd)}</b>", s_td_r),
                Paragraph(_fmt_bs(it.subtotal_sin_iva_usd * det.tasa_bcv), s_td_r),
            ]
        )

    items_tbl = Table(table_data, colWidths=col_widths, repeatRows=1)
    item_styles: list[Any] = [
        ("BACKGROUND", (0, 0), (-1, 0), C_SECONDARY),
        ("LINEBELOW", (0, 0), (-1, 0), 1.8, C_ACCENT),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), 7),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 7),
        ("TOPPADDING", (0, 1), (-1, -1), 6.5),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 6.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("LINEBELOW", (0, 1), (-1, -1), 0.5, C_BORDER),
        ("BOX", (0, 0), (-1, -1), 0.6, C_BORDER),
    ]
    for row_idx in range(2, len(table_data), 2):
        item_styles.append(("BACKGROUND", (0, row_idx), (-1, row_idx), C_ALT))
    items_tbl.setStyle(TableStyle(item_styles))
    elements.append(items_tbl)
    elements.append(Spacer(1, 6 * mm))

    # --- 4. BLOQUE INFERIOR 2 COLUMNAS: CONDICIONES (IZQ) + CUADRO DE TOTALES PROFORMA (DER) ---
    tot_w = 80 * mm
    cond_w = content_w - tot_w - 5 * mm

    condiciones_html = (
        "<b>Condiciones Comerciales y Reserva de Sala</b><br/>"
        f"• Validez de esta proforma: <b>{det.validez_dias} días calendario</b> desde su emisión.<br/>"
        f"• El bloqueo firme de sala requiere anticipo del <b>{float(det.anticipo_requerido_pct):.0f}% "
        f"({_fmt_usd(det.anticipo_requerido_usd)})</b>.<br/>"
        "• El saldo restante debe cancelarse al menos <b>48 horas antes</b> del evento.<br/>"
        "• Pagos en bolívares se liquidan a la tasa oficial BCV vigente el día del pago.<br/>"
        f"• El material audiovisual (<b>{_esc(det.formato_proyeccion)}</b>) debe entregarse 24 h antes "
        "para prueba técnica en cabina."
    )
    if det.notas_operativas:
        condiciones_html += f"<br/><br/><b>Observaciones:</b> {_esc(det.notas_operativas)}"

    cond_box = Table(
        [[Paragraph(condiciones_html, s_notes)]],
        colWidths=[cond_w],
    )
    cond_box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), C_PAGE),
                ("LINEBEFORE", (0, 0), (0, -1), 2.8, C_PRIMARY),
                ("BOX", (0, 0), (-1, -1), 0.5, C_BORDER),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 9),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )

    tot_rows: list[list[Any]] = [
        [
            Paragraph("Base Imponible (Sin IVA)", s_tot_lbl),
            Paragraph(_fmt_usd(det.base_sin_iva_usd), s_tot_val),
        ],
        [
            Paragraph("IVA (16.00% Venezuela)", s_tot_lbl),
            Paragraph(_fmt_usd(det.iva_usd), s_tot_val),
        ],
        [
            Paragraph("TOTAL PRESUPUESTO USD", s_tot_grand_l),
            Paragraph(_fmt_usd(det.total_con_iva_usd), s_tot_grand_r),
        ],
        [
            Paragraph("TOTAL REF. Bs. (BCV)", s_tot_bs_l),
            Paragraph(_fmt_bs(det.total_con_iva_bs), s_tot_bs_r),
        ],
        [
            Paragraph(f"Anticipo requerido ({float(det.anticipo_requerido_pct):.0f}%)", s_tot_lbl),
            Paragraph(_fmt_usd(det.anticipo_requerido_usd), s_tot_val),
        ],
    ]
    if det.anticipo_pagado_usd > Decimal("0.00"):
        tot_rows.append(
            [
                Paragraph("Abonado a la fecha", s_tot_lbl),
                Paragraph(_fmt_usd(det.anticipo_pagado_usd), s_tot_val),
            ]
        )
        tot_rows.append(
            [
                Paragraph("Saldo pendiente por pagar", s_tot_lbl),
                Paragraph(_fmt_usd(det.saldo_pendiente_usd), s_tot_val),
            ]
        )

    tot_tbl = Table(tot_rows, colWidths=[tot_w * 0.62, tot_w * 0.38])
    tot_tbl.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 0.8, C_BORDER_STRONG),
                ("LINEBELOW", (0, 0), (-1, -2), 0.5, C_BORDER),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                # Fila TOTAL USD destacada (idéntico al .tot-row.grand de Venelectronics)
                ("BACKGROUND", (0, 2), (-1, 2), C_SECONDARY),
                ("TOPPADDING", (0, 2), (-1, 2), 7.5),
                ("BOTTOMPADDING", (0, 2), (-1, 2), 7.5),
                # Fila TOTAL REF. Bs. tintada (idéntico al .tot-row.bs de Venelectronics)
                ("BACKGROUND", (0, 3), (-1, 3), C_TINT),
                ("BACKGROUND", (0, 4), (-1, -1), C_PAGE),
            ]
        )
    )

    bottom_split = Table(
        [[cond_box, "", tot_tbl]],
        colWidths=[cond_w, 5 * mm, tot_w],
    )
    bottom_split.setStyle(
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
    elements.append(bottom_split)
    elements.append(Spacer(1, 10 * mm))

    # --- 5. BLOQUE DE APROBACIÓN Y FIRMAS COMERCIALES ---
    sig_tbl = Table(
        [
            [
                Paragraph(
                    f"_______________________________________<br/>"
                    f"<b>{_esc(det.responsable_nombre or autor)}</b><br/>"
                    f"Ejecutivo Comercial B2B · Cines Unidos",
                    s_sig,
                ),
                "",
                Paragraph(
                    f"_______________________________________<br/>"
                    f"<b>{_esc(cliente_principal)}</b><br/>"
                    f"Aprobación y Conformidad del Cliente",
                    s_sig,
                ),
            ]
        ],
        colWidths=[content_w * 0.44, content_w * 0.12, content_w * 0.44],
    )
    sig_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )
    elements.append(sig_tbl)

    doc.build(
        elements,
        canvasmaker=lambda *a, **kw: _ProformaCanvas(
            *a,
            codigo=det.codigo,
            sede=det.sede_nombre,
            **kw,
        ),
    )
    return buf.getvalue()
