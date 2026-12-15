from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import (
    AreaTurno,
    CategoriaProducto,
    EstadoOrdenTrabajo,
    EstadoTurno,
    TipoActivo,
    TipoMovimiento,
)
from app.models.inventario import Producto
from app.models.mantenimiento import Activo
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado
from app.schemas.inventario import EstadoStock
from app.services.activo_service import ActivoService
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.incidencia_service import IncidenciaService
from app.services.inventario_erp_service import InventarioERPService
from app.services.movimiento_service import MovimientoService
from app.services.orden_trabajo_service import OrdenTrabajoService
from app.services.producto_service import ProductoService
from app.services.reportes.excel_builder import (
    FMT_BS,
    FMT_DEC,
    FMT_INT,
    FMT_USD,
    CinesExcelBuilder,
    fmt_fecha,
    to_float,
)
from app.services.reportes.pdf_builder import CinesPdfBuilder
from app.services.turno_service import TurnoService

FormatoReporte = Literal["pdf", "excel"]

MIME_PDF = "application/pdf"
MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

EVENTO_LABELS = {
    "creacion": "Creación",
    "llamada": "Llamada",
    "whatsapp": "WhatsApp",
    "correo": "Correo electrónico",
    "visita": "Reunión / Visita",
    "cambio_estado": "Cambio Estado",
    "cierre": "Cierre",
    "prioridad": "Cambio Prioridad",
    "asignacion": "Asignación",
    "orden_creada": "Orden CMMS",
    "equipos": "Equipos",
    "nota": "Nota interna",
}


def _fmt_usd(val: Decimal | float | int | None) -> str:
    return f"${to_float(val):,.2f}"


def _fmt_bs(val: Decimal | float | int | None) -> str:
    return f"Bs. {to_float(val):,.2f}"


def _stamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M")


class ReporteService:
    """Servicio unificado de reportería ejecutiva (PDF ReportLab + Excel openpyxl)."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def _sedes_map(self) -> dict[int, Cine]:
        return {c.id: c for c in self.db.query(Cine).all()}

    def _salas_map(self) -> dict[int, Sala]:
        return {s.id: s for s in self.db.query(Sala).all()}

    def _empleados_map(self) -> dict[int, Empleado]:
        return {e.id: e for e in self.db.query(Empleado).all()}

    def _activos_map(self) -> dict[int, Activo]:
        return {a.id: a for a in self.db.query(Activo).all()}

    def _productos_map(self) -> dict[int, Producto]:
        return {p.id: p for p in self.db.query(Producto).all()}

    def _tasa_bcv_actual(self) -> tuple[float, str]:
        try:
            snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
            return float(snap.tasa_usd), f"Tasa BCV: Bs. {snap.tasa_usd:,.2f}/USD ({snap.fecha})"
        except Exception:
            return 0.0, "Tasa BCV: sin dato"

    def _sede_label(self, cine_id: int | None, sedes: dict[int, Cine]) -> str:
        if cine_id is None:
            return "Todas las sedes"
        c = sedes.get(cine_id)
        return c.nombre if c else f"Sede #{cine_id}"

    # ------------------------------------------------------------------
    # 1. INCIDENCIAS — FICHA INDIVIDUAL CON SEGUIMIENTO OPERATIVO
    # ------------------------------------------------------------------
    def exportar_ficha_incidencia(
        self,
        incidencia_id: int,
        *,
        formato: FormatoReporte,
        actor: Empleado,
    ) -> tuple[bytes, str, str]:
        svc = IncidenciaService.from_session(self.db)
        det = svc.obtener_incidencia(incidencia_id)
        codigo = f"INC-{det.id:05d}"

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws, row = eb.new_sheet(
                f"Ficha {codigo}",
                banner_title=f"FICHA DE INCIDENCIA {codigo}",
                subtitle=(
                    f"Sede: {det.sede_nombre or 'Sin sede'} · Sala: {det.sala_nombre or det.sala_id} · "
                    f"Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}"
                ),
                total_cols=6,
                kpis=[
                    ("Código", codigo, None),
                    ("Estatus", (det.estado_nombre or det.estado).upper(), None),
                    ("Prioridad", det.prioridad.upper(), None),
                    ("Gestiones", len(det.bitacora), FMT_INT),
                ],
            )
            eb.write_table(
                ws,
                row,
                ["Fecha / Hora", "Tipo de gestión", "Autor", "Estado anterior", "Estado nuevo", "Detalle / Mensaje"],
                [
                    [
                        fmt_fecha(ev.created_at),
                        EVENTO_LABELS.get(ev.tipo_evento, ev.tipo_evento),
                        ev.autor_nombre,
                        ev.estado_anterior or "—",
                        ev.estado_nuevo or "—",
                        ev.mensaje,
                    ]
                    for ev in det.bitacora
                ],
                col_widths=[18, 20, 24, 16, 16, 56],
            )
            return eb.to_bytes(), MIME_XLSX, f"ficha_{codigo}_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title=f"Ficha Ejecutiva de Incidencia — {codigo}",
            subtitle=det.asunto,
            filtros=f"Sede: {det.sede_nombre or 'Sin sede'} · Sala: {det.sala_nombre or det.sala_id}",
            autor=actor.nombre,
            is_landscape=False,
        )
        pdf.add_kpis(
            [
                ("Código", codigo, fmt_fecha(det.created_at, False), "primary"),
                ("Estatus", (det.estado_nombre or det.estado).upper(), "Flujo operativo", "secondary"),
                ("Prioridad", det.prioridad.upper(), "Nivel de atención", "danger" if det.prioridad == "alta" else "warning"),
                ("Seguimientos", str(len(det.bitacora)), "Gestiones registradas", "neutral"),
            ]
        )

        pdf.add_section_title("1. Datos oficiales del caso")
        pdf.add_kv_grid(
            [
                ("Sede / Complejo", f"{det.sede_nombre or 'Sin sede'}{f' ({det.sede_ciudad})' if det.sede_ciudad else ''}"),
                ("Sala afectada", det.sala_nombre or f"Sala #{det.sala_id}"),
                ("Reportado por", det.empleado_reporta_nombre or "—"),
                ("Responsable asignado", det.responsable_nombre or "Sin asignar"),
                ("Fecha de ingreso", fmt_fecha(det.created_at)),
                (
                    "Orden de trabajo CMMS",
                    f"OT #{det.orden_de_trabajo_id} ({det.orden_de_trabajo_estado or 'pendiente'})"
                    if det.orden_de_trabajo_id
                    else "Sin orden asociada",
                ),
            ],
            cols=2,
        )
        pdf.add_section_title("2. Descripción inicial")
        pdf.add_callout("Reporte original", det.descripcion, tone="neutral")

        if det.equipos_afectados:
            pdf.add_section_title("3. Equipos de sala afectados")
            pdf.add_table(
                ["Equipo / Modelo", "Tipo", "Referencia / Serial"],
                [[eq.modelo, eq.tipo, eq.serial_nota or "—"] for eq in det.equipos_afectados],
                width_ratios=[4, 2, 3],
            )

        pdf.add_section_title(f"4. Seguimiento operativo cronológico ({len(det.bitacora)})")
        pdf.add_table(
            ["Fecha", "Gestión", "Autor", "Transición", "Detalle"],
            [
                [
                    fmt_fecha(ev.created_at),
                    EVENTO_LABELS.get(ev.tipo_evento, ev.tipo_evento),
                    ev.autor_nombre,
                    f"{ev.estado_anterior} → {ev.estado_nuevo}"
                    if ev.estado_anterior and ev.estado_nuevo and ev.estado_anterior != ev.estado_nuevo
                    else "—",
                    ev.mensaje,
                ]
                for ev in det.bitacora
            ],
            width_ratios=[1.8, 1.6, 1.9, 1.8, 4.4],
        )
        return pdf.to_bytes(), MIME_PDF, f"ficha_{codigo}_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 2. CARAMELERÍA / PRODUCTOS VALORIZADO (USD + BS. BCV)
    # ------------------------------------------------------------------
    def exportar_productos(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
        categoria: CategoriaProducto | None = None,
        bajo_stock: bool | None = None,
        estado_stock: EstadoStock | None = None,
        q: str | None = None,
    ) -> tuple[bytes, str, str]:
        svc = ProductoService.from_session(self.db)
        consolidado = svc.listar_consolidado(
            cine_id=cine_id,
            categoria=categoria,
            bajo_stock=bajo_stock,
            estado_stock=estado_stock,
            q=q,
        )
        sedes = self._sedes_map()
        tasa_usd, bcv_meta = self._tasa_bcv_actual()

        filtros_parts: list[str] = [self._sede_label(cine_id, sedes)]
        if categoria:
            filtros_parts.append(f"Categoría: {categoria.value}")
        if estado_stock:
            filtros_parts.append(f"Stock: {estado_stock}")
        elif bajo_stock:
            filtros_parts.append("Solo stock bajo")
        if q:
            filtros_parts.append(f"Búsqueda: '{q}'")
        filtros_txt = " · ".join(filtros_parts)

        # Calcular valorización total por sede
        detalle_rows: list[list[object]] = []
        total_unidades = 0
        total_usd = 0.0
        total_bs = 0.0
        criticos_o_agotados = 0

        for item in consolidado.items:
            for s in item.sedes:
                precio_u = to_float(s.precio)
                precio_bs_u = to_float(s.precio_bs) if s.precio_bs else (precio_u * tasa_usd)
                val_usd = precio_u * s.stock_actual
                val_bs = precio_bs_u * s.stock_actual
                total_unidades += s.stock_actual
                total_usd += val_usd
                total_bs += val_bs
                if s.estado_stock in ("agotado", "critico"):
                    criticos_o_agotados += 1
                detalle_rows.append(
                    [
                        item.nombre,
                        item.categoria.value.capitalize(),
                        s.sede_nombre,
                        s.stock_deposito,
                        s.stock_carameleria,
                        s.stock_cuarto_frio,
                        s.stock_en_transito,
                        s.stock_actual,
                        s.stock_minimo,
                        s.estado_stock.upper(),
                        precio_u,
                        precio_bs_u,
                        val_usd,
                        val_bs,
                    ]
                )

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws1, r1 = eb.new_sheet(
                "Inventario Valorizado",
                banner_title="INVENTARIO DE CARAMELERÍA POR ALMACÉN (USD / BS.)",
                subtitle=f"{filtros_txt} · {bcv_meta} · Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}",
                total_cols=14,
                kpis=[
                    ("Productos únicos", consolidado.total_productos_unicos, FMT_INT),
                    ("Unidades físicas", total_unidades, FMT_INT),
                    ("En tránsito", consolidado.stock_en_transito_total, FMT_INT),
                    ("Valorización USD", total_usd, FMT_USD),
                    ("Valorización Bs.", total_bs, FMT_BS),
                ],
            )
            data_start = r1 + 1
            data_end = data_start + len(detalle_rows) - 1
            totals = (
                [
                    "TOTAL INVENTARIO",
                    "",
                    f"{len(detalle_rows)} reg.",
                    f"=SUM(D{data_start}:D{data_end})",
                    f"=SUM(E{data_start}:E{data_end})",
                    f"=SUM(F{data_start}:F{data_end})",
                    f"=SUM(G{data_start}:G{data_end})",
                    f"=SUM(H{data_start}:H{data_end})",
                    f"=SUM(I{data_start}:I{data_end})",
                    "",
                    "",
                    "",
                    f"=SUM(M{data_start}:M{data_end})",
                    f"=SUM(N{data_start}:N{data_end})",
                ]
                if detalle_rows
                else None
            )
            eb.write_table(
                ws1,
                r1,
                [
                    "Producto",
                    "Categoría",
                    "Sede",
                    "Depósito",
                    "Barra",
                    "C. Frío",
                    "En Tránsito",
                    "Total Físico",
                    "Stock Mín.",
                    "Estado",
                    "Precio USD",
                    "Precio Bs.",
                    "Total USD",
                    "Total Bs.",
                ],
                detalle_rows,
                col_widths=[28, 14, 22, 11, 10, 10, 11, 12, 11, 12, 12, 15, 14, 17],
                col_aligns=["left", "left", "left", "right", "right", "right", "right", "right", "right", "center", "right", "right", "right", "right"],
                col_formats=[None, None, None, FMT_INT, FMT_INT, FMT_INT, FMT_INT, FMT_INT, FMT_INT, None, FMT_USD, FMT_BS, FMT_USD, FMT_BS],
                totals_row=totals,
            )

            # Hoja 2: Resumen Consolidado por Producto
            ws2, r2 = eb.new_sheet(
                "Consolidado Red",
                banner_title="CONSOLIDADO DE CARAMELERÍA POR PRODUCTO",
                subtitle=f"{filtros_txt} · {bcv_meta}",
                total_cols=8,
            )
            eb.write_table(
                ws2,
                r2,
                ["Producto", "Categoría", "Sedes", "Stock red", "Mínimo red", "Agotado", "Crítico", "Estado general"],
                [
                    [
                        it.nombre,
                        it.categoria.value.capitalize(),
                        it.total_sedes,
                        it.stock_total,
                        it.stock_minimo_total,
                        it.sedes_agotado,
                        it.sedes_critico,
                        it.estado_general.upper(),
                    ]
                    for it in consolidado.items
                ],
                col_widths=[30, 16, 10, 13, 13, 12, 12, 16],
                col_aligns=["left", "left", "right", "right", "right", "right", "right", "center"],
                col_formats=[None, None, FMT_INT, FMT_INT, FMT_INT, FMT_INT, FMT_INT, None],
            )
            return eb.to_bytes(), MIME_XLSX, f"inventario_carameleria_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Reporte de Inventario de Caramelería Valorizado",
            subtitle="Existencias por sede, alertas de reposición y valorización en divisas y bolívares",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
            extra_meta=bcv_meta,
        )
        pdf.add_kpis(
            [
                ("Productos", str(consolidado.total_productos_unicos), f"{len(detalle_rows)} filas sede", "primary"),
                ("Unidades totales", f"{total_unidades:,}", "Stock disponible", "secondary"),
                ("Crítico / Agotado", str(criticos_o_agotados), "Requieren reposición", "danger" if criticos_o_agotados else "success"),
                ("Valorización USD", _fmt_usd(total_usd), "Precio catálogo", "primary"),
                ("Valorización Bs.", _fmt_bs(total_bs), "Referencia BCV", "neutral"),
            ]
        )
        if criticos_o_agotados > 0:
            pdf.add_callout(
                "Alerta de reposición",
                f"Se detectaron {criticos_o_agotados} registros de sede en estado crítico o agotado dentro de los filtros seleccionados.",
                tone="warning",
            )
        pdf.add_table(
            ["Producto", "Sede", "Dep.", "Barra", "Frío", "Trán.", "Total", "Estado", "Total USD", "Total Bs."],
            [
                [
                    r[0],
                    r[2],
                    f"{r[3]:,}",
                    f"{r[4]:,}",
                    f"{r[5]:,}",
                    f"{r[6]:,}",
                    f"{r[7]:,}",
                    r[9],
                    _fmt_usd(r[12]),  # type: ignore[arg-type]
                    _fmt_bs(r[13]),   # type: ignore[arg-type]
                ]
                for r in detalle_rows
            ],
            width_ratios=[2.7, 1.9, 0.7, 0.7, 0.6, 0.6, 0.7, 1.0, 1.2, 1.5],
            aligns=["left", "left", "right", "right", "right", "right", "right", "center", "right", "right"],
            totals_row=[
                "TOTAL",
                f"{len(detalle_rows)} reg.",
                "",
                "",
                "",
                f"{consolidado.stock_en_transito_total:,}",
                f"{total_unidades:,}",
                "",
                _fmt_usd(total_usd),
                _fmt_bs(total_bs),
            ],
        )
        return pdf.to_bytes(), MIME_PDF, f"inventario_carameleria_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 3. KARDEX DE MOVIMIENTOS POS
    # ------------------------------------------------------------------
    def exportar_movimientos(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
        producto_id: int | None = None,
        tipo: TipoMovimiento | None = None,
        empleado_id: int | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
    ) -> tuple[bytes, str, str]:
        svc = MovimientoService.from_session(self.db)
        page = svc.listar_movimientos(
            cine_id=cine_id,
            producto_id=producto_id,
            tipo=tipo,
            empleado_id=empleado_id,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            limit=2000,
            offset=0,
        )
        sedes = self._sedes_map()
        empleados = self._empleados_map()
        productos = self._productos_map()

        filtros_parts = [self._sede_label(cine_id, sedes)]
        if tipo:
            filtros_parts.append(f"Tipo: {tipo.value}")
        if producto_id:
            p = productos.get(producto_id)
            filtros_parts.append(f"Producto: {p.nombre if p else producto_id}")
        if fecha_desde or fecha_hasta:
            filtros_parts.append(f"Periodo: {fmt_fecha(fecha_desde, False)} a {fmt_fecha(fecha_hasta, False)}")
        filtros_txt = " · ".join(filtros_parts)

        entradas = sum(m.cantidad for m in page.items if m.tipo == TipoMovimiento.ENTRADA)
        salidas = sum(abs(m.cantidad) for m in page.items if m.tipo == TipoMovimiento.SALIDA)
        neto = entradas - salidas

        rows = [
            [
                f"MOV-{m.id:05d}",
                fmt_fecha(m.created_at),
                m.sede_nombre or self._sede_label(m.cine_id, sedes),
                m.producto_nombre or (productos[m.producto_id].nombre if m.producto_id in productos else f"#{m.producto_id}"),
                m.tipo.value.upper(),
                m.cantidad,
                empleados[m.empleado_id].nombre if m.empleado_id in empleados else f"Empleado #{m.empleado_id}",
            ]
            for m in page.items
        ]

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws, start_r = eb.new_sheet(
                "Movimientos POS",
                banner_title="KARDEX DE MOVIMIENTOS DE INVENTARIO Y POS",
                subtitle=f"{filtros_txt} · Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}",
                total_cols=7,
                kpis=[
                    ("Movimientos", len(rows), FMT_INT),
                    ("Entradas (+)", entradas, FMT_INT),
                    ("Salidas (-)", salidas, FMT_INT),
                    ("Balance neto", neto, FMT_INT),
                ],
            )
            eb.write_table(
                ws,
                start_r,
                ["Código", "Fecha / Hora", "Sede", "Producto", "Tipo", "Cantidad", "Registrado por"],
                rows,
                col_widths=[14, 18, 22, 30, 14, 13, 24],
                col_aligns=["left", "left", "left", "left", "center", "right", "left"],
                col_formats=[None, None, None, None, None, FMT_INT, None],
            )
            return eb.to_bytes(), MIME_XLSX, f"movimientos_pos_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Reporte Kardex de Movimientos POS e Inventario",
            subtitle="Auditoría de entradas, salidas de venta y ajustes manuales por sede",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Registros", str(len(rows)), "Movimientos filtrados", "primary"),
                ("Entradas", f"+{entradas:,}", "Unidades ingresadas", "success"),
                ("Salidas", f"-{salidas:,}", "Unidades despachadas", "warning"),
                ("Balance neto", f"{neto:+,}", "Entradas menos salidas", "neutral"),
            ]
        )
        pdf.add_table(
            ["Código", "Fecha / Hora", "Sede", "Producto", "Tipo", "Cantidad", "Responsable"],
            rows,
            width_ratios=[1.2, 1.7, 2.0, 2.8, 1.1, 1.0, 2.2],
            aligns=["left", "left", "left", "left", "center", "right", "left"],
        )
        return pdf.to_bytes(), MIME_PDF, f"movimientos_pos_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 4. EQUIPOS DE SALA (ACTIVOS CMMS)
    # ------------------------------------------------------------------
    def exportar_activos(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
        sala_id: int | None = None,
        tipo: TipoActivo | None = None,
    ) -> tuple[bytes, str, str]:
        svc = ActivoService.from_session(self.db)
        page = svc.listar_activos(sala_id=sala_id, tipo=tipo, limit=2000, offset=0)
        sedes = self._sedes_map()
        salas = self._salas_map()
        ahora = datetime.now(timezone.utc)

        items = page.items
        if cine_id is not None:
            items = [a for a in items if (salas.get(a.sala_id) and salas[a.sala_id].cine_id == cine_id)]

        filtros_parts = [self._sede_label(cine_id, sedes)]
        if sala_id:
            s = salas.get(sala_id)
            filtros_parts.append(f"Sala: {s.nombre if s else sala_id}")
        if tipo:
            filtros_parts.append(f"Tipo: {tipo.value}")
        filtros_txt = " · ".join(filtros_parts)

        vencidos = 0
        total_horas = 0
        rows: list[list[object]] = []
        for a in items:
            sala = salas.get(a.sala_id)
            sede = sedes.get(sala.cine_id) if sala else None
            total_horas += a.horas_uso
            estado_mtto = "Al día"
            if a.proximo_mantenimiento is None:
                estado_mtto = "Sin programar"
            else:
                pm = a.proximo_mantenimiento
                if pm.tzinfo is None:
                    pm = pm.replace(tzinfo=timezone.utc)
                if pm < ahora:
                    estado_mtto = "Vencido"
                    vencidos += 1
                elif (pm - ahora).days <= 14:
                    estado_mtto = "Próximo (<=14d)"
            rows.append(
                [
                    f"ACT-{a.id:04d}",
                    sede.nombre if sede else "—",
                    sala.nombre if sala else f"Sala #{a.sala_id}",
                    a.tipo.value.replace("_", " ").capitalize(),
                    a.modelo,
                    a.horas_uso,
                    fmt_fecha(a.proximo_mantenimiento, False),
                    estado_mtto,
                ]
            )

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws, r = eb.new_sheet(
                "Equipos de Sala",
                banner_title="INVENTARIO DE EQUIPOS DE SALA (CMMS)",
                subtitle=f"{filtros_txt} · Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}",
                total_cols=8,
                kpis=[
                    ("Equipos registrados", len(rows), FMT_INT),
                    ("Mantenimiento vencido", vencidos, FMT_INT),
                    ("Horas de uso totales", total_horas, FMT_INT),
                ],
            )
            eb.write_table(
                ws,
                r,
                ["Código", "Sede", "Sala", "Tipo", "Modelo", "Horas uso", "Próximo mtto.", "Estado mtto."],
                rows,
                col_widths=[13, 22, 16, 18, 28, 13, 16, 18],
                col_aligns=["left", "left", "left", "left", "left", "right", "center", "center"],
                col_formats=[None, None, None, None, None, FMT_INT, None, None],
            )
            return eb.to_bytes(), MIME_XLSX, f"equipos_sala_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Inventario de Equipos de Sala (CMMS)",
            subtitle="Control de proyectores, sonido, climatización y vencimientos de mantenimiento",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Equipos", str(len(rows)), "Activos filtrados", "primary"),
                ("Mtto. vencido", str(vencidos), "Atención inmediata", "danger" if vencidos else "success"),
                ("Horas acumuladas", f"{total_horas:,} h", "Uso operativo", "secondary"),
            ]
        )
        pdf.add_table(
            ["Código", "Sede", "Sala", "Tipo", "Modelo", "Horas", "Próx. Mtto.", "Estado"],
            rows,
            width_ratios=[1.1, 2.0, 1.3, 1.5, 2.7, 0.9, 1.3, 1.5],
            aligns=["left", "left", "left", "left", "left", "right", "center", "center"],
        )
        return pdf.to_bytes(), MIME_PDF, f"equipos_sala_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 5. ÓRDENES DE MANTENIMIENTO (LISTADO + FICHA IMPRIMIBLE)
    # ------------------------------------------------------------------
    def exportar_ordenes(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        estado: EstadoOrdenTrabajo | None = None,
        activo_id: int | None = None,
        tecnico_id: int | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
    ) -> tuple[bytes, str, str]:
        svc = OrdenTrabajoService.from_session(self.db)
        page = svc.listar_ordenes(
            estado=estado,
            activo_id=activo_id,
            tecnico_id=tecnico_id,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            limit=2000,
            offset=0,
        )
        sedes = self._sedes_map()
        salas = self._salas_map()
        activos = self._activos_map()
        empleados = self._empleados_map()

        filtros_parts: list[str] = []
        if estado:
            filtros_parts.append(f"Estado: {estado.value}")
        if tecnico_id:
            t = empleados.get(tecnico_id)
            filtros_parts.append(f"Técnico: {t.nombre if t else tecnico_id}")
        if fecha_desde or fecha_hasta:
            filtros_parts.append(f"Programadas: {fmt_fecha(fecha_desde, False)} a {fmt_fecha(fecha_hasta, False)}")
        filtros_txt = " · ".join(filtros_parts) if filtros_parts else "Todas las órdenes"

        pendientes = sum(1 for o in page.items if o.estado in (EstadoOrdenTrabajo.PENDIENTE, EstadoOrdenTrabajo.ASIGNADA))
        en_proceso = sum(1 for o in page.items if o.estado == EstadoOrdenTrabajo.EN_PROCESO)
        completadas = sum(1 for o in page.items if o.estado == EstadoOrdenTrabajo.COMPLETADA)

        rows: list[list[object]] = []
        for o in page.items:
            act = activos.get(o.activo_id)
            sala = salas.get(act.sala_id) if act else None
            sede = sedes.get(sala.cine_id) if sala else None
            tec = empleados.get(o.tecnico_id) if o.tecnico_id else None
            rows.append(
                [
                    f"OT-{o.id:05d}",
                    sede.nombre if sede else "—",
                    sala.nombre if sala else "—",
                    f"{act.tipo.value.replace('_', ' ').capitalize()} · {act.modelo}" if act else f"Activo #{o.activo_id}",
                    o.estado.value.replace("_", " ").upper(),
                    tec.nombre if tec else "Sin asignar",
                    fmt_fecha(o.fecha_programada),
                    f"INC-{o.incidencia_id:05d}" if o.incidencia_id else "Preventiva",
                    o.descripcion,
                ]
            )

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws, r = eb.new_sheet(
                "Órdenes CMMS",
                banner_title="ÓRDENES DE MANTENIMIENTO (CMMS)",
                subtitle=f"{filtros_txt} · Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}",
                total_cols=9,
                kpis=[
                    ("Total órdenes", len(rows), FMT_INT),
                    ("Pendientes / Asignadas", pendientes, FMT_INT),
                    ("En proceso", en_proceso, FMT_INT),
                    ("Completadas", completadas, FMT_INT),
                ],
            )
            eb.write_table(
                ws,
                r,
                ["Código", "Sede", "Sala", "Equipo", "Estado", "Técnico", "Programada", "Origen", "Descripción"],
                rows,
                col_widths=[13, 20, 14, 26, 15, 22, 18, 14, 42],
                col_aligns=["left", "left", "left", "left", "center", "left", "center", "center", "left"],
            )
            return eb.to_bytes(), MIME_XLSX, f"ordenes_mantenimiento_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Reporte de Órdenes de Mantenimiento (CMMS)",
            subtitle="Programación, asignación técnica y cumplimiento preventivo/correctivo",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Total órdenes", str(len(rows)), "Registros filtrados", "primary"),
                ("Pendientes", str(pendientes), "Por iniciar", "warning"),
                ("En proceso", str(en_proceso), "En ejecución", "secondary"),
                ("Completadas", str(completadas), "Cerradas con éxito", "success"),
            ]
        )
        pdf.add_table(
            ["Código", "Sede", "Sala", "Equipo", "Estado", "Técnico", "Programada", "Origen", "Descripción"],
            rows,
            width_ratios=[1.0, 1.6, 1.0, 2.2, 1.2, 1.6, 1.4, 1.1, 3.0],
            aligns=["left", "left", "left", "left", "center", "left", "center", "center", "left"],
        )
        return pdf.to_bytes(), MIME_PDF, f"ordenes_mantenimiento_{_stamp()}.pdf"

    def exportar_ficha_orden(
        self,
        orden_id: int,
        *,
        actor: Empleado,
    ) -> tuple[bytes, str, str]:
        svc = OrdenTrabajoService.from_session(self.db)
        orden = svc.obtener_orden(orden_id)
        activos = self._activos_map()
        salas = self._salas_map()
        sedes = self._sedes_map()
        empleados = self._empleados_map()

        act = activos.get(orden.activo_id)
        sala = salas.get(act.sala_id) if act else None
        sede = sedes.get(sala.cine_id) if sala else None
        tec = empleados.get(orden.tecnico_id) if orden.tecnico_id else None
        codigo = f"OT-{orden.id:05d}"

        pdf = CinesPdfBuilder(
            title=f"Orden de Trabajo CMMS — {codigo}",
            subtitle=f"Mantenimiento {'Correctivo' if orden.incidencia_id else 'Preventivo'} · {sede.nombre if sede else 'Circuito'}",
            filtros=f"Estado: {orden.estado.value.upper()}",
            autor=actor.nombre,
            is_landscape=False,
        )
        pdf.add_kv_grid(
            [
                ("Número de orden", codigo),
                ("Estado actual", orden.estado.value.replace("_", " ").upper()),
                ("Sede", sede.nombre if sede else "—"),
                ("Sala", sala.nombre if sala else "—"),
                ("Equipo / Activo", f"{act.tipo.value.replace('_', ' ').capitalize()} — {act.modelo}" if act else f"#{orden.activo_id}"),
                ("Horas de uso registradas", f"{act.horas_uso:,} h" if act else "—"),
                ("Técnico asignado", tec.nombre if tec else "Sin asignar"),
                ("Fecha programada", fmt_fecha(orden.fecha_programada)),
                ("Incidencia vinculada", f"INC-{orden.incidencia_id:05d}" if orden.incidencia_id else "Preventiva programada"),
                ("Próximo mtto. del equipo", fmt_fecha(act.proximo_mantenimiento, False) if act else "—"),
            ],
            cols=2,
        )
        pdf.add_section_title("Alcance y descripción del trabajo")
        pdf.add_callout("Instrucciones técnicas", orden.descripcion, tone="neutral")
        pdf.add_section_title("Conformidad y cierre en campo")
        pdf.add_kv_grid(
            [
                ("Firma técnico ejecutor", "\n\n______________________________"),
                ("Visto bueno Gerente de Sede", "\n\n______________________________"),
            ],
            cols=2,
        )
        return pdf.to_bytes(), MIME_PDF, f"orden_{codigo}_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 6. CUADRANTE DE TURNOS Y HORAS POR EMPLEADO
    # ------------------------------------------------------------------
    def exportar_turnos(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
        sala_id: int | None = None,
        empleado_id: int | None = None,
        area: AreaTurno | None = None,
        estado: EstadoTurno | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
    ) -> tuple[bytes, str, str]:
        svc = TurnoService.from_session(self.db)
        page = svc.listar_turnos(
            empleado_id=empleado_id,
            cine_id=cine_id,
            sala_id=sala_id,
            area=area,
            estado=estado,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            limit=2000,
            offset=0,
        )
        sedes = self._sedes_map()
        salas = self._salas_map()
        empleados = self._empleados_map()

        filtros_parts = [self._sede_label(cine_id, sedes)]
        if area:
            filtros_parts.append(f"Área: {area.value}")
        if estado:
            filtros_parts.append(f"Estado: {estado.value}")
        if fecha_desde or fecha_hasta:
            filtros_parts.append(f"Periodo: {fmt_fecha(fecha_desde, False)} a {fmt_fecha(fecha_hasta, False)}")
        filtros_txt = " · ".join(filtros_parts)

        horas_por_emp: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])  # [turnos, horas]
        total_horas = 0.0
        rows: list[list[object]] = []

        for t in page.items:
            emp = empleados.get(t.empleado_id)
            emp_name = emp.nombre if emp else f"Empleado #{t.empleado_id}"
            sede = sedes.get(t.cine_id) if t.cine_id else None
            salas_txt = (
                ", ".join(salas[sid].nombre for sid in t.sala_ids if sid in salas)
                if t.sala_ids
                else (salas[t.sala_id].nombre if t.sala_id and t.sala_id in salas else "General")
            )
            duracion_h = max((t.fecha_fin - t.fecha_inicio).total_seconds() / 3600.0, 0.0)
            total_horas += duracion_h
            horas_por_emp[emp_name][0] += 1
            horas_por_emp[emp_name][1] += duracion_h
            rows.append(
                [
                    fmt_fecha(t.fecha_inicio, False),
                    f"{t.fecha_inicio.strftime('%H:%M')} - {t.fecha_fin.strftime('%H:%M')}",
                    round(duracion_h, 2),
                    emp_name,
                    emp.rol.value.capitalize() if emp else "—",
                    sede.nombre if sede else "—",
                    t.area.value.capitalize(),
                    salas_txt,
                    t.estado.value.replace("_", " ").upper(),
                    t.notas or "—",
                ]
            )

        resumen_emp = sorted(
            [[emp_n, int(vals[0]), round(vals[1], 2)] for emp_n, vals in horas_por_emp.items()],
            key=lambda x: x[2],
            reverse=True,
        )

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws1, r1 = eb.new_sheet(
                "Cuadrante Turnos",
                banner_title="CUADRANTE DE TURNOS Y PERSONAL",
                subtitle=f"{filtros_txt} · Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}",
                total_cols=10,
                kpis=[
                    ("Turnos programados", len(rows), FMT_INT),
                    ("Personal asignado", len(resumen_emp), FMT_INT),
                    ("Horas totales", round(total_horas, 1), FMT_DEC),
                ],
            )
            eb.write_table(
                ws1,
                r1,
                ["Fecha", "Horario", "Horas", "Empleado", "Rol", "Sede", "Área", "Salas", "Estado", "Notas"],
                rows,
                col_widths=[13, 15, 9, 24, 14, 20, 14, 18, 14, 28],
                col_aligns=["center", "center", "right", "left", "left", "left", "left", "left", "center", "left"],
                col_formats=[None, None, FMT_DEC, None, None, None, None, None, None, None],
            )

            ws2, r2 = eb.new_sheet(
                "Horas por Empleado",
                banner_title="RESUMEN DE HORAS POR EMPLEADO",
                subtitle=filtros_txt,
                total_cols=3,
            )
            eb.write_table(
                ws2,
                r2,
                ["Empleado", "Cantidad de turnos", "Total horas"],
                resumen_emp,
                col_widths=[30, 20, 18],
                col_aligns=["left", "right", "right"],
                col_formats=[None, FMT_INT, FMT_DEC],
            )
            return eb.to_bytes(), MIME_XLSX, f"cuadrante_turnos_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Cuadrante Oficial de Turnos de Personal",
            subtitle="Programación de horarios, áreas y cobertura de salas lista para publicación en sede",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Turnos", str(len(rows)), "Registros filtrados", "primary"),
                ("Colaboradores", str(len(resumen_emp)), "Personal cubierto", "secondary"),
                ("Horas totales", f"{total_horas:,.1f} h", "Carga horaria", "neutral"),
            ]
        )
        pdf.add_table(
            ["Fecha", "Horario", "Hrs", "Empleado", "Rol", "Sede", "Área", "Salas", "Estado"],
            [[r[0], r[1], f"{r[2]}h", r[3], r[4], r[5], r[6], r[7], r[8]] for r in rows],
            width_ratios=[1.1, 1.3, 0.6, 2.2, 1.1, 1.8, 1.1, 1.6, 1.2],
            aligns=["center", "center", "right", "left", "left", "left", "left", "left", "center"],
        )
        return pdf.to_bytes(), MIME_PDF, f"cuadrante_turnos_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 7. RESUMEN EJECUTIVO CONSOLIDADO DEL CIRCUITO
    # ------------------------------------------------------------------
    def exportar_resumen_ejecutivo(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
    ) -> tuple[bytes, str, str]:
        sedes = self._sedes_map()
        salas = self._salas_map()
        activos = self._activos_map()
        empleados = self._empleados_map()
        tasa_usd, bcv_meta = self._tasa_bcv_actual()

        inc_svc = IncidenciaService.from_session(self.db)
        inc_page = inc_svc.listar_incidencias(cine_id=cine_id, limit=500, offset=0)
        inc_abiertas = [i for i in inc_page.items if not i.estado_es_cierre]
        inc_alta = [i for i in inc_abiertas if i.prioridad == "alta"]

        ot_svc = OrdenTrabajoService.from_session(self.db)
        ot_page = ot_svc.listar_ordenes(limit=500, offset=0)
        ot_pend = [
            o
            for o in ot_page.items
            if o.estado in (EstadoOrdenTrabajo.PENDIENTE, EstadoOrdenTrabajo.ASIGNADA, EstadoOrdenTrabajo.EN_PROCESO)
            and (
                cine_id is None
                or (o.activo_id in activos and activos[o.activo_id].sala_id in salas and salas[activos[o.activo_id].sala_id].cine_id == cine_id)
            )
        ]

        prod_svc = ProductoService.from_session(self.db)
        prod_cons = prod_svc.listar_consolidado(cine_id=cine_id)
        stock_critico_rows: list[list[object]] = []
        val_total_usd = 0.0
        for item in prod_cons.items:
            for s in item.sedes:
                val_total_usd += to_float(s.precio) * s.stock_actual
                if s.estado_stock in ("agotado", "critico"):
                    stock_critico_rows.append(
                        [item.nombre, s.sede_nombre, s.stock_actual, s.stock_minimo, s.estado_stock.upper()]
                    )

        sede_txt = self._sede_label(cine_id, sedes)

        if formato == "excel":
            eb = CinesExcelBuilder()
            # Hoja 1: KPIs ejecutivos
            ws0, r0 = eb.new_sheet(
                "Resumen Ejecutivo",
                banner_title="INFORME GERENCIAL CONSOLIDADO DEL CIRCUITO",
                subtitle=f"Alcance: {sede_txt} · {bcv_meta} · Emitido por: {actor.nombre} · {fmt_fecha(datetime.now())}",
                total_cols=5,
                kpis=[
                    ("Incidencias abiertas", len(inc_abiertas), FMT_INT),
                    ("Incidencias alta prioridad", len(inc_alta), FMT_INT),
                    ("Órdenes CMMS activas", len(ot_pend), FMT_INT),
                    ("Alertas stock crítico", len(stock_critico_rows), FMT_INT),
                    ("Inventario USD", val_total_usd, FMT_USD),
                ],
            )
            eb.write_table(
                ws0,
                r0,
                ["Indicador Operativo", "Valor", "Observación"],
                [
                    ["Incidencias abiertas totales", len(inc_abiertas), f"{len(inc_alta)} en prioridad alta"],
                    ["Órdenes de mantenimiento activas", len(ot_pend), "Pendientes, asignadas o en proceso"],
                    ["Registros de stock crítico/agotado", len(stock_critico_rows), "Requieren reposición"],
                    ["Valorización Caramelería (USD)", val_total_usd, bcv_meta],
                    ["Valorización Caramelería (Bs.)", val_total_usd * tasa_usd, "Calculado a tasa BCV vigente"],
                ],
                col_widths=[36, 20, 42],
                col_aligns=["left", "right", "left"],
            )

            # Hoja 2: Incidencias abiertas
            ws1, r1 = eb.new_sheet(
                "Incidencias Abiertas",
                banner_title="INCIDENCIAS ABIERTAS",
                subtitle=f"Alcance: {sede_txt}",
                total_cols=6,
            )
            eb.write_table(
                ws1,
                r1,
                ["Código", "Sede", "Sala", "Asunto", "Prioridad", "Estatus"],
                [
                    [f"INC-{i.id:05d}", i.sede_nombre or "—", i.sala_nombre or "—", i.asunto, i.prioridad.upper(), (i.estado_nombre or i.estado).upper()]
                    for i in inc_abiertas
                ],
                col_widths=[14, 22, 14, 40, 12, 18],
            )

            # Hoja 3: Órdenes activas
            ws2, r2 = eb.new_sheet(
                "Órdenes Activas",
                banner_title="ÓRDENES DE MANTENIMIENTO ACTIVAS",
                subtitle=f"Alcance: {sede_txt}",
                total_cols=6,
            )
            eb.write_table(
                ws2,
                r2,
                ["Código", "Equipo", "Estado", "Técnico", "Programada", "Descripción"],
                [
                    [
                        f"OT-{o.id:05d}",
                        activos[o.activo_id].modelo if o.activo_id in activos else f"#{o.activo_id}",
                        o.estado.value.upper(),
                        empleados[o.tecnico_id].nombre if o.tecnico_id and o.tecnico_id in empleados else "Sin asignar",
                        fmt_fecha(o.fecha_programada),
                        o.descripcion,
                    ]
                    for o in ot_pend
                ],
                col_widths=[14, 26, 15, 22, 18, 42],
            )

            # Hoja 4: Stock Crítico
            ws3, r3 = eb.new_sheet(
                "Stock Crítico",
                banner_title="ALERTAS DE STOCK CRÍTICO Y AGOTADO",
                subtitle=f"Alcance: {sede_txt}",
                total_cols=5,
            )
            eb.write_table(
                ws3,
                r3,
                ["Producto", "Sede", "Stock actual", "Stock mínimo", "Estado"],
                stock_critico_rows,
                col_widths=[30, 24, 14, 14, 14],
                col_aligns=["left", "left", "right", "right", "center"],
                col_formats=[None, None, FMT_INT, FMT_INT, None],
            )
            return eb.to_bytes(), MIME_XLSX, f"resumen_ejecutivo_circuito_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Informe Gerencial — Pulso Operativo del Circuito",
            subtitle="Consolidado ejecutivo de incidencias activas, mantenimiento CMMS e inventario de caramelería",
            filtros=sede_txt,
            autor=actor.nombre,
            is_landscape=False,
            extra_meta=bcv_meta,
        )
        pdf.add_kpis(
            [
                ("Incidencias abiertas", str(len(inc_abiertas)), f"{len(inc_alta)} prioridad alta", "danger" if inc_alta else "primary"),
                ("Órdenes CMMS", str(len(ot_pend)), "Activas / pendientes", "warning" if ot_pend else "success"),
                ("Stock crítico", str(len(stock_critico_rows)), "Alertas en sedes", "danger" if stock_critico_rows else "success"),
                ("Caramelería USD", _fmt_usd(val_total_usd), _fmt_bs(val_total_usd * tasa_usd), "secondary"),
            ]
        )
        if inc_alta or stock_critico_rows:
            pdf.add_callout(
                "Focos de atención inmediata",
                f"{len(inc_alta)} incidencia(s) de prioridad alta abiertas y {len(stock_critico_rows)} alerta(s) de stock crítico/agotado.",
                tone="danger" if inc_alta else "warning",
            )

        pdf.add_section_title(f"1. Incidencias abiertas prioritarias (top {min(len(inc_abiertas), 15)})")
        pdf.add_table(
            ["Código", "Sede / Sala", "Asunto", "Prioridad", "Estatus"],
            [
                [
                    f"INC-{i.id:05d}",
                    f"{i.sede_nombre or '—'} · {i.sala_nombre or '—'}",
                    i.asunto,
                    i.prioridad.upper(),
                    (i.estado_nombre or i.estado).upper(),
                ]
                for i in inc_abiertas[:15]
            ],
            width_ratios=[1.2, 2.3, 3.4, 1.0, 1.4],
            aligns=["left", "left", "left", "center", "center"],
        )

        pdf.add_section_title(f"2. Órdenes de mantenimiento activas (top {min(len(ot_pend), 12)})")
        pdf.add_table(
            ["Código", "Equipo", "Técnico", "Estado", "Programada"],
            [
                [
                    f"OT-{o.id:05d}",
                    activos[o.activo_id].modelo if o.activo_id in activos else f"#{o.activo_id}",
                    empleados[o.tecnico_id].nombre if o.tecnico_id and o.tecnico_id in empleados else "Sin asignar",
                    o.estado.value.replace("_", " ").upper(),
                    fmt_fecha(o.fecha_programada, False),
                ]
                for o in ot_pend[:12]
            ],
            width_ratios=[1.2, 2.6, 2.2, 1.4, 1.3],
            aligns=["left", "left", "left", "center", "center"],
        )

        pdf.add_section_title(f"3. Stock crítico y agotado en caramelería (top {min(len(stock_critico_rows), 15)})")
        pdf.add_table(
            ["Producto", "Sede", "Actual", "Mínimo", "Estado"],
            stock_critico_rows[:15],
            width_ratios=[3.2, 2.4, 1.0, 1.0, 1.3],
            aligns=["left", "left", "right", "right", "center"],
        )
        return pdf.to_bytes(), MIME_PDF, f"resumen_ejecutivo_circuito_{_stamp()}.pdf"

    # ------------------------------------------------------------------
    # 8. ACTA / GUÍA DE DOCUMENTO ERP, TRÁNSITO VALORIZADO Y KARDEX
    # ------------------------------------------------------------------
    def exportar_acta_documento(
        self,
        documento_id: int,
        *,
        actor: Empleado,
    ) -> tuple[bytes, str, str]:
        erp = InventarioERPService.from_session(self.db)
        doc = erp.obtener_documento(documento_id)
        tipo_lbl = doc.tipo_operacion.value.replace("_", " ").upper()

        pdf = CinesPdfBuilder(
            title=f"Acta de Inventario — {doc.correlativo}",
            subtitle=f"{tipo_lbl} (Código {doc.codigo_sap}) · Estado: {doc.estado.value.replace('_', ' ').upper()}",
            filtros=f"Origen: {doc.almacen_origen_nombre} → Destino: {doc.almacen_destino_nombre}",
            autor=actor.nombre,
            is_landscape=False,
            extra_meta=f"Tasa BCV: Bs. {to_float(doc.tasa_bcv):,.2f}/USD",
        )
        pdf.add_kpis(
            [
                ("Documento", doc.correlativo, f"Código {doc.codigo_sap}", "primary"),
                ("Unidades", f"{doc.total_unidades:,}", f"Pend. tránsito: {doc.unidades_pendientes_transito:,}", "warning" if doc.unidades_pendientes_transito else "success"),
                ("Valor USD", _fmt_usd(doc.valor_total_usd), "Costo valorizado", "secondary"),
                ("Valor Bs.", _fmt_bs(doc.valor_total_bs), "Referencia BCV", "neutral"),
            ]
        )
        pdf.add_section_title("1. Datos de la operación y trazabilidad")
        pdf.add_kv_grid(
            [
                ("Almacén origen", f"{doc.almacen_origen_codigo} · {doc.almacen_origen_nombre}"),
                ("Almacén destino", f"{doc.almacen_destino_codigo} · {doc.almacen_destino_nombre}"),
                ("Referencia / Guía", doc.referencia_externa or "—"),
                ("Modalidad", "En tránsito (2 pasos)" if doc.usar_transito else "Directo (1 paso)"),
                ("Creado / Despachado por", doc.validado_por_nombre or doc.creado_por_nombre),
                ("Recibido por", doc.recibido_por_nombre or "Pendiente de recepción"),
                ("Fecha despacho", fmt_fecha(doc.fecha_despacho)),
                ("Fecha recepción", fmt_fecha(doc.fecha_recepcion)),
            ],
            cols=2,
        )
        if doc.motivo:
            pdf.add_callout("Motivo / Observaciones", doc.motivo, tone="neutral")

        pdf.add_section_title(f"2. Detalle de productos ({len(doc.lineas)} líneas)")
        pdf.add_table(
            ["Producto", "Lote", "Enviado", "Recibido", "Merma", "Pend.", "Costo USD", "Total USD"],
            [
                [
                    ln.producto_nombre,
                    ln.lote,
                    f"{ln.cantidad_enviada:,}",
                    f"{ln.cantidad_recibida:,}",
                    f"{ln.cantidad_merma_transito:,}",
                    f"{ln.cantidad_pendiente_transito:,}",
                    _fmt_usd(ln.costo_unitario_usd),
                    _fmt_usd(ln.valor_total_usd),
                ]
                for ln in doc.lineas
            ],
            width_ratios=[3.2, 1.2, 0.9, 0.9, 0.8, 0.8, 1.2, 1.3],
            aligns=["left", "center", "right", "right", "right", "right", "right", "right"],
            totals_row=[
                "TOTAL",
                "",
                f"{doc.total_unidades:,}",
                f"{sum(l.cantidad_recibida for l in doc.lineas):,}",
                f"{sum(l.cantidad_merma_transito for l in doc.lineas):,}",
                f"{doc.unidades_pendientes_transito:,}",
                "",
                _fmt_usd(doc.valor_total_usd),
            ],
        )
        pdf.add_section_title("3. Firmas de control y custodia")
        pdf.add_kv_grid(
            [
                ("Entregado / Despachado por", "\n\n______________________________"),
                ("Recibido y Verificado en Destino", "\n\n______________________________"),
            ],
            cols=2,
        )
        return pdf.to_bytes(), MIME_PDF, f"acta_{doc.correlativo}_{_stamp()}.pdf"

    def exportar_transito(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
    ) -> tuple[bytes, str, str]:
        erp = InventarioERPService.from_session(self.db)
        res = erp.obtener_resumen_erp(cine_id=cine_id)
        sedes = self._sedes_map()
        filtros_txt = self._sede_label(cine_id, sedes)
        bcv_meta = f"Tasa BCV: Bs. {to_float(res.tasa_bcv):,.2f}/USD"

        rows = [
            [
                it.correlativo,
                it.producto_nombre,
                it.lote,
                it.almacen_origen_nombre,
                it.almacen_destino_nombre,
                it.cantidad_enviada,
                it.cantidad_recibida,
                it.cantidad_pendiente,
                to_float(it.valor_pendiente_usd),
                to_float(it.valor_pendiente_bs),
                f"{it.horas_en_transito:.1f} h",
            ]
            for it in res.items_en_transito
        ]

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws, r = eb.new_sheet(
                "Inventario en Tránsito",
                banner_title="CONTROL Y VALORIZACIÓN DE INVENTARIO EN TRÁNSITO",
                subtitle=f"{filtros_txt} · {bcv_meta} · Emitido por: {actor.nombre}",
                total_cols=11,
                kpis=[
                    ("Envíos en tránsito", res.documentos_en_transito, FMT_INT),
                    ("Unidades en tránsito", res.total_unidades_transito, FMT_INT),
                    ("Valor en tránsito USD", to_float(res.valor_transito_usd), FMT_USD),
                    ("Valor en tránsito Bs.", to_float(res.valor_transito_bs), FMT_BS),
                ],
            )
            eb.write_table(
                ws,
                r,
                ["Documento", "Producto", "Lote", "Origen", "Destino", "Enviado", "Recibido", "Pendiente", "Valor USD", "Valor Bs.", "Antigüedad"],
                rows,
                col_widths=[18, 28, 12, 24, 24, 10, 10, 11, 14, 16, 12],
                col_aligns=["left", "left", "center", "left", "left", "right", "right", "right", "right", "right", "right"],
                col_formats=[None, None, None, None, None, FMT_INT, FMT_INT, FMT_INT, FMT_USD, FMT_BS, None],
            )
            return eb.to_bytes(), MIME_XLSX, f"inventario_transito_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Control y Valorización de Inventario en Tránsito",
            subtitle="Mercancía despachada pendiente de recepción física entre almacenes y sedes",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
            extra_meta=bcv_meta,
        )
        pdf.add_kpis(
            [
                ("Envíos activos", str(res.documentos_en_transito), "Documentos en ruta", "warning"),
                ("Unidades en tránsito", f"{res.total_unidades_transito:,}", "Pendientes de ingreso", "primary"),
                ("Valorización USD", _fmt_usd(res.valor_transito_usd), "En custodia de tránsito", "secondary"),
                ("Valorización Bs.", _fmt_bs(res.valor_transito_bs), "Referencia BCV", "neutral"),
            ]
        )
        pdf.add_table(
            ["Doc.", "Producto", "Lote", "Origen", "Destino", "Env.", "Rec.", "Pend.", "Valor USD", "Horas"],
            [
                [r[0], r[1], r[2], r[3], r[4], f"{r[5]:,}", f"{r[6]:,}", f"{r[7]:,}", _fmt_usd(r[8]), r[10]]
                for r in rows
            ],
            width_ratios=[1.4, 2.4, 0.9, 2.0, 2.0, 0.6, 0.6, 0.7, 1.2, 0.8],
            aligns=["left", "left", "center", "left", "left", "right", "right", "right", "right", "right"],
        )
        return pdf.to_bytes(), MIME_PDF, f"inventario_transito_{_stamp()}.pdf"

    def exportar_kardex_erp(
        self,
        *,
        formato: FormatoReporte,
        actor: Empleado,
        cine_id: int | None = None,
        almacen_id: int | None = None,
        codigo_movimiento: str | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        q: str | None = None,
    ) -> tuple[bytes, str, str]:
        erp = InventarioERPService.from_session(self.db)
        page = erp.listar_kardex(
            cine_id=cine_id,
            almacen_id=almacen_id,
            codigo_movimiento=codigo_movimiento,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            q=q,
            limit=500,
            offset=0,
        )
        sedes = self._sedes_map()
        filtros_parts = [self._sede_label(cine_id, sedes)]
        if codigo_movimiento:
            filtros_parts.append(f"Código: {codigo_movimiento}")
        if q:
            filtros_parts.append(f"Búsqueda: '{q}'")
        filtros_txt = " · ".join(filtros_parts)

        rows = [
            [
                fmt_fecha(m.created_at),
                m.documento_correlativo or f"MOV-{m.id:05d}",
                m.codigo_movimiento or m.tipo.value.upper(),
                m.producto_nombre,
                m.lote,
                m.almacen_origen_nombre or "—",
                f"{m.stock_origen_antes} → {m.stock_origen_despues}" if m.stock_origen_antes is not None else "—",
                m.almacen_destino_nombre or "—",
                f"{m.stock_destino_antes} → {m.stock_destino_despues}" if m.stock_destino_antes is not None else "—",
                m.cantidad,
                to_float(m.valor_total_usd),
                m.empleado_nombre,
            ]
            for m in page.items
        ]
        total_val_usd = sum(r[10] for r in rows)

        if formato == "excel":
            eb = CinesExcelBuilder()
            ws, r = eb.new_sheet(
                "Kardex Doble Partida",
                banner_title="KARDEX INMUTABLE DE INVENTARIO (DOBLE PARTIDA)",
                subtitle=f"{filtros_txt} · Emitido por: {actor.nombre}",
                total_cols=12,
                kpis=[
                    ("Asientos auditados", len(rows), FMT_INT),
                    ("Valor movido USD", total_val_usd, FMT_USD),
                ],
            )
            eb.write_table(
                ws,
                r,
                ["Fecha", "Documento", "Cód.", "Producto", "Lote", "Origen", "Saldo Origen", "Destino", "Saldo Destino", "Cant.", "Valor USD", "Usuario"],
                rows,
                col_widths=[17, 17, 8, 26, 12, 22, 14, 22, 14, 9, 13, 20],
                col_aligns=["left", "left", "center", "left", "center", "left", "center", "left", "center", "right", "right", "left"],
                col_formats=[None, None, None, None, None, None, None, None, None, FMT_INT, FMT_USD, None],
            )
            return eb.to_bytes(), MIME_XLSX, f"kardex_erp_{_stamp()}.xlsx"

        pdf = CinesPdfBuilder(
            title="Kardex Inmutable de Inventario (Doble Partida)",
            subtitle="Trazabilidad exacta de saldos antes/después por almacén, lote y valorización",
            filtros=filtros_txt,
            autor=actor.nombre,
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Asientos", str(len(rows)), "Registros filtrados", "primary"),
                ("Valor movido USD", _fmt_usd(total_val_usd), "Suma de movimientos", "secondary"),
            ]
        )
        pdf.add_table(
            ["Fecha", "Doc.", "Cód", "Producto", "Origen (Saldo)", "Destino (Saldo)", "Cant.", "Valor USD", "Usuario"],
            [
                [
                    r[0],
                    r[1],
                    r[2],
                    f"{r[3]} ({r[4]})",
                    f"{r[5]}\n[{r[6]}]",
                    f"{r[7]}\n[{r[8]}]",
                    f"{r[9]:,}",
                    _fmt_usd(r[10]),
                    r[11],
                ]
                for r in rows
            ],
            width_ratios=[1.3, 1.3, 0.5, 2.2, 2.3, 2.3, 0.6, 1.0, 1.4],
            aligns=["left", "left", "center", "left", "left", "left", "right", "right", "left"],
        )
        return pdf.to_bytes(), MIME_PDF, f"kardex_erp_{_stamp()}.pdf"
