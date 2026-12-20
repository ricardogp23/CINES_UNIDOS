from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
import random
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.platypus import PageBreak
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.compras import OrdenCompra, OrdenCompraItem, ProveedorCRM
from app.models.inventario import Producto
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.schemas.compras import (
    ComprasResumenOut,
    OrdenCompraCreate,
    OrdenCompraEstadoUpdate,
    OrdenCompraItemOut,
    OrdenCompraOut,
    ProveedorCreate,
    ProveedorOut,
    SugerenciaReposicionItem,
)
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))
IVA_RATE = Decimal("0.16")

CAT_PROV_LABELS: dict[str, str] = {
    "maiz_insumos": "Maíz, Aceite y Granos",
    "bebidas_sirope": "Bebidas y Sirope BiB",
    "empaques": "Vasos y Empaques Impresos",
    "alimentos_congelados": "Congelados y Comida Caliente",
    "repuestos_proyeccion": "Proyección, Lámparas y CMMS",
}

ESTADO_OC_LABELS: dict[str, str] = {
    "borrador": "Borrador",
    "aprobada": "Aprobada",
    "enviada": "Enviada a Proveedor",
    "recibida": "Recibida (ERP 101)",
    "cancelada": "Cancelada",
}


def _d2(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _d4(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.0001"))


def _fmt_usd(val: Decimal | float | int) -> str:
    return f"${float(val):,.2f}"


def _fmt_bs(val: Decimal | float | int) -> str:
    s = f"{float(val):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"Bs. {s}"


def _hoy_ve() -> date:
    return datetime.now(TZ_VE).date()


class ComprasService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> ComprasService:
        return cls(db)

    def _get_tasa_bcv(self) -> Decimal:
        snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
        tasa = Decimal(str(snap.tasa_usd))
        return _d4(tasa if tasa > 0 else Decimal("1.0000"))

    def ensure_seeded(self) -> None:
        if int(self.db.scalar(select(func.count(ProveedorCRM.id))) or 0) > 0:
            return
        hoy = _hoy_ve()
        tasa = self._get_tasa_bcv()
        sedes = list(self.db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all())

        provs_seed = [
            ("PROV-001", "Agroindustrial Maíz Dorado, C.A.", "J-30814210-4", "maiz_insumos", "Héctor Valero", "0414-2214090", "ventas@maizdorado.com.ve", 3, "Crédito 15 días", "97.4"),
            ("PROV-002", "Pepsi-Cola Venezuela, C.A.", "J-30137013-9", "bebidas_sirope", "Patricia Suárez", "0212-2023300", "cuentasclave@pepsico.ve", 2, "Crédito 21 días", "98.6"),
            ("PROV-003", "Empaques y Litografía Caracas, C.A.", "J-00192834-2", "empaques", "Miguel Ángel Toro", "0412-6091188", "corporativo@empaquescaracas.com", 5, "Crédito 30 días", "93.2"),
            ("PROV-004", "Alimentos Congelados del Centro, C.A.", "J-40128941-1", "alimentos_congelados", "Carolina Méndez", "0424-3189920", "pedidos@congeladoscentro.ve", 3, "Crédito 15 días", "95.8"),
            ("PROV-005", "Distribuidora Aceites Gourmet, C.A.", "J-31209877-5", "maiz_insumos", "Ernesto Gómez", "0414-3105521", "logistica@aceitesgourmet.ve", 4, "Contado / 7 días", "94.5"),
            ("PROV-006", "CineTech Latam Proyección, C.A.", "J-40519082-0", "repuestos_proyeccion", "Andrés Quintero", "0412-2890044", "soporte@cinetechlatam.com", 7, "Crédito 30 días", "96.1"),
        ]
        provs: list[ProveedorCRM] = []
        for cod, raz, rif, cat, con, tel, mail, lt, pago, rat in provs_seed:
            p = ProveedorCRM(
                codigo=cod,
                razon_social=raz,
                rif=rif,
                categoria=cat,
                contacto_nombre=con,
                telefono=tel,
                email=mail,
                lead_time_prom_dias=lt,
                condicion_pago=pago,
                rating_cumplimiento=Decimal(rat),
                activo=True,
            )
            self.db.add(p)
            provs.append(p)
        self.db.flush()

        rng = random.Random(202607)
        catalog_items = [
            ("Maíz Pira Gourmet Butterfly (Saco 22.6 kg)", "kg", Decimal("1200"), Decimal("2.65")),
            ("Sirope Pepsi / Cola BiB 20 L", "lt", Decimal("480"), Decimal("6.40")),
            ("Vasos 32 oz Impreso Cines Unidos", "und", Decimal("18000"), Decimal("0.24")),
            ("Tequeños Congelados Premium (Caja 250 und)", "und", Decimal("6000"), Decimal("0.42")),
            ("Aceite de Coco / Mantequilla Saborizante", "lt", Decimal("420"), Decimal("4.80")),
            ("Lámpara Xenón 3kW Proyector DCP Barco", "und", Decimal("4"), Decimal("890.00")),
        ]
        estados_seed = ["recibida", "recibida", "recibida", "enviada", "enviada", "aprobada", "aprobada", "borrador"]

        for idx in range(1, 13):
            p = provs[(idx - 1) % len(provs)]
            sede = sedes[idx % len(sedes)] if (sedes and idx % 3 != 0) else None
            est = estados_seed[(idx - 1) % len(estados_seed)]
            f_em = hoy - timedelta(days=rng.randint(1, 12))
            f_est = f_em + timedelta(days=p.lead_time_prom_dias)
            f_rec = (f_em + timedelta(days=max(1, p.lead_time_prom_dias + rng.choice([-1, 0, 0, 1])))) if est == "recibida" else None
            lt_real = (f_rec - f_em).days if f_rec else None

            desc, und, qty, cost = catalog_items[(idx - 1) % len(catalog_items)]
            sub = _d2(qty * cost)
            iva = _d2(sub * IVA_RATE)
            tot = _d2(sub + iva)

            oc = OrdenCompra(
                codigo=f"OC-{hoy.year}-{idx:04d}",
                proveedor_id=p.id,
                cine_id=sede.id if sede else None,
                fecha_emision=f_em,
                fecha_entrega_estimada=f_est,
                fecha_recepcion_real=f_rec,
                estado=est,
                subtotal_sin_iva_usd=sub,
                iva_usd=iva,
                total_con_iva_usd=tot,
                tasa_bcv=tasa,
                total_con_iva_bs=_d2(tot * tasa),
                lead_time_real_dias=lt_real,
                observacion="Reposición programada de circuito Caramelería / Operación.",
                creado_por_nombre="Compras Nacionales",
                aprobado_por_nombre="Dirección Operaciones" if est != "borrador" else None,
                items=[
                    OrdenCompraItem(
                        descripcion=desc,
                        unidad=und,
                        cantidad_solicitada=qty,
                        cantidad_recibida=qty if est == "recibida" else Decimal("0.00"),
                        costo_unitario_usd=cost,
                        subtotal_usd=sub,
                    )
                ],
            )
            self.db.add(oc)
        self.db.commit()

    def _prov_out(self, p: ProveedorCRM) -> ProveedorOut:
        return ProveedorOut(
            id=p.id,
            codigo=p.codigo,
            razon_social=p.razon_social,
            rif=p.rif,
            categoria=p.categoria,
            categoria_label=CAT_PROV_LABELS.get(p.categoria, p.categoria),
            contacto_nombre=p.contacto_nombre,
            telefono=p.telefono,
            email=p.email,
            lead_time_prom_dias=p.lead_time_prom_dias,
            condicion_pago=p.condicion_pago,
            rating_cumplimiento=p.rating_cumplimiento,
            activo=p.activo,
        )

    def _oc_out(self, oc: OrdenCompra) -> OrdenCompraOut:
        return OrdenCompraOut(
            id=oc.id,
            codigo=oc.codigo,
            proveedor_id=oc.proveedor_id,
            proveedor_nombre=oc.proveedor.razon_social if oc.proveedor else f"Proveedor #{oc.proveedor_id}",
            proveedor_rif=oc.proveedor.rif if oc.proveedor else "",
            cine_id=oc.cine_id,
            sede_nombre=oc.cine.nombre if oc.cine else "Compra Centralizada (Circuito)",
            fecha_emision=oc.fecha_emision,
            fecha_entrega_estimada=oc.fecha_entrega_estimada,
            fecha_recepcion_real=oc.fecha_recepcion_real,
            estado=oc.estado,  # type: ignore[arg-type]
            subtotal_sin_iva_usd=oc.subtotal_sin_iva_usd,
            iva_usd=oc.iva_usd,
            total_con_iva_usd=oc.total_con_iva_usd,
            tasa_bcv=oc.tasa_bcv,
            total_con_iva_bs=oc.total_con_iva_bs,
            lead_time_real_dias=oc.lead_time_real_dias,
            observacion=oc.observacion,
            creado_por_nombre=oc.creado_por_nombre,
            aprobado_por_nombre=oc.aprobado_por_nombre,
            items=[
                OrdenCompraItemOut(
                    id=it.id,
                    insumo_id=it.insumo_id,
                    descripcion=it.descripcion,
                    unidad=it.unidad,
                    cantidad_solicitada=it.cantidad_solicitada,
                    cantidad_recibida=it.cantidad_recibida,
                    costo_unitario_usd=it.costo_unitario_usd,
                    subtotal_usd=it.subtotal_usd,
                )
                for it in oc.items
            ],
            created_at=oc.created_at,
        )

    def obtener_resumen(self, *, cine_id: int | None = None, estado: str | None = None) -> ComprasResumenOut:
        self.ensure_seeded()
        tasa = self._get_tasa_bcv()

        stmt = select(OrdenCompra).options(
            joinedload(OrdenCompra.proveedor),
            joinedload(OrdenCompra.cine),
            joinedload(OrdenCompra.items),
        )
        if cine_id is not None:
            stmt = stmt.where((OrdenCompra.cine_id == cine_id) | (OrdenCompra.cine_id.is_(None)))
        if estado:
            stmt = stmt.where(OrdenCompra.estado == estado)
        stmt = stmt.order_by(OrdenCompra.fecha_emision.desc(), OrdenCompra.id.desc())
        ocs = list(self.db.execute(stmt).unique().scalars().all())
        ocs_out = [self._oc_out(o) for o in ocs]

        provs = list(self.db.execute(select(ProveedorCRM).order_by(ProveedorCRM.razon_social.asc())).scalars().all())
        provs_out = [self._prov_out(p) for p in provs]

        # Quiebres de stock en vivo desde Caramelería (`productos` <= stock_minimo)
        q_prod = (
            select(Producto)
            .options(joinedload(Producto.cine))
            .where(Producto.stock_actual <= Producto.stock_minimo)
        )
        if cine_id is not None:
            q_prod = q_prod.where(Producto.cine_id == cine_id)
        bajo_stock = list(self.db.execute(q_prod.order_by((Producto.stock_minimo - Producto.stock_actual).desc()).limit(25)).scalars().all())
        quiebres_tot = int(
            self.db.scalar(
                select(func.count(Producto.id)).where(
                    Producto.stock_actual <= Producto.stock_minimo,
                    *([] if cine_id is None else [Producto.cine_id == cine_id]),
                )
            )
            or 0
        )
        sugerencias = [
            SugerenciaReposicionItem(
                producto_id=pr.id,
                sede_nombre=pr.cine.nombre if pr.cine else "Circuito",
                producto_nombre=pr.nombre,
                categoria=pr.categoria.value if hasattr(pr.categoria, "value") else str(pr.categoria),
                stock_actual=pr.stock_actual,
                stock_minimo=pr.stock_minimo,
                deficit_unidades=max(1, pr.stock_minimo * 2 - pr.stock_actual),
                precio_ref_usd=_d2(pr.precio),
            )
            for pr in bajo_stock
        ]

        activas = [o for o in ocs_out if o.estado in ("borrador", "aprobada", "enviada")]
        recibidas = [o for o in ocs_out if o.estado == "recibida"]
        monto_comp = _d2(sum((o.total_con_iva_usd for o in activas), Decimal("0.00")))
        lts = [o.lead_time_real_dias for o in recibidas if o.lead_time_real_dias is not None]
        lt_prom = _d2(Decimal(sum(lts)) / Decimal(len(lts))) if lts else Decimal("3.50")
        a_tiempo = sum(
            1
            for o in recibidas
            if o.fecha_recepcion_real is not None and o.fecha_recepcion_real <= o.fecha_entrega_estimada
        )
        otif = _d2((Decimal(a_tiempo) / Decimal(len(recibidas))) * Decimal("100")) if recibidas else Decimal("95.00")

        return ComprasResumenOut(
            tasa_bcv_vigente=tasa,
            quiebres_stock_activos=quiebres_tot,
            ocs_activas_count=len(activas),
            ocs_recibidas_count=len(recibidas),
            monto_comprometido_usd=monto_comp,
            monto_comprometido_bs=_d2(monto_comp * tasa),
            lead_time_promedio_dias=lt_prom,
            otif_pct=otif,
            proveedores_activos=sum(1 for p in provs_out if p.activo),
            ordenes=ocs_out,
            proveedores=provs_out,
            sugerencias_reposicion=sugerencias,
        )

    def crear_proveedor(self, payload: ProveedorCreate) -> ProveedorOut:
        self.ensure_seeded()
        last_id = int(self.db.scalar(select(func.coalesce(func.max(ProveedorCRM.id), 0))) or 0)
        p = ProveedorCRM(
            codigo=f"PROV-{last_id + 1:03d}",
            razon_social=payload.razon_social.strip(),
            rif=payload.rif.strip().upper(),
            categoria=payload.categoria.strip(),
            contacto_nombre=payload.contacto_nombre.strip() if payload.contacto_nombre else None,
            telefono=payload.telefono.strip() if payload.telefono else None,
            email=payload.email.strip().lower() if payload.email else None,
            lead_time_prom_dias=payload.lead_time_prom_dias,
            condicion_pago=payload.condicion_pago.strip(),
            rating_cumplimiento=Decimal("95.0"),
            activo=True,
        )
        self.db.add(p)
        self.db.commit()
        self.db.refresh(p)
        return self._prov_out(p)

    def crear_orden(self, payload: OrdenCompraCreate, *, actor: Empleado) -> OrdenCompraOut:
        self.ensure_seeded()
        prov = self.db.get(ProveedorCRM, payload.proveedor_id)
        if prov is None:
            raise ValueError(f"Proveedor #{payload.proveedor_id} no encontrado.")
        hoy = _hoy_ve()
        tasa = self._get_tasa_bcv()
        last_id = int(self.db.scalar(select(func.coalesce(func.max(OrdenCompra.id), 0))) or 0)

        items_m: list[OrdenCompraItem] = []
        sub_tot = Decimal("0.00")
        for it in payload.items:
            sub = _d2(it.cantidad_solicitada * it.costo_unitario_usd)
            sub_tot += sub
            items_m.append(
                OrdenCompraItem(
                    insumo_id=it.insumo_id,
                    descripcion=it.descripcion.strip(),
                    unidad=it.unidad.strip(),
                    cantidad_solicitada=_d2(it.cantidad_solicitada),
                    cantidad_recibida=Decimal("0.00"),
                    costo_unitario_usd=_d4(it.costo_unitario_usd),
                    subtotal_usd=sub,
                )
            )
        iva = _d2(sub_tot * IVA_RATE)
        tot = _d2(sub_tot + iva)
        f_est = payload.fecha_entrega_estimada or (hoy + timedelta(days=prov.lead_time_prom_dias))

        oc = OrdenCompra(
            codigo=f"OC-{hoy.year}-{last_id + 1:04d}",
            proveedor_id=prov.id,
            cine_id=payload.cine_id,
            fecha_emision=hoy,
            fecha_entrega_estimada=f_est,
            estado="aprobada",
            subtotal_sin_iva_usd=sub_tot,
            iva_usd=iva,
            total_con_iva_usd=tot,
            tasa_bcv=tasa,
            total_con_iva_bs=_d2(tot * tasa),
            observacion=payload.observacion.strip() if payload.observacion else None,
            creado_por_nombre=actor.nombre,
            aprobado_por_nombre=actor.nombre,
            items=items_m,
        )
        self.db.add(oc)
        self.db.commit()
        refreshed = self.db.scalar(
            select(OrdenCompra)
            .options(joinedload(OrdenCompra.proveedor), joinedload(OrdenCompra.cine), joinedload(OrdenCompra.items))
            .where(OrdenCompra.id == oc.id)
        )
        assert refreshed is not None
        return self._oc_out(refreshed)

    def actualizar_estado_orden(
        self, orden_id: int, payload: OrdenCompraEstadoUpdate, *, actor: Empleado
    ) -> OrdenCompraOut:
        oc = self.db.scalar(
            select(OrdenCompra)
            .options(joinedload(OrdenCompra.proveedor), joinedload(OrdenCompra.cine), joinedload(OrdenCompra.items))
            .where(OrdenCompra.id == orden_id)
        )
        if oc is None:
            raise ValueError(f"Orden de Compra #{orden_id} no encontrada.")
        oc.estado = payload.estado
        if payload.estado == "aprobada" and not oc.aprobado_por_nombre:
            oc.aprobado_por_nombre = actor.nombre
        if payload.estado == "recibida":
            hoy = _hoy_ve()
            oc.fecha_recepcion_real = hoy
            oc.lead_time_real_dias = max(0, (hoy - oc.fecha_emision).days)
            for it in oc.items:
                it.cantidad_recibida = it.cantidad_solicitada
        if payload.observacion:
            oc.observacion = payload.observacion.strip()
        self.db.commit()
        self.db.refresh(oc)
        return self._oc_out(oc)

    def exportar_pdf(self, *, cine_id: int | None = None, actor: Empleado | None = None) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(cine_id=cine_id)
        pdf = CinesPdfBuilder(
            title="Órdenes de Compra y Reabastecimiento — Cines Unidos",
            subtitle="Control de abastecimiento, quiebres de stock en Caramelería, Lead Time y proveedores",
            filtros="Red Nacional" if cine_id is None else f"Sede #{cine_id}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=True,
            extra_meta=f"Tasa BCV: Bs. {float(res.tasa_bcv_vigente):,.4f}/USD",
        )
        pdf.add_kpis(
            [
                ("Quiebres de Stock Activos", str(res.quiebres_stock_activos), "Productos <= mínimo en Caramelería", "danger" if res.quiebres_stock_activos > 10 else "warning"),
                ("Comprometido en OCs (USD)", _fmt_usd(res.monto_comprometido_usd), f"{res.ocs_activas_count} OCs activas · {_fmt_bs(res.monto_comprometido_bs)}", "primary"),
                ("Lead Time Promedio", f"{float(res.lead_time_promedio_dias):.1f} días", f"OTIF cumplimiento: {float(res.otif_pct):.1f}%", "success"),
                ("Proveedores Homologados", str(res.proveedores_activos), f"{res.ocs_recibidas_count} órdenes recibidas", "secondary"),
            ]
        )
        pdf.add_section_title(f"Órdenes de Compra Emitidas ({len(res.ordenes)})")
        pdf.add_table(
            ["Código", "Emisión", "Est. Entrega", "Proveedor", "Destino", "Total USD", "Total Bs.", "Lead Time", "Estado"],
            [
                [
                    o.codigo,
                    o.fecha_emision.strftime("%d/%m/%Y"),
                    o.fecha_entrega_estimada.strftime("%d/%m/%Y"),
                    o.proveedor_nombre,
                    o.sede_nombre,
                    _fmt_usd(o.total_con_iva_usd),
                    _fmt_bs(o.total_con_iva_bs),
                    f"{o.lead_time_real_dias} d" if o.lead_time_real_dias is not None else "En curso",
                    ESTADO_OC_LABELS.get(o.estado, o.estado),
                ]
                for o in res.ordenes
            ],
            width_ratios=[0.9, 0.75, 0.8, 1.8, 1.3, 0.9, 1.15, 0.65, 0.95],
            aligns=["left", "center", "center", "left", "left", "right", "right", "center", "center"],
        )
        if res.proveedores:
            pdf.elements.append(PageBreak())
            pdf.add_section_title(f"Directorio de Proveedores y Desempeño ({len(res.proveedores)})")
            pdf.add_table(
                ["Código", "Razón Social", "RIF", "Categoría", "Contacto", "Pago", "Lead Time", "Rating"],
                [
                    [p.codigo, p.razon_social, p.rif, p.categoria_label, p.contacto_nombre or "—", p.condicion_pago, f"{p.lead_time_prom_dias} días", f"{float(p.rating_cumplimiento):.1f}%"]
                    for p in res.proveedores
                ],
                width_ratios=[0.75, 2.0, 0.9, 1.3, 1.1, 0.95, 0.7, 0.65],
                aligns=["left", "left", "left", "left", "left", "left", "right", "right"],
            )
        return pdf.to_bytes(), "application/pdf", f"Ordenes_Compra_{_hoy_ve().strftime('%Y%m%d')}.pdf"

    def exportar_excel(self, *, cine_id: int | None = None) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(cine_id=cine_id)
        wb = Workbook()
        hfill = PatternFill(start_color="4A1520", end_color="4A1520", fill_type="solid")
        hfont = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin = Side(style="thin", color="D0D5DD")
        bdr = Border(left=thin, right=thin, top=thin, bottom=thin)

        def _fill(ws: Any, headers: list[str], rows: list[list[Any]]) -> None:
            ws.append(headers)
            for i in range(1, len(headers) + 1):
                c = ws.cell(row=1, column=i)
                c.fill, c.font, c.alignment, c.border = hfill, hfont, Alignment(horizontal="center"), bdr
            for row in rows:
                ws.append(row)
                for i in range(1, len(headers) + 1):
                    ws.cell(row=ws.max_row, column=i).border = bdr
            ws.freeze_panes = "A2"

        ws1 = wb.active
        ws1.title = "Órdenes de Compra"
        _fill(
            ws1,
            ["Código", "Emisión", "Entrega Est.", "Recepción Real", "Proveedor", "Destino", "Sin IVA ($)", "IVA ($)", "Total ($)", "Total Bs.", "Lead Time (d)", "Estado"],
            [[o.codigo, o.fecha_emision.strftime("%d/%m/%Y"), o.fecha_entrega_estimada.strftime("%d/%m/%Y"), o.fecha_recepcion_real.strftime("%d/%m/%Y") if o.fecha_recepcion_real else "", o.proveedor_nombre, o.sede_nombre, float(o.subtotal_sin_iva_usd), float(o.iva_usd), float(o.total_con_iva_usd), float(o.total_con_iva_bs), o.lead_time_real_dias or "", o.estado] for o in res.ordenes],
        )
        ws2 = wb.create_sheet("Proveedores")
        _fill(
            ws2,
            ["Código", "Razón Social", "RIF", "Categoría", "Contacto", "Teléfono", "Email", "Lead Time (d)", "Condición Pago", "Rating %"],
            [[p.codigo, p.razon_social, p.rif, p.categoria_label, p.contacto_nombre or "", p.telefono or "", p.email or "", p.lead_time_prom_dias, p.condicion_pago, float(p.rating_cumplimiento)] for p in res.proveedores],
        )
        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"Ordenes_Compra_{_hoy_ve().strftime('%Y%m%d')}.xlsx"
