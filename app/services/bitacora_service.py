from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
import random
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.platypus import PageBreak
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, joinedload

from app.models.bitacora import (
    BitacoraElectricaSeguridad,
    CircularAcuse,
    CircularOperativa,
)
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.schemas.bitacora import (
    BitacoraEventoCreate,
    BitacoraEventoOut,
    BitacoraResumenOut,
    CircularAcuseCreate,
    CircularAcuseOut,
    CircularCreate,
    CircularOut,
)
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))

CAT_BIT_LABELS: dict[str, str] = {
    "falla_electrica": "Falla Eléctrica / Bajón",
    "operacion_planta": "Operación Planta Eléctrica",
    "recarga_combustible": "Recarga de Gasoil / Combustible",
    "seguridad_fisica": "Novedad Seguridad Física",
    "emergencia_evacuacion": "Protocolo Emergencia / Evacuación",
}


def _d2(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _hoy_ve() -> date:
    return datetime.now(TZ_VE).date()


class BitacoraService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> BitacoraService:
        return cls(db)

    def _default_dates(self, fecha_desde: date | None, fecha_hasta: date | None) -> tuple[date, date]:
        hoy = _hoy_ve()
        f_hasta = fecha_hasta or hoy
        f_desde = fecha_desde or (f_hasta - timedelta(days=13))
        if f_desde > f_hasta:
            f_desde, f_hasta = f_hasta, f_desde
        return f_desde, f_hasta

    def ensure_seeded(self) -> None:
        c_bit = int(self.db.scalar(select(func.count(BitacoraElectricaSeguridad.id))) or 0)
        c_cir = int(self.db.scalar(select(func.count(CircularOperativa.id))) or 0)
        if c_bit > 0 or c_cir > 0:
            return
        sedes = list(self.db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all())
        if not sedes:
            return

        hoy = _hoy_ve()
        rng = random.Random(202608)

        plantillas_ev = [
            ("operacion_planta", "alta", Decimal("3.50"), Decimal("72.00"), None, 0, "Transferencia automática a planta eléctrica por corte en circuito comercial.", "Operación continua sin cancelación de funciones; voltaje estabilizado."),
            ("falla_electrica", "alta", Decimal("1.80"), Decimal("78.00"), None, 1, "Fluctuación de fase en horario estelar; UPS de proyectores sostuvo cabina.", "Reinicio de proyección en Sala 3 con 6 min de demora."),
            ("recarga_combustible", "informativa", Decimal("0.00"), Decimal("95.00"), Decimal("450.00"), 0, "Recepción de cisterna de gasoil certificado con precinto y guía.", "Tanque principal elevado a 95% de capacidad."),
            ("seguridad_fisica", "media", Decimal("0.00"), None, None, 0, "Ronda nocturna de cierre, verificación de salidas de emergencia y CCTV.", "Accesos asegurados y alarma perimetral armada conforme."),
        ]

        seq = 1
        for s_idx, sede in enumerate(sedes):
            for k in range(2):
                cat, sev, hrs, comb, lit, func_af, desc, acc = plantillas_ev[(s_idx + k) % len(plantillas_ev)]
                hrs_val = _d2(hrs * Decimal(str(rng.uniform(0.7, 1.4)))) if hrs > 0 else Decimal("0.00")
                comb_val = _d2(max(Decimal("48"), min(Decimal("98"), comb + Decimal(str(rng.randint(-12, 8)))))) if comb is not None else None
                self.db.add(
                    BitacoraElectricaSeguridad(
                        codigo=f"BIT-{hoy.year}-{seq:04d}",
                        cine_id=sede.id,
                        fecha_evento=hoy - timedelta(days=rng.randint(0, 12)),
                        hora_inicio=rng.choice(["13:30", "16:15", "18:40", "20:10", "22:30"]),
                        hora_fin=rng.choice(["15:45", "19:30", "21:50", "23:15"]),
                        categoria=cat,
                        severidad=sev,
                        horas_planta=hrs_val,
                        nivel_combustible_pct=comb_val,
                        litros_recargados=lit,
                        funciones_afectadas=func_af if rng.random() < 0.35 else 0,
                        descripcion=f"{desc} ({sede.nombre}).",
                        accion_tomada=acc,
                        registrado_por_nombre="Gerente de Complejo",
                    )
                )
                seq += 1

        circulares_seed = [
            ("Protocolo Estreno Temporada Decembrina — Refuerzo Estelar (17h–21h)", "operaciones", "urgente", "Todas las sedes deben habilitar 100% de cajas POS de Caramelería y reforzar personal de sala 45 min antes de funciones estelares de Avengers y Duna.", 1, 18),
            ("Lineamiento Obligatorio de Combustible Mínimo en Planta (>= 65%)", "mantenimiento", "alta", "Ningún complejo podrá iniciar jornada con reserva de gasoil inferior al 65%. Solicitar recarga preventiva cuando el indicador baje de 70%.", 3, 16),
            ("Auditoría de Porcionamiento y Control de Merma en Cotuferas", "comercial", "alta", "Los supervisores deben verificar el gramaje de cotufa grande/mediana en cada cambio de turno y registrar toda merma en el módulo de Mermas y Costos.", 5, 15),
            ("Revisión Quincenal de Salidas de Emergencia y Extintores", "seguridad", "normal", "Confirmar despeje total de pasillos de emergencia, señalética luminosa y vigencia de recarga de extintores en el Checklist de Apertura.", 8, 19),
            ("Normativa Antifraude para Pases de Cortesía y Reembolsos", "operaciones", "alta", "Todo pase de cortesía o devolución de boleto debe registrarse con motivo, número de incidencia vinculada y aprobación del Gerente de Turno.", 10, 14),
        ]

        for idx, (tit, cat, prio, cont, dias_atras, n_acuses) in enumerate(circulares_seed, start=1):
            cir = CircularOperativa(
                codigo=f"CIR-{hoy.year}-{idx:03d}",
                titulo=tit,
                categoria=cat,
                prioridad=prio,
                contenido=cont,
                fecha_publicacion=hoy - timedelta(days=dias_atras),
                vigente_hasta=hoy + timedelta(days=30),
                requiere_acuse=True,
                emitido_por_nombre="Dirección de Operaciones Nacionales",
            )
            self.db.add(cir)
            self.db.flush()
            for sede in sedes[: min(n_acuses, len(sedes))]:
                self.db.add(
                    CircularAcuse(
                        circular_id=cir.id,
                        cine_id=sede.id,
                        confirmado_por_nombre=f"Gerencia {sede.nombre}",
                        comentario="Leído y socializado con el equipo de turno.",
                    )
                )
        self.db.commit()

    def _ev_out(self, e: BitacoraElectricaSeguridad) -> BitacoraEventoOut:
        return BitacoraEventoOut(
            id=e.id,
            codigo=e.codigo,
            cine_id=e.cine_id,
            sede_nombre=e.cine.nombre if e.cine else f"Sede #{e.cine_id}",
            ciudad=e.cine.ciudad if e.cine else "",
            fecha_evento=e.fecha_evento,
            hora_inicio=e.hora_inicio,
            hora_fin=e.hora_fin,
            categoria=e.categoria,
            categoria_label=CAT_BIT_LABELS.get(e.categoria, e.categoria),
            severidad=e.severidad,
            horas_planta=e.horas_planta,
            nivel_combustible_pct=e.nivel_combustible_pct,
            litros_recargados=e.litros_recargados,
            funciones_afectadas=e.funciones_afectadas,
            descripcion=e.descripcion,
            accion_tomada=e.accion_tomada,
            registrado_por_nombre=e.registrado_por_nombre,
            created_at=e.created_at,
        )

    def _cir_out(self, c: CircularOperativa, total_sedes: int) -> CircularOut:
        conf = len(c.acuses)
        pct = _d2((Decimal(conf) / Decimal(total_sedes)) * Decimal("100")) if total_sedes > 0 else Decimal("0.00")
        return CircularOut(
            id=c.id,
            codigo=c.codigo,
            titulo=c.titulo,
            categoria=c.categoria,
            prioridad=c.prioridad,
            contenido=c.contenido,
            fecha_publicacion=c.fecha_publicacion,
            vigente_hasta=c.vigente_hasta,
            requiere_acuse=c.requiere_acuse,
            emitido_por_nombre=c.emitido_por_nombre,
            sedes_confirmadas=conf,
            sedes_totales=total_sedes,
            porcentaje_lectura=min(Decimal("100.00"), pct),
            acuses=[
                CircularAcuseOut(
                    id=a.id,
                    cine_id=a.cine_id,
                    sede_nombre=a.cine.nombre if a.cine else f"Sede #{a.cine_id}",
                    confirmado_por_nombre=a.confirmado_por_nombre,
                    comentario=a.comentario,
                    confirmado_at=a.confirmado_at,
                )
                for a in c.acuses
            ],
            created_at=c.created_at,
        )

    def obtener_resumen(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        categoria: str | None = None,
    ) -> BitacoraResumenOut:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)

        stmt = (
            select(BitacoraElectricaSeguridad)
            .options(joinedload(BitacoraElectricaSeguridad.cine))
            .where(
                and_(
                    BitacoraElectricaSeguridad.fecha_evento >= f_desde,
                    BitacoraElectricaSeguridad.fecha_evento <= f_hasta,
                )
            )
        )
        if cine_id is not None:
            stmt = stmt.where(BitacoraElectricaSeguridad.cine_id == cine_id)
        if categoria:
            stmt = stmt.where(BitacoraElectricaSeguridad.categoria == categoria)
        stmt = stmt.order_by(BitacoraElectricaSeguridad.fecha_evento.desc(), BitacoraElectricaSeguridad.id.desc())
        evs = [self._ev_out(e) for e in self.db.execute(stmt).scalars().all()]

        total_sedes = int(self.db.scalar(select(func.count(Cine.id)).where(Cine.activo.is_(True))) or 1)
        cirs_rows = list(
            self.db.execute(
                select(CircularOperativa)
                .options(joinedload(CircularOperativa.acuses).joinedload(CircularAcuse.cine))
                .order_by(CircularOperativa.fecha_publicacion.desc(), CircularOperativa.id.desc())
            )
            .unique()
            .scalars()
            .all()
        )
        cirs = [self._cir_out(c, total_sedes) for c in cirs_rows]

        hrs_tot = _d2(sum((e.horas_planta for e in evs), Decimal("0.00")))
        lit_tot = _d2(sum((e.litros_recargados or Decimal("0.00") for e in evs), Decimal("0.00")))
        niveles = [e.nivel_combustible_pct for e in evs if e.nivel_combustible_pct is not None]
        nivel_prom = _d2(sum(niveles, Decimal("0.00")) / Decimal(len(niveles))) if niveles else Decimal("82.00")
        lect_glob = _d2(sum((c.porcentaje_lectura for c in cirs), Decimal("0.00")) / Decimal(len(cirs))) if cirs else Decimal("100.00")

        return BitacoraResumenOut(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            total_eventos=len(evs),
            fallas_electricas_count=sum(1 for e in evs if e.categoria in ("falla_electrica", "operacion_planta")),
            horas_planta_totales=hrs_tot,
            litros_combustible_totales=lit_tot,
            nivel_combustible_promedio_pct=nivel_prom,
            funciones_afectadas_totales=sum(e.funciones_afectadas for e in evs),
            total_circulares=len(cirs),
            porcentaje_lectura_global=lect_glob,
            eventos=evs,
            circulares=cirs,
        )

    def registrar_evento(self, payload: BitacoraEventoCreate, *, actor: Empleado) -> BitacoraEventoOut:
        self.ensure_seeded()
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")
        f_ev = payload.fecha_evento or _hoy_ve()
        last_id = int(self.db.scalar(select(func.coalesce(func.max(BitacoraElectricaSeguridad.id), 0))) or 0)
        ev = BitacoraElectricaSeguridad(
            codigo=f"BIT-{f_ev.year}-{last_id + 1:04d}",
            cine_id=sede.id,
            fecha_evento=f_ev,
            hora_inicio=payload.hora_inicio,
            hora_fin=payload.hora_fin,
            categoria=payload.categoria,
            severidad=payload.severidad,
            horas_planta=_d2(payload.horas_planta),
            nivel_combustible_pct=_d2(payload.nivel_combustible_pct) if payload.nivel_combustible_pct is not None else None,
            litros_recargados=_d2(payload.litros_recargados) if payload.litros_recargados is not None else None,
            funciones_afectadas=payload.funciones_afectadas,
            descripcion=payload.descripcion.strip(),
            accion_tomada=payload.accion_tomada.strip() if payload.accion_tomada else None,
            registrado_por_nombre=actor.nombre,
        )
        self.db.add(ev)
        self.db.commit()
        refreshed = self.db.scalar(
            select(BitacoraElectricaSeguridad).options(joinedload(BitacoraElectricaSeguridad.cine)).where(BitacoraElectricaSeguridad.id == ev.id)
        )
        assert refreshed is not None
        return self._ev_out(refreshed)

    def publicar_circular(self, payload: CircularCreate, *, actor: Empleado) -> CircularOut:
        self.ensure_seeded()
        hoy = _hoy_ve()
        last_id = int(self.db.scalar(select(func.coalesce(func.max(CircularOperativa.id), 0))) or 0)
        cir = CircularOperativa(
            codigo=f"CIR-{hoy.year}-{last_id + 1:03d}",
            titulo=payload.titulo.strip(),
            categoria=payload.categoria,
            prioridad=payload.prioridad,
            contenido=payload.contenido.strip(),
            fecha_publicacion=hoy,
            vigente_hasta=payload.vigente_hasta,
            requiere_acuse=payload.requiere_acuse,
            emitido_por_nombre=actor.nombre,
        )
        self.db.add(cir)
        self.db.commit()
        total_sedes = int(self.db.scalar(select(func.count(Cine.id)).where(Cine.activo.is_(True))) or 1)
        refreshed = self.db.scalar(
            select(CircularOperativa)
            .options(joinedload(CircularOperativa.acuses).joinedload(CircularAcuse.cine))
            .where(CircularOperativa.id == cir.id)
        )
        assert refreshed is not None
        return self._cir_out(refreshed, total_sedes)

    def confirmar_acuse(self, circular_id: int, payload: CircularAcuseCreate, *, actor: Empleado) -> CircularOut:
        cir = self.db.scalar(
            select(CircularOperativa)
            .options(joinedload(CircularOperativa.acuses).joinedload(CircularAcuse.cine))
            .where(CircularOperativa.id == circular_id)
        )
        if cir is None:
            raise ValueError(f"Circular #{circular_id} no encontrada.")
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")

        existing = self.db.scalar(
            select(CircularAcuse).where(CircularAcuse.circular_id == cir.id, CircularAcuse.cine_id == sede.id)
        )
        if existing is not None:
            existing.confirmado_por_nombre = actor.nombre
            existing.comentario = payload.comentario.strip() if payload.comentario else existing.comentario
            existing.confirmado_at = datetime.now(timezone.utc)
        else:
            self.db.add(
                CircularAcuse(
                    circular_id=cir.id,
                    cine_id=sede.id,
                    confirmado_por_nombre=actor.nombre,
                    comentario=payload.comentario.strip() if payload.comentario else "Lectura y aplicación confirmada.",
                )
            )
        self.db.commit()
        total_sedes = int(self.db.scalar(select(func.count(Cine.id)).where(Cine.activo.is_(True))) or 1)
        refreshed = self.db.scalar(
            select(CircularOperativa)
            .options(joinedload(CircularOperativa.acuses).joinedload(CircularAcuse.cine))
            .where(CircularOperativa.id == cir.id)
        )
        assert refreshed is not None
        return self._cir_out(refreshed, total_sedes)

    def exportar_pdf(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id)
        pdf = CinesPdfBuilder(
            title="Bitácora Eléctrica, Seguridad y Circulares Operativas",
            subtitle="Control de planta eléctrica, gasoil, novedades de seguridad y acuse de directrices de Gerencia",
            filtros=f"Periodo {res.fecha_desde.strftime('%d/%m/%Y')} al {res.fecha_hasta.strftime('%d/%m/%Y')}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Horas Planta Eléctrica", f"{float(res.horas_planta_totales):.1f} h", f"{res.fallas_electricas_count} evento(s) eléctricos", "primary"),
                ("Combustible Promedio", f"{float(res.nivel_combustible_promedio_pct):.0f}%", f"{float(res.litros_combustible_totales):,.0f} L recargados", "warning"),
                ("Lectura de Circulares", f"{float(res.porcentaje_lectura_global):.1f}%", f"{res.total_circulares} circular(es) vigentes", "success"),
                ("Funciones Afectadas", str(res.funciones_afectadas_totales), f"{res.total_eventos} novedades en bitácora", "secondary"),
            ]
        )
        pdf.add_section_title(f"Circulares Operativas y Cumplimiento de Lectura ({len(res.circulares)})")
        pdf.add_table(
            ["Código", "Fecha", "Categoría", "Prioridad", "Título de Directriz", "Confirmadas", "% Lectura"],
            [
                [c.codigo, c.fecha_publicacion.strftime("%d/%m/%Y"), c.categoria.upper(), c.prioridad.upper(), c.titulo, f"{c.sedes_confirmadas}/{c.sedes_totales}", f"{float(c.porcentaje_lectura):.0f}%"]
                for c in res.circulares
            ],
            width_ratios=[0.8, 0.75, 0.85, 0.7, 2.8, 0.8, 0.7],
            aligns=["left", "center", "center", "center", "left", "center", "right"],
        )
        if res.eventos:
            pdf.elements.append(PageBreak())
            pdf.add_section_title(f"Bitácora Eléctrica y Seguridad ({len(res.eventos)} eventos)")
            pdf.add_table(
                ["Código", "Fecha", "Sede", "Categoría", "Horas Planta", "Gasoil %", "Descripción"],
                [
                    [
                        e.codigo,
                        f"{e.fecha_evento.strftime('%d/%m/%Y')} {e.hora_inicio}",
                        e.sede_nombre,
                        e.categoria_label,
                        f"{float(e.horas_planta):.1f} h" if e.horas_planta > 0 else "—",
                        f"{float(e.nivel_combustible_pct):.0f}%" if e.nivel_combustible_pct is not None else "—",
                        e.descripcion,
                    ]
                    for e in res.eventos[:26]
                ],
                width_ratios=[0.85, 0.95, 1.15, 1.35, 0.7, 0.65, 2.6],
                aligns=["left", "center", "left", "left", "right", "right", "left"],
            )
        fn = f"Bitacora_Circulares_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.pdf"
        return pdf.to_bytes(), "application/pdf", fn

    def exportar_excel(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id)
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
        ws1.title = "Bitácora Eléctrica"
        _fill(
            ws1,
            ["Código", "Fecha", "Inicio", "Fin", "Sede", "Categoría", "Severidad", "Horas Planta", "Gasoil %", "Litros", "Func. Afectadas", "Descripción", "Acción Tomada"],
            [[e.codigo, e.fecha_evento.strftime("%d/%m/%Y"), e.hora_inicio, e.hora_fin or "", e.sede_nombre, e.categoria_label, e.severidad, float(e.horas_planta), float(e.nivel_combustible_pct) if e.nivel_combustible_pct is not None else "", float(e.litros_recargados) if e.litros_recargados is not None else "", e.funciones_afectadas, e.descripcion, e.accion_tomada or ""] for e in res.eventos],
        )
        ws2 = wb.create_sheet("Circulares y Acuses")
        _fill(
            ws2,
            ["Código", "Fecha", "Categoría", "Prioridad", "Título", "Confirmadas", "Total Sedes", "% Lectura", "Emitido Por"],
            [[c.codigo, c.fecha_publicacion.strftime("%d/%m/%Y"), c.categoria, c.prioridad, c.titulo, c.sedes_confirmadas, c.sedes_totales, float(c.porcentaje_lectura), c.emitido_por_nombre or ""] for c in res.circulares],
        )
        buf = BytesIO()
        wb.save(buf)
        fn = f"Bitacora_Circulares_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.xlsx"
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fn
