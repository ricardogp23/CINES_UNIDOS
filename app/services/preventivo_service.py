from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
import random
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.enums import EstadoOrdenTrabajo
from app.models.mantenimiento import Activo, OrdenDeTrabajo
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.models.preventivo import HorometroEquipo, LecturaHorometro
from app.schemas.preventivo import (
    HorometroEquipoCreate,
    HorometroEquipoOut,
    LecturaHorometroCreate,
    LecturaHorometroOut,
    PreventivoResumenOut,
)
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))

TIPO_EQUIPO_LABELS: dict[str, str] = {
    "proyector_laser": "Proyector Láser DCP",
    "proyector_lampara": "Proyector Lámpara Xenón",
    "hvac_chiller": "Chiller / Climatización HVAC",
    "planta_electrica": "Planta Eléctrica",
    "cotufera": "Cotufera Industrial",
}

SALUD_LABELS: dict[str, str] = {
    "optimo": "Óptimo",
    "preventivo_proximo": "Preventivo Próximo",
    "critico": "Crítico (>=92%)",
    "en_mantenimiento": "En Mantenimiento",
}


def _d1(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.1"))


def _d2(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _hoy_ve() -> date:
    return datetime.now(TZ_VE).date()


def _calcular_salud(horas: Decimal, vida: Decimal, umbral: Decimal, prox_fecha: date, current_state: str = "optimo") -> str:
    if current_state == "en_mantenimiento":
        return "en_mantenimiento"
    pct = (horas / vida) * Decimal("100") if vida > 0 else Decimal("0")
    dias = (prox_fecha - _hoy_ve()).days
    if pct >= Decimal("92") or dias < 0:
        return "critico"
    if pct >= umbral or dias <= 7:
        return "preventivo_proximo"
    return "optimo"


class PreventivoService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> PreventivoService:
        return cls(db)

    def ensure_seeded(self) -> None:
        cnt = int(self.db.scalar(select(func.count(HorometroEquipo.id))) or 0)
        if cnt > 0:
            return
        sedes = list(self.db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all())
        if not sedes:
            return

        hoy = _hoy_ve()
        rng = random.Random(202606)
        plantillas = [
            ("proyector_lampara", "Proyector Sala 1 (Xenón 4K)", "Barco SP2K-15 / Lámpara 3kW", Decimal("2000.0"), 30),
            ("proyector_laser", "Proyector Sala Premium (Láser)", "Christie CP4420-RGB", Decimal("20000.0"), 60),
            ("hvac_chiller", "Chiller Principal HVAC", "Carrier 30XA 120 TR", Decimal("4000.0"), 45),
        ]

        seq = 1
        for s_idx, sede in enumerate(sedes):
            # 2 a 3 equipos críticos por sede (~50 equipos totales)
            subset = plantillas if s_idx % 2 == 0 else plantillas[:2]
            for t_idx, (tipo, nom, mod, vida, freq) in enumerate(subset):
                # Distribución realista de desgaste: algunos críticos (>92%), varios en alerta (80-91%), mayoría óptimos
                if (s_idx + t_idx) % 7 == 0:
                    frac = rng.uniform(0.93, 0.99)
                    dias_prox = rng.randint(-3, 2)
                    uptime = Decimal(str(round(rng.uniform(96.5, 98.4), 2)))
                elif (s_idx + t_idx) % 4 == 0:
                    frac = rng.uniform(0.81, 0.91)
                    dias_prox = rng.randint(3, 8)
                    uptime = Decimal(str(round(rng.uniform(98.5, 99.4), 2)))
                else:
                    frac = rng.uniform(0.22, 0.74)
                    dias_prox = rng.randint(12, freq)
                    uptime = Decimal(str(round(rng.uniform(99.3, 99.95), 2)))

                horas = _d1(vida * Decimal(str(frac)))
                prox = hoy + timedelta(days=dias_prox)
                ult = prox - timedelta(days=freq)
                salud = _calcular_salud(horas, vida, Decimal("80.00"), prox)
                eq = HorometroEquipo(
                    codigo=f"EQ-{hoy.year}-{seq:03d}",
                    cine_id=sede.id,
                    tipo_equipo=tipo,
                    nombre_equipo=f"{nom} — {sede.nombre}",
                    modelo=mod,
                    horas_actuales=horas,
                    horas_vida_util=vida,
                    umbral_alerta_pct=Decimal("80.00"),
                    fecha_ultimo_preventivo=ult,
                    fecha_proximo_preventivo=prox,
                    frecuencia_dias=freq,
                    uptime_pct=uptime,
                    estado_salud=salud,
                )
                self.db.add(eq)
                self.db.flush()
                self.db.add(
                    LecturaHorometro(
                        equipo_id=eq.id,
                        fecha_lectura=hoy - timedelta(days=1),
                        horas_registradas=horas,
                        horas_delta=Decimal("11.5"),
                        tipo_evento="lectura_diaria",
                        observacion="Lectura de cierre de cabina / monitoreo preventivo.",
                        registrado_por_nombre="Proyección / CMMS",
                    )
                )
                seq += 1
        self.db.commit()

    def _to_out(self, eq: HorometroEquipo) -> HorometroEquipoOut:
        desgaste = _d2((eq.horas_actuales / eq.horas_vida_util) * Decimal("100")) if eq.horas_vida_util > 0 else Decimal("0.00")
        restantes = _d1(max(Decimal("0.0"), eq.horas_vida_util - eq.horas_actuales))
        dias = (eq.fecha_proximo_preventivo - _hoy_ve()).days
        return HorometroEquipoOut(
            id=eq.id,
            codigo=eq.codigo,
            cine_id=eq.cine_id,
            sede_nombre=eq.cine.nombre if eq.cine else f"Sede #{eq.cine_id}",
            ciudad=eq.cine.ciudad if eq.cine else "",
            sala_id=eq.sala_id,
            tipo_equipo=eq.tipo_equipo,
            tipo_label=TIPO_EQUIPO_LABELS.get(eq.tipo_equipo, eq.tipo_equipo),
            nombre_equipo=eq.nombre_equipo,
            modelo=eq.modelo,
            horas_actuales=eq.horas_actuales,
            horas_vida_util=eq.horas_vida_util,
            desgaste_pct=desgaste,
            horas_restantes=restantes,
            umbral_alerta_pct=eq.umbral_alerta_pct,
            fecha_ultimo_preventivo=eq.fecha_ultimo_preventivo,
            fecha_proximo_preventivo=eq.fecha_proximo_preventivo,
            dias_para_preventivo=dias,
            frecuencia_dias=eq.frecuencia_dias,
            uptime_pct=eq.uptime_pct,
            estado_salud=eq.estado_salud,  # type: ignore[arg-type]
            ultima_orden_id=eq.ultima_orden_id,
        )

    def obtener_resumen(
        self,
        *,
        cine_id: int | None = None,
        tipo_equipo: str | None = None,
        estado_salud: str | None = None,
    ) -> PreventivoResumenOut:
        self.ensure_seeded()
        stmt = select(HorometroEquipo).options(joinedload(HorometroEquipo.cine))
        if cine_id is not None:
            stmt = stmt.where(HorometroEquipo.cine_id == cine_id)
        if tipo_equipo:
            stmt = stmt.where(HorometroEquipo.tipo_equipo == tipo_equipo)
        if estado_salud:
            stmt = stmt.where(HorometroEquipo.estado_salud == estado_salud)
        rows = list(self.db.execute(stmt).scalars().all())
        out = [self._to_out(r) for r in rows]
        out.sort(key=lambda x: (-float(x.desgaste_pct), x.dias_para_preventivo))

        tot = len(out)
        opt = sum(1 for x in out if x.estado_salud == "optimo")
        ale = sum(1 for x in out if x.estado_salud == "preventivo_proximo")
        cri = sum(1 for x in out if x.estado_salud == "critico")
        mant = sum(1 for x in out if x.estado_salud == "en_mantenimiento")
        venc = sum(1 for x in out if x.dias_para_preventivo < 0)
        cumpl = _d2((Decimal(tot - venc) / Decimal(tot)) * Decimal("100")) if tot > 0 else Decimal("100.00")
        uptime = _d2(sum((x.uptime_pct for x in out), Decimal("0.00")) / Decimal(tot)) if tot > 0 else Decimal("99.50")

        return PreventivoResumenOut(
            total_equipos=tot,
            equipos_optimos=opt,
            equipos_alerta=ale,
            equipos_criticos=cri,
            equipos_en_mantenimiento=mant,
            cumplimiento_preventivo_pct=cumpl,
            uptime_promedio_pct=uptime,
            equipos_vencidos_calendario=venc,
            equipos=out,
        )

    def crear_equipo(self, payload: HorometroEquipoCreate) -> HorometroEquipoOut:
        self.ensure_seeded()
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")
        hoy = _hoy_ve()
        last_id = int(self.db.scalar(select(func.coalesce(func.max(HorometroEquipo.id), 0))) or 0)
        prox = hoy + timedelta(days=payload.frecuencia_dias)
        salud = _calcular_salud(payload.horas_actuales, payload.horas_vida_util, payload.umbral_alerta_pct, prox)
        eq = HorometroEquipo(
            codigo=f"EQ-{hoy.year}-{last_id + 1:03d}",
            cine_id=sede.id,
            sala_id=payload.sala_id,
            tipo_equipo=payload.tipo_equipo,
            nombre_equipo=payload.nombre_equipo.strip(),
            modelo=payload.modelo.strip() if payload.modelo else None,
            horas_actuales=_d1(payload.horas_actuales),
            horas_vida_util=_d1(payload.horas_vida_util),
            umbral_alerta_pct=_d2(payload.umbral_alerta_pct),
            fecha_ultimo_preventivo=hoy,
            fecha_proximo_preventivo=prox,
            frecuencia_dias=payload.frecuencia_dias,
            uptime_pct=Decimal("99.50"),
            estado_salud=salud,
        )
        self.db.add(eq)
        self.db.commit()
        refreshed = self.db.scalar(
            select(HorometroEquipo).options(joinedload(HorometroEquipo.cine)).where(HorometroEquipo.id == eq.id)
        )
        assert refreshed is not None
        return self._to_out(refreshed)

    def _disparar_ot_preventiva(
        self, eq: HorometroEquipo, *, actor: Empleado, automatico: bool = False
    ) -> int | None:
        activo_id = eq.activo_id
        if activo_id is None:
            activo = self.db.scalar(select(Activo).order_by(Activo.id.asc()).limit(1))
            if activo is not None:
                activo_id = activo.id
        if activo_id is None:
            return None
        prefijo = "AUTO-UMBRAL" if automatico else "PREVENTIVO"
        desgaste = float((eq.horas_actuales / eq.horas_vida_util) * Decimal("100")) if eq.horas_vida_util > 0 else 0.0
        ot = OrdenDeTrabajo(
            activo_id=activo_id,
            descripcion=(
                f"[{prefijo} {eq.codigo}] {eq.nombre_equipo} — "
                f"{float(eq.horas_actuales):.1f}/{float(eq.horas_vida_util):.0f} h ({desgaste:.1f}%) "
                f"(umbral {float(eq.umbral_alerta_pct):.0f}% · registrado por {actor.nombre})."
            ),
            estado=EstadoOrdenTrabajo.PENDIENTE,
            fecha_programada=datetime.now(TZ_VE) + timedelta(hours=12),
        )
        self.db.add(ot)
        self.db.flush()
        eq.ultima_orden_id = ot.id
        return ot.id

    def registrar_lectura(
        self, equipo_id: int, payload: LecturaHorometroCreate, *, actor: Empleado
    ) -> HorometroEquipoOut:
        eq = self.db.scalar(
            select(HorometroEquipo).options(joinedload(HorometroEquipo.cine)).where(HorometroEquipo.id == equipo_id)
        )
        if eq is None:
            raise ValueError(f"Equipo #{equipo_id} no encontrado.")
        hoy = _hoy_ve()
        delta = _d1(max(Decimal("0.0"), payload.horas_registradas - eq.horas_actuales))
        obs_final = payload.observacion.strip() if payload.observacion else None

        if payload.reiniciar_horometro or payload.tipo_evento in ("cambio_lampara", "mantenimiento_preventivo"):
            if payload.tipo_evento == "cambio_lampara" or payload.reiniciar_horometro:
                eq.horas_actuales = Decimal("0.0")
            else:
                eq.horas_actuales = _d1(payload.horas_registradas)
            eq.fecha_ultimo_preventivo = hoy
            eq.fecha_proximo_preventivo = hoy + timedelta(days=eq.frecuencia_dias)
            eq.estado_salud = _calcular_salud(eq.horas_actuales, eq.horas_vida_util, eq.umbral_alerta_pct, eq.fecha_proximo_preventivo)
        else:
            eq.horas_actuales = _d1(payload.horas_registradas)
            nueva_salud = _calcular_salud(eq.horas_actuales, eq.horas_vida_util, eq.umbral_alerta_pct, eq.fecha_proximo_preventivo)
            desgaste_pct = (eq.horas_actuales / eq.horas_vida_util) * Decimal("100") if eq.horas_vida_util > 0 else Decimal("0")
            # Automatización Fase 2: al alcanzar el umbral de alerta, crear OT preventiva en CMMS automáticamente
            if desgaste_pct >= eq.umbral_alerta_pct and eq.estado_salud != "en_mantenimiento":
                ot_id = self._disparar_ot_preventiva(eq, actor=actor, automatico=True)
                eq.estado_salud = "critico" if desgaste_pct >= Decimal("92") else "preventivo_proximo"
                auto_note = f"[OT Preventiva CMMS #{ot_id} creada automáticamente al alcanzar umbral {float(eq.umbral_alerta_pct):.0f}%]" if ot_id else ""
                obs_final = f"{obs_final} {auto_note}".strip() if obs_final else (auto_note or None)
            else:
                eq.estado_salud = nueva_salud

        self.db.add(
            LecturaHorometro(
                equipo_id=eq.id,
                fecha_lectura=hoy,
                horas_registradas=eq.horas_actuales,
                horas_delta=delta,
                tipo_evento=payload.tipo_evento,
                observacion=obs_final,
                registrado_por_nombre=actor.nombre,
            )
        )
        self.db.commit()
        self.db.refresh(eq)
        return self._to_out(eq)

    def generar_orden_cmms(self, equipo_id: int, *, actor: Empleado) -> HorometroEquipoOut:
        eq = self.db.scalar(
            select(HorometroEquipo).options(joinedload(HorometroEquipo.cine)).where(HorometroEquipo.id == equipo_id)
        )
        if eq is None:
            raise ValueError(f"Equipo #{equipo_id} no encontrado.")

        self._disparar_ot_preventiva(eq, actor=actor, automatico=False)
        eq.estado_salud = "en_mantenimiento"
        self.db.add(
            LecturaHorometro(
                equipo_id=eq.id,
                fecha_lectura=_hoy_ve(),
                horas_registradas=eq.horas_actuales,
                horas_delta=Decimal("0.0"),
                tipo_evento="mantenimiento_preventivo",
                observacion=f"Orden preventiva CMMS #{eq.ultima_orden_id or 'N/A'} disparada por {actor.nombre}.",
                registrado_por_nombre=actor.nombre,
            )
        )
        self.db.commit()
        self.db.refresh(eq)
        return self._to_out(eq)

    def listar_lecturas(self, equipo_id: int) -> list[LecturaHorometroOut]:
        rows = list(
            self.db.execute(
                select(LecturaHorometro)
                .where(LecturaHorometro.equipo_id == equipo_id)
                .order_by(LecturaHorometro.fecha_lectura.desc(), LecturaHorometro.id.desc())
                .limit(30)
            ).scalars().all()
        )
        return [
            LecturaHorometroOut(
                id=r.id,
                equipo_id=r.equipo_id,
                fecha_lectura=r.fecha_lectura,
                horas_registradas=r.horas_registradas,
                horas_delta=r.horas_delta,
                tipo_evento=r.tipo_evento,
                observacion=r.observacion,
                registrado_por_nombre=r.registrado_por_nombre,
                created_at=r.created_at,
            )
            for r in rows
        ]

    def exportar_pdf(self, *, cine_id: int | None = None, actor: Empleado | None = None) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(cine_id=cine_id)
        pdf = CinesPdfBuilder(
            title="Mantenimiento Preventivo y Horas de Lámpara / Láser",
            subtitle="Horómetros de proyectores DCP/Láser, HVAC y equipos críticos — Uptime y calendario preventivo",
            filtros="Red Nacional" if cine_id is None else f"Sede #{cine_id}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=True,
        )
        pdf.add_kpis(
            [
                ("Cumplimiento Preventivo", f"{float(res.cumplimiento_preventivo_pct):.1f}%", f"{res.equipos_vencidos_calendario} vencido(s) en calendario", "success" if res.cumplimiento_preventivo_pct >= 90 else "warning"),
                ("Uptime Promedio Sala", f"{float(res.uptime_promedio_pct):.2f}%", "Disponibilidad en funciones estelares", "primary"),
                ("Equipos Críticos (>=92%)", str(res.equipos_criticos), f"{res.equipos_alerta} próximos a preventivo", "danger" if res.equipos_criticos > 0 else "success"),
                ("Parque Monitoreado", str(res.total_equipos), f"{res.equipos_optimos} óptimos · {res.equipos_en_mantenimiento} en OT", "secondary"),
            ]
        )
        pdf.add_section_title(f"Parque de Equipos Críticos y Horómetros ({res.total_equipos} equipos)")
        pdf.add_table(
            ["Código", "Sede", "Equipo / Modelo", "Tipo", "Horas", "Vida Útil", "Desgaste", "Próx. Prev.", "Uptime", "Estado"],
            [
                [
                    e.codigo,
                    e.sede_nombre,
                    f"{e.nombre_equipo}\n{e.modelo or ''}".strip(),
                    e.tipo_label,
                    f"{float(e.horas_actuales):,.1f} h",
                    f"{float(e.horas_vida_util):,.0f} h",
                    f"{float(e.desgaste_pct):.1f}%",
                    e.fecha_proximo_preventivo.strftime("%d/%m/%Y"),
                    f"{float(e.uptime_pct):.2f}%",
                    SALUD_LABELS.get(e.estado_salud, e.estado_salud),
                ]
                for e in res.equipos
            ],
            width_ratios=[0.85, 1.15, 2.0, 1.1, 0.8, 0.8, 0.7, 0.85, 0.7, 0.9],
            aligns=["left", "left", "left", "left", "right", "right", "right", "center", "right", "center"],
        )
        return pdf.to_bytes(), "application/pdf", f"Preventivo_Horometros_{_hoy_ve().strftime('%Y%m%d')}.pdf"

    def exportar_excel(self, *, cine_id: int | None = None) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(cine_id=cine_id)
        wb = Workbook()
        ws = wb.active
        ws.title = "Horómetros y Preventivo"
        hfill = PatternFill(start_color="4A1520", end_color="4A1520", fill_type="solid")
        hfont = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin = Side(style="thin", color="D0D5DD")
        bdr = Border(left=thin, right=thin, top=thin, bottom=thin)
        headers = ["Código", "Sede", "Ciudad", "Equipo", "Modelo", "Tipo", "Horas Actuales", "Vida Útil", "Desgaste %", "Próx. Preventivo", "Uptime %", "Estado", "Orden CMMS"]
        ws.append(headers)
        for i in range(1, len(headers) + 1):
            c = ws.cell(row=1, column=i)
            c.fill, c.font, c.alignment, c.border = hfill, hfont, Alignment(horizontal="center"), bdr
        for e in res.equipos:
            ws.append([e.codigo, e.sede_nombre, e.ciudad, e.nombre_equipo, e.modelo or "", e.tipo_label, float(e.horas_actuales), float(e.horas_vida_util), float(e.desgaste_pct), e.fecha_proximo_preventivo.strftime("%d/%m/%Y"), float(e.uptime_pct), SALUD_LABELS.get(e.estado_salud, e.estado_salud), e.ultima_orden_id or ""])
            for i in range(1, len(headers) + 1):
                ws.cell(row=ws.max_row, column=i).border = bdr
        ws.freeze_panes = "A2"
        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"Preventivo_Horometros_{_hoy_ve().strftime('%Y%m%d')}.xlsx"
