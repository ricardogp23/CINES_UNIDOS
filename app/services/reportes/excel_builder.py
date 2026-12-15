from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from io import BytesIO
from typing import Any, Sequence

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

# Identidad oficial Cines Unidos (brands/cines-unidos.md)
HEX_PRIMARY = "C00A25"
HEX_SECONDARY = "4A1520"
HEX_ACCENT = "E4002B"
HEX_SUCCESS = "15803D"
HEX_WARNING = "B45309"
HEX_DANGER = "991B1B"
HEX_PAGE = "FBFCFC"
HEX_SURFACE = "FFFFFF"
HEX_ALT = "F8FAFC"
HEX_TOTAL = "F1F5F9"
HEX_BORDER = "D0D5DD"
HEX_TEXT = "1E293B"
HEX_HEADING = "0F172A"
HEX_MUTED = "475569"

FMT_USD = '"$"#,##0.00'
FMT_BS = '"Bs. "#,##0.00'
FMT_INT = "#,##0"
FMT_DEC = "#,##0.0"


def _thin_border(color: str = HEX_BORDER) -> Border:
    side = Side(style="thin", color=color)
    return Border(left=side, right=side, top=side, bottom=side)


def _total_border() -> Border:
    top = Side(style="medium", color=HEX_SECONDARY)
    bottom = Side(style="double", color=HEX_SECONDARY)
    thin = Side(style="thin", color=HEX_BORDER)
    return Border(left=thin, right=thin, top=top, bottom=bottom)


def fmt_fecha(dt: datetime | None, with_time: bool = True) -> str:
    if dt is None:
        return "—"
    return dt.strftime("%d/%m/%Y %H:%M" if with_time else "%d/%m/%Y")


def to_float(val: Decimal | float | int | None) -> float:
    if val is None:
        return 0.0
    return float(val)


class CinesExcelBuilder:
    """Generador corporativo de libros Excel (.xlsx) para Cines Unidos."""

    def __init__(self) -> None:
        self.wb = Workbook()
        # Quitamos la hoja vacía inicial cuando se agregue la primera
        self._has_sheets = False

    def new_sheet(
        self,
        title: str,
        *,
        banner_title: str,
        subtitle: str,
        total_cols: int,
        kpis: Sequence[tuple[str, Any, str | None]] | None = None,
    ) -> tuple[Worksheet, int]:
        """Crea una hoja membretada y devuelve (worksheet, next_row)."""
        clean_title = title[:31].replace("/", "-").replace("\\", "-").replace(":", "-")
        if not self._has_sheets:
            ws = self.wb.active
            assert ws is not None
            ws.title = clean_title
            self._has_sheets = True
        else:
            ws = self.wb.create_sheet(title=clean_title)

        ws.views.sheetView[0].showGridLines = True
        last_col = get_column_letter(max(total_cols, 4))

        # Fila 1: Cabecera corporativa burdeos
        ws.merge_cells(f"A1:{last_col}1")
        ws["A1"] = f"CINES UNIDOS — {banner_title.upper()}"
        ws["A1"].font = Font(name="Calibri", size=13, bold=True, color="FFFFFF")
        ws["A1"].fill = PatternFill("solid", fgColor=HEX_SECONDARY)
        ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
        ws.row_dimensions[1].height = 30

        # Fila 2: Franja de acento rojo marca
        ws.merge_cells(f"A2:{last_col}2")
        ws["A2"].fill = PatternFill("solid", fgColor=HEX_ACCENT)
        ws.row_dimensions[2].height = 4

        # Fila 3: Subtítulo / filtros y fecha
        ws.merge_cells(f"A3:{last_col}3")
        ws["A3"] = subtitle
        ws["A3"].font = Font(name="Calibri", size=9.5, color=HEX_MUTED)
        ws["A3"].fill = PatternFill("solid", fgColor=HEX_PAGE)
        ws["A3"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
        ws.row_dimensions[3].height = 20

        next_row = 5

        # Bloque opcional de KPIs ejecutivos (2 filas: etiqueta + valor)
        if kpis:
            col_cursor = 1
            for label, value, num_fmt in kpis:
                cell_lbl = ws.cell(row=next_row, column=col_cursor, value=label)
                cell_lbl.font = Font(name="Calibri", size=8.5, bold=True, color=HEX_MUTED)
                cell_lbl.fill = PatternFill("solid", fgColor=HEX_ALT)
                cell_lbl.alignment = Alignment(horizontal="left", vertical="center", indent=1)
                cell_lbl.border = Border(
                    top=Side(style="medium", color=HEX_PRIMARY),
                    left=Side(style="thin", color=HEX_BORDER),
                    right=Side(style="thin", color=HEX_BORDER),
                )

                cell_val = ws.cell(row=next_row + 1, column=col_cursor, value=value)
                cell_val.font = Font(name="Calibri", size=12, bold=True, color=HEX_HEADING)
                cell_val.fill = PatternFill("solid", fgColor=HEX_SURFACE)
                cell_val.alignment = Alignment(
                    horizontal="right" if isinstance(value, (int, float, Decimal)) else "left",
                    vertical="center",
                    indent=1,
                )
                if num_fmt:
                    cell_val.number_format = num_fmt
                cell_val.border = Border(
                    bottom=Side(style="thin", color=HEX_BORDER),
                    left=Side(style="thin", color=HEX_BORDER),
                    right=Side(style="thin", color=HEX_BORDER),
                )
                col_cursor += 1
            ws.row_dimensions[next_row].height = 17
            ws.row_dimensions[next_row + 1].height = 24
            next_row += 3

        return ws, next_row

    def write_table(
        self,
        ws: Worksheet,
        start_row: int,
        headers: Sequence[str],
        rows: Sequence[Sequence[Any]],
        *,
        col_widths: Sequence[float] | None = None,
        col_aligns: Sequence[str] | None = None,
        col_formats: Sequence[str | None] | None = None,
        totals_row: Sequence[Any] | None = None,
        freeze: bool = True,
        autofilter: bool = True,
    ) -> int:
        """Escribe una tabla profesional y devuelve la fila siguiente disponible."""
        border = _thin_border()
        header_fill = PatternFill("solid", fgColor=HEX_SECONDARY)
        alt_fill = PatternFill("solid", fgColor=HEX_ALT)
        total_fill = PatternFill("solid", fgColor=HEX_TOTAL)

        for idx, text in enumerate(headers, start=1):
            c = ws.cell(row=start_row, column=idx, value=text)
            c.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
            c.fill = header_fill
            align = col_aligns[idx - 1] if col_aligns and idx - 1 < len(col_aligns) else "left"
            c.alignment = Alignment(horizontal=align, vertical="center", wrap_text=True)
            c.border = border
        ws.row_dimensions[start_row].height = 24

        row_idx = start_row + 1
        for r_num, row_data in enumerate(rows):
            is_alt = r_num % 2 == 1
            for c_idx, val in enumerate(row_data, start=1):
                c = ws.cell(row=row_idx, column=c_idx, value=val)
                c.font = Font(name="Calibri", size=9.5, color=HEX_TEXT)
                if is_alt:
                    c.fill = alt_fill
                align = (
                    col_aligns[c_idx - 1]
                    if col_aligns and c_idx - 1 < len(col_aligns)
                    else ("right" if isinstance(val, (int, float, Decimal)) else "left")
                )
                c.alignment = Alignment(horizontal=align, vertical="top", wrap_text=True)
                if col_formats and c_idx - 1 < len(col_formats) and col_formats[c_idx - 1]:
                    c.number_format = col_formats[c_idx - 1] or "General"
                c.border = border
            ws.row_dimensions[row_idx].height = 20
            row_idx += 1

        if not rows:
            last_col = get_column_letter(len(headers))
            ws.merge_cells(f"A{row_idx}:{last_col}{row_idx}")
            c = ws.cell(row=row_idx, column=1, value="Sin registros para los filtros aplicados.")
            c.font = Font(name="Calibri", size=9.5, italic=True, color=HEX_MUTED)
            c.alignment = Alignment(horizontal="center", vertical="center")
            ws.row_dimensions[row_idx].height = 24
            row_idx += 1

        last_data_row = max(row_idx - 1, start_row)

        if totals_row is not None and rows:
            t_border = _total_border()
            for c_idx, val in enumerate(totals_row, start=1):
                c = ws.cell(row=row_idx, column=c_idx, value=val)
                c.font = Font(name="Calibri", size=10, bold=True, color=HEX_HEADING)
                c.fill = total_fill
                align = (
                    col_aligns[c_idx - 1]
                    if col_aligns and c_idx - 1 < len(col_aligns)
                    else ("right" if isinstance(val, (int, float, Decimal)) else "left")
                )
                c.alignment = Alignment(horizontal=align, vertical="center")
                if col_formats and c_idx - 1 < len(col_formats) and col_formats[c_idx - 1]:
                    c.number_format = col_formats[c_idx - 1] or "General"
                c.border = t_border
            ws.row_dimensions[row_idx].height = 24
            row_idx += 1

        if freeze:
            ws.freeze_panes = f"A{start_row + 1}"
        if autofilter and rows:
            ws.auto_filter.ref = f"A{start_row}:{get_column_letter(len(headers))}{last_data_row}"

        if col_widths:
            for idx, width in enumerate(col_widths, start=1):
                ws.column_dimensions[get_column_letter(idx)].width = width

        return row_idx + 1

    def to_bytes(self) -> bytes:
        buf = BytesIO()
        self.wb.save(buf)
        return buf.getvalue()
