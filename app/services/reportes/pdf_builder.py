from __future__ import annotations

from datetime import datetime
from io import BytesIO
from pathlib import Path
from typing import Any, Sequence
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    CondPageBreak,
    HRFlowable,
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# Tokens oficiales Cines Unidos (brands/cines-unidos.md)
C_PRIMARY = colors.HexColor("#C00A25")
C_SECONDARY = colors.HexColor("#4A1520")
C_ACCENT = colors.HexColor("#E4002B")
C_SUCCESS = colors.HexColor("#15803D")
C_WARNING = colors.HexColor("#B45309")
C_DANGER = colors.HexColor("#991B1B")
C_PAGE = colors.HexColor("#FBFCFC")
C_ALT = colors.HexColor("#F8FAFC")
C_TOTAL = colors.HexColor("#F1F5F9")
C_BORDER = colors.HexColor("#D0D5DD")
C_HEADING = colors.HexColor("#0F172A")
C_TEXT = colors.HexColor("#1E293B")
C_MUTED = colors.HexColor("#475569")

TONE_COLOR_MAP = {
    "primary": C_PRIMARY,
    "secondary": C_SECONDARY,
    "success": C_SUCCESS,
    "warning": C_WARNING,
    "danger": C_DANGER,
    "neutral": C_MUTED,
}


def _logo_path() -> Path | None:
    root = Path(__file__).resolve().parents[3]
    for candidate in ("images.png", "images (1).png", "frontend/public/logo.png"):
        p = root / candidate
        if p.exists():
            return p
    return None


def _esc(val: Any) -> str:
    if val is None or val == "":
        return "—"
    # Normaliza glifos Unicode sin soporte en Helvetica estándar (evita cuadros '■')
    s = (
        str(val)
        .replace("₂", "2")
        .replace("₃", "3")
        .replace("²", "2")
        .replace("³", "3")
        .replace("≥", ">=")
        .replace("≤", "<=")
        .replace("→", "->")
        .replace("✓", "OK")
    )
    return escape(s).replace("\n", "<br/>")


class _NumberedCanvas(rl_canvas.Canvas):
    """Canvas que dibuja encabezado fino superior y pie con 'Página X de Y'."""

    def __init__(self, *args: Any, footer_left: str = "", **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict[str, Any]] = []
        self._footer_left = footer_left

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
        margin = 10 * mm

        # Línea superior roja fina (2pt)
        self.saveState()
        self.setStrokeColor(C_PRIMARY)
        self.setLineWidth(2)
        self.line(0, h - 1, w, h - 1)

        # Pie de página con separador sutil
        y_line = 10 * mm
        self.setStrokeColor(C_BORDER)
        self.setLineWidth(0.5)
        self.line(margin, y_line, w - margin, y_line)

        self.setFont("Helvetica", 7.4)
        self.setFillColor(C_MUTED)
        self.drawString(margin, 6.2 * mm, self._footer_left)
        self.drawRightString(w - margin, 6.2 * mm, f"Página {self._pageNumber} de {page_count}")
        self.restoreState()


class CinesPdfBuilder:
    """Constructor ejecutivo de reportes PDF corporativos Cines Unidos (ReportLab)."""

    def __init__(
        self,
        *,
        title: str,
        subtitle: str,
        filtros: str = "Todos los registros",
        autor: str = "Sistema Cines Unidos Operaciones",
        is_landscape: bool = True,
        extra_meta: str | None = None,
    ) -> None:
        self.pagesize = landscape(A4) if is_landscape else A4
        self.margin = 10 * mm
        self.content_width = self.pagesize[0] - 2 * self.margin
        self.generated_at = datetime.now()
        self.footer_left = (
            f"Cines Unidos · Operaciones del Circuito · Generado {self.generated_at.strftime('%d/%m/%Y %H:%M')}"
        )

        # Estilos tipográficos
        self.s_h1 = ParagraphStyle(
            "cu_h1",
            fontName="Helvetica-Bold",
            fontSize=15,
            leading=18,
            textColor=C_HEADING,
        )
        self.s_h2 = ParagraphStyle(
            "cu_h2",
            fontName="Helvetica-Bold",
            fontSize=10.5,
            leading=13,
            textColor=C_SECONDARY,
            spaceBefore=5,
            spaceAfter=3.5,
        )
        self.s_meta = ParagraphStyle(
            "cu_meta",
            fontName="Helvetica",
            fontSize=8,
            leading=11,
            textColor=C_MUTED,
        )
        self.s_cell = ParagraphStyle(
            "cu_cell",
            fontName="Helvetica",
            fontSize=7.8,
            leading=10.2,
            textColor=C_TEXT,
        )
        self.s_cell_bold = ParagraphStyle(
            "cu_cell_bold",
            fontName="Helvetica-Bold",
            fontSize=7.8,
            leading=10.2,
            textColor=C_HEADING,
        )
        self.s_cell_right = ParagraphStyle(
            "cu_cell_right",
            parent=self.s_cell,
            alignment=TA_RIGHT,
        )
        self.s_cell_center = ParagraphStyle(
            "cu_cell_center",
            parent=self.s_cell,
            alignment=TA_CENTER,
        )
        self.s_th = ParagraphStyle(
            "cu_th",
            fontName="Helvetica-Bold",
            fontSize=7.8,
            leading=10,
            textColor=colors.white,
        )
        self.s_th_right = ParagraphStyle("cu_th_right", parent=self.s_th, alignment=TA_RIGHT)
        self.s_th_center = ParagraphStyle("cu_th_center", parent=self.s_th, alignment=TA_CENTER)
        self.s_kpi_lbl = ParagraphStyle(
            "cu_kpi_lbl",
            fontName="Helvetica-Bold",
            fontSize=7,
            leading=9,
            textColor=C_MUTED,
        )
        self.s_kpi_val = ParagraphStyle(
            "cu_kpi_val",
            fontName="Helvetica-Bold",
            fontSize=13,
            leading=16,
            textColor=C_HEADING,
        )
        self.s_kpi_note = ParagraphStyle(
            "cu_kpi_note",
            fontName="Helvetica",
            fontSize=7,
            leading=9,
            textColor=C_MUTED,
        )

        self.elements: list[Any] = []
        self._add_header(title=title, subtitle=subtitle, filtros=filtros, autor=autor, extra_meta=extra_meta)

    def _add_header(
        self,
        *,
        title: str,
        subtitle: str,
        filtros: str,
        autor: str,
        extra_meta: str | None,
    ) -> None:
        meta_parts = [
            f"Fecha: {self.generated_at.strftime('%d/%m/%Y %H:%M')}",
            f"Emitido por: {_esc(autor)}",
            f"Filtros: {_esc(filtros)}",
        ]
        if extra_meta:
            meta_parts.append(_esc(extra_meta))

        title_block = [
            Paragraph(_esc(title), self.s_h1),
            Spacer(1, 2),
            Paragraph(_esc(subtitle), ParagraphStyle("cu_sub", parent=self.s_meta, fontSize=8.8, textColor=C_TEXT)),
            Spacer(1, 3),
            Paragraph(" · ".join(meta_parts), self.s_meta),
        ]

        logo = _logo_path()
        if logo is not None:
            logo_img = Image(str(logo), width=18 * mm, height=18 * mm, kind="proportional")
            hdr_tbl = Table(
                [[logo_img, title_block]],
                colWidths=[22 * mm, self.content_width - 22 * mm],
            )
            hdr_tbl.setStyle(
                TableStyle(
                    [
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 0),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                        ("TOPPADDING", (0, 0), (-1, -1), 0),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ]
                )
            )
            self.elements.append(hdr_tbl)
        else:
            self.elements.extend(title_block)

        self.elements.append(
            HRFlowable(width="100%", thickness=2.2, color=C_ACCENT, spaceBefore=3, spaceAfter=8)
        )

    def add_section_title(self, text: str) -> None:
        # Evita títulos huérfanos sin impedir que tablas largas empiecen en la hoja actual
        self.elements.append(CondPageBreak(32 * mm))
        self.elements.append(Paragraph(_esc(text), self.s_h2))

    def add_smart_page_break(self, min_height_mm: float = 55.0) -> None:
        """Salto de página adaptativo: solo salta si no queda espacio útil suficiente en la hoja actual."""
        self.elements.append(CondPageBreak(min_height_mm * mm))

    def add_kpis(self, items: Sequence[tuple[str, str, str, str]]) -> None:
        """Agrega fila de 3 a 6 tarjetas KPI: (etiqueta, valor, nota, tono)."""
        if not items:
            return
        n = len(items)
        gap = 3 * mm
        card_w = (self.content_width - gap * (n - 1)) / n

        row_cells: list[Any] = []
        col_widths: list[float] = []
        for idx, (label, value, note, tone) in enumerate(items):
            accent = TONE_COLOR_MAP.get(tone, C_PRIMARY)
            inner = Table(
                [
                    [Paragraph(_esc(label.upper()), self.s_kpi_lbl)],
                    [Paragraph(_esc(value), self.s_kpi_val)],
                    [Paragraph(_esc(note), self.s_kpi_note)],
                ],
                colWidths=[card_w - 6 * mm],
            )
            inner.setStyle(
                TableStyle(
                    [
                        ("LEFTPADDING", (0, 0), (-1, -1), 3 * mm),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 3 * mm),
                        ("TOPPADDING", (0, 0), (0, 0), 2.5 * mm),
                        ("BOTTOMPADDING", (0, 0), (0, 0), 1),
                        ("TOPPADDING", (0, 1), (0, 1), 1),
                        ("BOTTOMPADDING", (0, 1), (0, 1), 1),
                        ("TOPPADDING", (0, 2), (0, 2), 0),
                        ("BOTTOMPADDING", (0, 2), (0, 2), 2.5 * mm),
                    ]
                )
            )
            row_cells.append(inner)
            col_widths.append(card_w)
            if idx < n - 1:
                row_cells.append("")
                col_widths.append(gap)

        outer = Table([row_cells], colWidths=col_widths)
        outer_style: list[Any] = [
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 0),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ]
        # Iguala la altura visual de todas las tarjetas KPI aunque alguna nota tenga 2 líneas
        for idx, (_, _, _, tone) in enumerate(items):
            col_i = idx * 2
            accent = TONE_COLOR_MAP.get(tone, C_PRIMARY)
            outer_style.extend(
                [
                    ("BACKGROUND", (col_i, 0), (col_i, 0), C_PAGE),
                    ("BOX", (col_i, 0), (col_i, 0), 0.5, C_BORDER),
                    ("LINEABOVE", (col_i, 0), (col_i, 0), 2.2, accent),
                ]
            )
        outer.setStyle(TableStyle(outer_style))
        self.elements.append(outer)
        self.elements.append(Spacer(1, 5))

    def add_callout(self, title: str, text: str, tone: str = "warning") -> None:
        accent = TONE_COLOR_MAP.get(tone, C_WARNING)
        bg = colors.HexColor("#FEF3C7") if tone == "warning" else (
            colors.HexColor("#FEE2E2") if tone == "danger" else (
                colors.HexColor("#DCFCE7") if tone == "success" else C_ALT
            )
        )
        tbl = Table(
            [[Paragraph(f"<b>{_esc(title)}:</b> {_esc(text)}", self.s_cell)]],
            colWidths=[self.content_width],
        )
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), bg),
                    ("LINEBEFORE", (0, 0), (0, -1), 3, accent),
                    ("BOX", (0, 0), (-1, -1), 0.4, C_BORDER),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        self.elements.append(tbl)
        self.elements.append(Spacer(1, 6))

    def add_kv_grid(self, pairs: Sequence[tuple[str, Any]], cols: int = 2) -> None:
        """Agrega una ficha de metadatos en 2 o 3 columnas."""
        if not pairs:
            return
        rows_data: list[list[Any]] = []
        col_w = self.content_width / cols
        for i in range(0, len(pairs), cols):
            chunk = pairs[i : i + cols]
            row: list[Any] = []
            for k, v in chunk:
                row.append(
                    Paragraph(
                        f"<font color='#475569' size='7'><b>{_esc(k).upper()}</b></font><br/>"
                        f"<font color='#0F172A' size='8.5'>{_esc(v)}</font>",
                        self.s_cell,
                    )
                )
            while len(row) < cols:
                row.append("")
            rows_data.append(row)

        tbl = Table(rows_data, colWidths=[col_w] * cols)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), C_PAGE),
                    ("GRID", (0, 0), (-1, -1), 0.4, C_BORDER),
                    ("LEFTPADDING", (0, 0), (-1, -1), 7),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        self.elements.append(tbl)
        self.elements.append(Spacer(1, 6))

    def add_table(
        self,
        headers: Sequence[str],
        rows: Sequence[Sequence[Any]],
        *,
        width_ratios: Sequence[float],
        aligns: Sequence[str] | None = None,
        totals_row: Sequence[Any] | None = None,
        auto_fit: bool = True,
    ) -> None:
        """Agrega tabla ejecutiva responsive al ancho útil completo con encabezado repetible y totales."""
        n_cols = len(headers)
        effective_ratios = list(width_ratios)
        if auto_fit and n_cols > 1 and rows and len(effective_ratios) == n_cols:
            # Mezcla suave (75% proporción base + 25% peso real del contenido) para aprovechar 100% del ancho
            sample_rows = rows[:60]
            content_weights: list[float] = []
            for ci in range(n_cols):
                h_len = len(str(headers[ci]))
                max_cell = h_len
                for r in sample_rows:
                    if ci < len(r) and r[ci] is not None:
                        longest_line = max((len(line) for line in str(r[ci]).splitlines()), default=0)
                        if longest_line > max_cell:
                            max_cell = longest_line
                content_weights.append(float(max(6, min(max_cell, 46))))
            sum_base = sum(effective_ratios) or 1.0
            sum_cont = sum(content_weights) or 1.0
            blended: list[float] = []
            for ci in range(n_cols):
                base_share = effective_ratios[ci] / sum_base
                cont_share = content_weights[ci] / sum_cont
                # Piso mínimo basado en longitud del encabezado para evitar quiebres incómodos
                min_share = max(0.045, min(0.14, (len(str(headers[ci])) + 3) * 0.0042))
                blended.append(max(min_share, 0.75 * base_share + 0.25 * cont_share))
            effective_ratios = blended

        total_ratio = sum(effective_ratios) or 1.0
        col_widths = [self.content_width * (r / total_ratio) for r in effective_ratios]

        def _th_style(i: int) -> ParagraphStyle:
            a = aligns[i] if aligns and i < len(aligns) else "left"
            if a == "right":
                return self.s_th_right
            if a == "center":
                return self.s_th_center
            return self.s_th

        def _td_style(i: int, bold: bool = False) -> ParagraphStyle:
            a = aligns[i] if aligns and i < len(aligns) else "left"
            if bold:
                return ParagraphStyle(
                    f"cu_b_{a}",
                    parent=self.s_cell_bold,
                    alignment=TA_RIGHT if a == "right" else (TA_CENTER if a == "center" else TA_LEFT),
                )
            if a == "right":
                return self.s_cell_right
            if a == "center":
                return self.s_cell_center
            return self.s_cell

        data: list[list[Any]] = [
            [Paragraph(_esc(h), _th_style(i)) for i, h in enumerate(headers)]
        ]

        if not rows:
            data.append(
                [Paragraph("<i>Sin registros para los filtros aplicados.</i>", self.s_meta)]
                + [""] * (len(headers) - 1)
            )
        else:
            for r in rows:
                data.append([Paragraph(_esc(v), _td_style(i)) for i, v in enumerate(r)])
            if totals_row is not None:
                data.append([Paragraph(_esc(v), _td_style(i, bold=True)) for i, v in enumerate(totals_row)])

        tbl = Table(data, colWidths=col_widths, repeatRows=1)
        style_cmds: list[Any] = [
            ("BACKGROUND", (0, 0), (-1, 0), C_SECONDARY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 4.5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4.5),
            ("TOPPADDING", (0, 0), (-1, 0), 5),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 5),
            ("TOPPADDING", (0, 1), (-1, -1), 3.8),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 3.8),
        ]

        if not rows:
            style_cmds.append(("SPAN", (0, 1), (-1, 1)))
            style_cmds.append(("ALIGN", (0, 1), (-1, 1), "CENTER"))
        else:
            body_end = len(data) - (2 if totals_row is not None else 1)
            if body_end >= 1:
                style_cmds.append(("ROWBACKGROUNDS", (0, 1), (-1, body_end), [colors.white, C_ALT]))
            if totals_row is not None:
                t_idx = len(data) - 1
                style_cmds.append(("BACKGROUND", (0, t_idx), (-1, t_idx), C_TOTAL))
                style_cmds.append(("LINEABOVE", (0, t_idx), (-1, t_idx), 1.2, C_SECONDARY))

        tbl.setStyle(TableStyle(style_cmds))
        self.elements.append(tbl)
        self.elements.append(Spacer(1, 6))

    def to_bytes(self) -> bytes:
        buf = BytesIO()
        doc = SimpleDocTemplate(
            buf,
            pagesize=self.pagesize,
            leftMargin=self.margin,
            rightMargin=self.margin,
            topMargin=10 * mm,
            bottomMargin=13.5 * mm,
            title="Reporte Ejecutivo — Cines Unidos Operaciones",
            author="Cines Unidos Operaciones",
        )
        footer_left = self.footer_left
        doc.build(
            self.elements,
            canvasmaker=lambda *a, **kw: _NumberedCanvas(*a, footer_left=footer_left, **kw),
        )
        return buf.getvalue()
