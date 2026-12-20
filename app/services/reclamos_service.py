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

from app.models.operaciones import Cine, Incidencia, Sala
from app.models.personal import Empleado
from app.models.pos import TaquillaResumenDiario
from app.models.reclamos import EncuestaNPS, ReclamoCortesia
from app.schemas.reclamos import (
    EncuestaNPSCreate,
    EncuestaNPSOut,
    IncidenciaVinculableOut,
    ReclamoCreate,
    ReclamoEstadoUpdate,
    ReclamoOut,
    ReclamosMotivoItem,
    ReclamosResumenOut,
    ReclamosSedeItem,
)
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))

MOTIVO_LABELS: dict[str, str] = {
    "falla_proyeccion": "Falla de Proyección / Imagen",
    "audio_sala": "Falla de Audio / Dolby",
    "climatizacion": "Climatización / HVAC Sala",
    "atencion_barra": "Atención en Caramelería",
    "error_boleteria": "Error de Boletería / Web",
    "corte_electrico": "Fluctuación / Corte Eléctrico",
    "otros": "Otros Motivos",
}

TIPO_LABELS: dict[str, str] = {
    "reclamo": "Reclamo",
    "reembolso": "Reembolso",
    "cortesia": "Pase de Cortesía",
}

ESTADO_LABELS: dict[str, str] = {
    "abierto": "Abierto",
    "en_revision": "En Revisión",
    "aprobado": "Aprobado",
    "rechazado": "Rechazado",
    "resuelto": "Resuelto",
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


def _nps_categoria(puntaje: int) -> str:
    if puntaje >= 9:
        return "promotor"
    if puntaje >= 7:
        return "pasivo"
    return "detractor"


class ReclamosService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> ReclamosService:
        return cls(db)

    def _get_tasa_bcv(self) -> Decimal:
        snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
        tasa = Decimal(str(snap.tasa_usd))
        return _d4(tasa if tasa > 0 else Decimal("1.0000"))

    def _default_dates(self, fecha_desde: date | None, fecha_hasta: date | None) -> tuple[date, date]:
        hoy = _hoy_ve()
        f_hasta = fecha_hasta or hoy
        f_desde = fecha_desde or (f_hasta - timedelta(days=13))
        if f_desde > f_hasta:
            f_desde, f_hasta = f_hasta, f_desde
        return f_desde, f_hasta

    def ensure_seeded(self) -> None:
        c_rec = int(self.db.scalar(select(func.count(ReclamoCortesia.id))) or 0)
        c_nps = int(self.db.scalar(select(func.count(EncuestaNPS.id))) or 0)
        if c_rec > 0 or c_nps > 0:
            return
        sedes = list(self.db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all())
        if not sedes:
            return

        hoy = _hoy_ve()
        tasa = self._get_tasa_bcv()
        rng = random.Random(202605)
        peliculas = [
            "Avengers: Doomsday",
            "Duna: Parte Tres",
            "Jumanji: Mundo Abierto",
            "Los Juegos del Hambre: Amanecer en la Cosecha",
            "Avatar: Fuego y Ceniza",
            "F1: La Película",
        ]
        clientes = [
            "Carlos Rodríguez",
            "María Fernanda López",
            "Andrea Valentina Silva",
            "José Gregorio Mendoza",
            "Luis Eduardo Pérez",
            "Gabriela Castillo",
            "Alejandro Morales",
            "Sofía Hernández",
            "Daniela Briceño",
            "Ricardo Rojas",
        ]
        motivos = list(MOTIVO_LABELS.keys())
        tipos = ["reembolso", "cortesia", "reclamo"]
        estados = ["aprobado", "resuelto", "abierto", "en_revision"]
        canales = ["qr_sala", "web", "taquilla"]

        seq = 1
        for s_idx, sede in enumerate(sedes):
            n_casos = 2 + (s_idx % 4)
            for _ in range(n_casos):
                tipo = rng.choices(tipos, weights=[45, 35, 20], k=1)[0]
                motivo = rng.choices(motivos, weights=[24, 18, 16, 15, 14, 9, 4], k=1)[0]
                estado = rng.choices(estados, weights=[42, 34, 14, 10], k=1)[0]
                boletos = rng.randint(1, 4) if tipo != "reclamo" else rng.randint(1, 2)
                precio_bol = Decimal(str(rng.choice([6.5, 7.5, 8.5, 9.0])))
                monto = _d2(precio_bol * boletos) if tipo != "reclamo" else Decimal("0.00")
                f_ev = hoy - timedelta(days=rng.randint(0, 13))
                self.db.add(
                    ReclamoCortesia(
                        codigo=f"REC-{hoy.year}-{seq:04d}",
                        cine_id=sede.id,
                        fecha_evento=f_ev,
                        tipo=tipo,
                        motivo=motivo,
                        estado=estado,
                        pelicula_titulo=rng.choice(peliculas),
                        cliente_nombre=rng.choice(clientes),
                        cliente_contacto=f"0414-{rng.randint(1000000, 9999999)}",
                        boletos_afectados=boletos,
                        monto_usd=monto,
                        tasa_bcv=tasa,
                        monto_bs=_d2(monto * tasa),
                        aprobado_por_nombre="Gerente de Turno" if estado in ("aprobado", "resuelto") else None,
                        observacion=f"Caso atendido en módulo de atención al invitado · {MOTIVO_LABELS[motivo]}.",
                        registrado_por_nombre="Atención al Invitado",
                    )
                )
                seq += 1

            # 12 encuestas NPS por sede (240 total) con perfil realista
            for _ in range(12):
                if s_idx % 5 == 0:
                    puntaje = rng.choices([10, 9, 8, 7, 6, 5, 4], weights=[28, 22, 18, 12, 9, 7, 4], k=1)[0]
                else:
                    puntaje = rng.choices([10, 9, 8, 7, 6, 5], weights=[42, 28, 14, 8, 5, 3], k=1)[0]
                cat = _nps_categoria(puntaje)
                com = (
                    "Excelente calidad de proyección y limpieza de sala."
                    if cat == "promotor"
                    else (
                        "Buena experiencia general, fila moderada en caramelería."
                        if cat == "pasivo"
                        else "Demora en entrega de combos o temperatura alta en sala."
                    )
                )
                self.db.add(
                    EncuestaNPS(
                        cine_id=sede.id,
                        fecha=hoy - timedelta(days=rng.randint(0, 13)),
                        pelicula_titulo=rng.choice(peliculas),
                        puntaje=puntaje,
                        categoria_nps=cat,
                        canal=rng.choice(canales),
                        comentario=com,
                    )
                )
        self.db.commit()

    def _to_out(self, r: ReclamoCortesia) -> ReclamoOut:
        return ReclamoOut(
            id=r.id,
            codigo=r.codigo,
            cine_id=r.cine_id,
            sede_nombre=r.cine.nombre if r.cine else f"Sede #{r.cine_id}",
            ciudad=r.cine.ciudad if r.cine else "",
            sala_id=r.sala_id,
            incidencia_id=r.incidencia_id,
            fecha_evento=r.fecha_evento,
            tipo=r.tipo,
            motivo=r.motivo,
            motivo_label=MOTIVO_LABELS.get(r.motivo, r.motivo),
            estado=r.estado,
            pelicula_titulo=r.pelicula_titulo,
            cliente_nombre=r.cliente_nombre,
            cliente_contacto=r.cliente_contacto,
            boletos_afectados=r.boletos_afectados,
            monto_usd=r.monto_usd,
            tasa_bcv=r.tasa_bcv,
            monto_bs=r.monto_bs,
            aprobado_por_nombre=r.aprobado_por_nombre,
            observacion=r.observacion,
            registrado_por_nombre=r.registrado_por_nombre,
            created_at=r.created_at,
        )

    def listar_casos(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo: str | None = None,
        estado: str | None = None,
        limit: int = 200,
    ) -> list[ReclamoOut]:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        stmt = (
            select(ReclamoCortesia)
            .options(joinedload(ReclamoCortesia.cine))
            .where(and_(ReclamoCortesia.fecha_evento >= f_desde, ReclamoCortesia.fecha_evento <= f_hasta))
        )
        if cine_id is not None:
            stmt = stmt.where(ReclamoCortesia.cine_id == cine_id)
        if tipo:
            stmt = stmt.where(ReclamoCortesia.tipo == tipo)
        if estado:
            stmt = stmt.where(ReclamoCortesia.estado == estado)
        stmt = stmt.order_by(ReclamoCortesia.fecha_evento.desc(), ReclamoCortesia.id.desc()).limit(limit)
        return [self._to_out(r) for r in self.db.execute(stmt).scalars().all()]

    def listar_incidencias_disponibles(self, *, cine_id: int | None = None, limit: int = 50) -> list[IncidenciaVinculableOut]:
        stmt = (
            select(Incidencia)
            .join(Sala, Incidencia.sala_id == Sala.id)
            .options(joinedload(Incidencia.sala).joinedload(Sala.cine))
            .order_by(Incidencia.id.desc())
            .limit(limit)
        )
        if cine_id is not None:
            stmt = stmt.where(Sala.cine_id == cine_id)
        rows = list(self.db.execute(stmt).scalars().all())
        if not rows and cine_id is not None:
            # Fallback al circuito si la sede no tiene tickets propios
            rows = list(
                self.db.execute(
                    select(Incidencia)
                    .options(joinedload(Incidencia.sala).joinedload(Sala.cine))
                    .order_by(Incidencia.id.desc())
                    .limit(limit)
                )
                .scalars()
                .all()
            )
        return [
            IncidenciaVinculableOut(
                id=i.id,
                titulo=i.asunto,
                sede_nombre=i.sala.cine.nombre if i.sala and i.sala.cine else "Circuito",
                estado=i.estado,
                prioridad=i.prioridad,
            )
            for i in rows
        ]

    def crear_caso(self, payload: ReclamoCreate, *, actor: Empleado) -> ReclamoOut:
        self.ensure_seeded()
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")

        # Regla Antifraude obligatoria para cortesías: motivo + aprobador + ticket de incidencia
        if payload.tipo == "cortesia":
            if payload.incidencia_id is None:
                raise ValueError(
                    "Política antifraude: toda cortesía exige motivo, aprobador y un ticket de incidencia vinculado."
                )
            inc = self.db.get(Incidencia, payload.incidencia_id)
            if inc is None:
                raise ValueError(f"Ticket de incidencia #{payload.incidencia_id} no encontrado.")
        elif payload.incidencia_id is not None:
            inc = self.db.get(Incidencia, payload.incidencia_id)
            if inc is None:
                raise ValueError(f"Ticket de incidencia #{payload.incidencia_id} no encontrado.")

        tasa = self._get_tasa_bcv()
        f_ev = payload.fecha_evento or _hoy_ve()
        monto_u = _d2(payload.monto_usd)
        last_id = int(self.db.scalar(select(func.coalesce(func.max(ReclamoCortesia.id), 0))) or 0)
        codigo = f"REC-{f_ev.year}-{last_id + 1:04d}"

        caso = ReclamoCortesia(
            codigo=codigo,
            cine_id=sede.id,
            sala_id=payload.sala_id,
            incidencia_id=payload.incidencia_id,
            fecha_evento=f_ev,
            tipo=payload.tipo,
            motivo=payload.motivo,
            estado="aprobado" if payload.tipo in ("reembolso", "cortesia") else "abierto",
            pelicula_titulo=payload.pelicula_titulo.strip() if payload.pelicula_titulo else None,
            cliente_nombre=payload.cliente_nombre.strip(),
            cliente_contacto=payload.cliente_contacto.strip() if payload.cliente_contacto else None,
            boletos_afectados=payload.boletos_afectados,
            monto_usd=monto_u,
            tasa_bcv=tasa,
            monto_bs=_d2(monto_u * tasa),
            aprobado_por_nombre=actor.nombre if payload.tipo in ("reembolso", "cortesia") else None,
            observacion=payload.observacion.strip() if payload.observacion else None,
            registrado_por_id=actor.id,
            registrado_por_nombre=actor.nombre,
        )
        self.db.add(caso)
        self.db.commit()
        refreshed = self.db.scalar(
            select(ReclamoCortesia).options(joinedload(ReclamoCortesia.cine)).where(ReclamoCortesia.id == caso.id)
        )
        assert refreshed is not None
        return self._to_out(refreshed)

    def actualizar_estado(self, caso_id: int, payload: ReclamoEstadoUpdate, *, actor: Empleado) -> ReclamoOut:
        caso = self.db.scalar(
            select(ReclamoCortesia).options(joinedload(ReclamoCortesia.cine)).where(ReclamoCortesia.id == caso_id)
        )
        if caso is None:
            raise ValueError(f"Caso #{caso_id} no encontrado.")
        caso.estado = payload.estado
        if payload.estado in ("aprobado", "resuelto") and not caso.aprobado_por_nombre:
            caso.aprobado_por_nombre = actor.nombre
        if payload.observacion:
            caso.observacion = payload.observacion.strip()
        self.db.commit()
        self.db.refresh(caso)
        return self._to_out(caso)

    def listar_nps(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        limit: int = 120,
    ) -> list[EncuestaNPSOut]:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        stmt = (
            select(EncuestaNPS)
            .options(joinedload(EncuestaNPS.cine))
            .where(and_(EncuestaNPS.fecha >= f_desde, EncuestaNPS.fecha <= f_hasta))
        )
        if cine_id is not None:
            stmt = stmt.where(EncuestaNPS.cine_id == cine_id)
        stmt = stmt.order_by(EncuestaNPS.fecha.desc(), EncuestaNPS.id.desc()).limit(limit)
        rows = list(self.db.execute(stmt).scalars().all())
        return [
            EncuestaNPSOut(
                id=e.id,
                cine_id=e.cine_id,
                sede_nombre=e.cine.nombre if e.cine else f"Sede #{e.cine_id}",
                ciudad=e.cine.ciudad if e.cine else "",
                fecha=e.fecha,
                pelicula_titulo=e.pelicula_titulo,
                puntaje=e.puntaje,
                categoria_nps=e.categoria_nps,
                canal=e.canal,
                comentario=e.comentario,
                created_at=e.created_at,
            )
            for e in rows
        ]

    def registrar_nps(self, payload: EncuestaNPSCreate) -> EncuestaNPSOut:
        self.ensure_seeded()
        sede = self.db.get(Cine, payload.cine_id)
        if sede is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")
        enc = EncuestaNPS(
            cine_id=sede.id,
            fecha=payload.fecha or _hoy_ve(),
            pelicula_titulo=payload.pelicula_titulo.strip() if payload.pelicula_titulo else None,
            puntaje=payload.puntaje,
            categoria_nps=_nps_categoria(payload.puntaje),
            canal=payload.canal,
            comentario=payload.comentario.strip() if payload.comentario else None,
        )
        self.db.add(enc)
        self.db.commit()
        self.db.refresh(enc)
        return EncuestaNPSOut(
            id=enc.id,
            cine_id=sede.id,
            sede_nombre=sede.nombre,
            ciudad=sede.ciudad,
            fecha=enc.fecha,
            pelicula_titulo=enc.pelicula_titulo,
            puntaje=enc.puntaje,
            categoria_nps=enc.categoria_nps,
            canal=enc.canal,
            comentario=enc.comentario,
            created_at=enc.created_at,
        )

    def obtener_resumen(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
    ) -> ReclamosResumenOut:
        self.ensure_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        tasa = self._get_tasa_bcv()

        sedes_q = select(Cine).where(Cine.activo.is_(True)).order_by(Cine.nombre.asc())
        if cine_id is not None:
            sedes_q = sedes_q.where(Cine.id == cine_id)
        sedes = list(self.db.execute(sedes_q).scalars().all())

        casos = self.listar_casos(fecha_desde=f_desde, fecha_hasta=f_hasta, cine_id=cine_id, limit=1000)
        encuestas = self.listar_nps(fecha_desde=f_desde, fecha_hasta=f_hasta, cine_id=cine_id, limit=2000)

        # Boletos vendidos en taquilla del periodo por sede
        taq_rows = self.db.execute(
            select(TaquillaResumenDiario.cine_id, func.coalesce(func.sum(TaquillaResumenDiario.boletos_vendidos), 0))
            .where(and_(TaquillaResumenDiario.fecha >= f_desde, TaquillaResumenDiario.fecha <= f_hasta))
            .group_by(TaquillaResumenDiario.cine_id)
        ).all()
        boletos_por_sede: dict[int, int] = {int(cid): int(bol or 0) for cid, bol in taq_rows}

        por_sede: list[ReclamosSedeItem] = []
        tot_bol_circuito = 0
        for s in sedes:
            bol_s = max(500, boletos_por_sede.get(s.id, 3200))
            tot_bol_circuito += bol_s
            cs = [c for c in casos if c.cine_id == s.id]
            es = [e for e in encuestas if e.cine_id == s.id]
            reem = [c for c in cs if c.tipo == "reembolso"]
            cort = [c for c in cs if c.tipo == "cortesia"]
            bol_afec = sum(c.boletos_afectados for c in cs if c.tipo in ("reembolso", "cortesia"))
            tasa_1000 = _d2((Decimal(bol_afec) / Decimal(bol_s)) * Decimal("1000")) if bol_s > 0 else Decimal("0.00")
            monto_s = _d2(sum((c.monto_usd for c in cs), Decimal("0.00")))
            if es:
                prom = sum(1 for e in es if e.categoria_nps == "promotor")
                detr = sum(1 for e in es if e.categoria_nps == "detractor")
                nps_s = _d2(((Decimal(prom) - Decimal(detr)) / Decimal(len(es))) * Decimal("100"))
            else:
                nps_s = Decimal("0.00")
            por_sede.append(
                ReclamosSedeItem(
                    cine_id=s.id,
                    sede_nombre=s.nombre,
                    ciudad=s.ciudad,
                    boletos_vendidos_periodo=bol_s,
                    casos_totales=len(cs),
                    reembolsos_count=len(reem),
                    cortesias_count=len(cort),
                    boletos_reembolsados=bol_afec,
                    tasa_reembolso_por_1000=tasa_1000,
                    monto_impacto_usd=monto_s,
                    encuestas_nps=len(es),
                    nps_score=nps_s,
                )
            )
        por_sede.sort(key=lambda x: (-float(x.tasa_reembolso_por_1000), float(x.nps_score)))

        # Por motivo
        m_acc: dict[str, dict[str, Any]] = {}
        for c in casos:
            a = m_acc.setdefault(c.motivo, {"cnt": 0, "usd": Decimal("0.00")})
            a["cnt"] += 1
            a["usd"] += c.monto_usd
        tot_casos = len(casos)
        por_motivo = [
            ReclamosMotivoItem(
                motivo=k,
                motivo_label=MOTIVO_LABELS.get(k, k),
                casos=int(v["cnt"]),
                monto_usd=_d2(v["usd"]),
                porcentaje=_d2((Decimal(v["cnt"]) / Decimal(tot_casos)) * Decimal("100")) if tot_casos > 0 else Decimal("0.00"),
            )
            for k, v in m_acc.items()
        ]
        por_motivo.sort(key=lambda x: (-x.casos, -float(x.monto_usd)))

        tot_bol_afec = sum(c.boletos_afectados for c in casos if c.tipo in ("reembolso", "cortesia"))
        tasa_glob = _d2((Decimal(tot_bol_afec) / Decimal(tot_bol_circuito)) * Decimal("1000")) if tot_bol_circuito > 0 else Decimal("0.00")
        monto_glob = _d2(sum((c.monto_usd for c in casos), Decimal("0.00")))

        n_nps = len(encuestas)
        prom_n = sum(1 for e in encuestas if e.categoria_nps == "promotor")
        pas_n = sum(1 for e in encuestas if e.categoria_nps == "pasivo")
        det_n = sum(1 for e in encuestas if e.categoria_nps == "detractor")
        prom_pct = _d2((Decimal(prom_n) / Decimal(n_nps)) * Decimal("100")) if n_nps else Decimal("0.00")
        pas_pct = _d2((Decimal(pas_n) / Decimal(n_nps)) * Decimal("100")) if n_nps else Decimal("0.00")
        det_pct = _d2((Decimal(det_n) / Decimal(n_nps)) * Decimal("100")) if n_nps else Decimal("0.00")
        nps_glob = _d2(prom_pct - det_pct)

        return ReclamosResumenOut(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            tasa_bcv_vigente=tasa,
            boletos_vendidos_circuito=tot_bol_circuito,
            casos_totales=tot_casos,
            casos_abiertos=sum(1 for c in casos if c.estado in ("abierto", "en_revision")),
            reembolsos_totales=sum(1 for c in casos if c.tipo == "reembolso"),
            cortesias_totales=sum(1 for c in casos if c.tipo == "cortesia"),
            boletos_afectados_totales=tot_bol_afec,
            tasa_reembolso_por_1000=tasa_glob,
            monto_impacto_usd=monto_glob,
            monto_impacto_bs=_d2(monto_glob * tasa),
            nps_global=nps_glob,
            total_encuestas_nps=n_nps,
            promotores_pct=prom_pct,
            pasivos_pct=pas_pct,
            detractores_pct=det_pct,
            por_sede=por_sede,
            por_motivo=por_motivo,
        )

    def exportar_pdf(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id)
        casos = self.listar_casos(fecha_desde=res.fecha_desde, fecha_hasta=res.fecha_hasta, cine_id=cine_id, limit=25)
        pdf = CinesPdfBuilder(
            title="Reclamos, Reembolsos, Cortesías y Satisfacción NPS",
            subtitle="Control antifraude de devoluciones, pases de cortesía y pulso de experiencia del invitado",
            filtros=f"Periodo {res.fecha_desde.strftime('%d/%m/%Y')} al {res.fecha_hasta.strftime('%d/%m/%Y')}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=True,
            extra_meta=f"Tasa BCV: Bs. {float(res.tasa_bcv_vigente):,.4f}/USD",
        )
        pdf.add_kpis(
            [
                ("NPS Global del Circuito", f"{float(res.nps_global):+.1f}", f"{res.total_encuestas_nps} encuestas · {float(res.promotores_pct):.0f}% promotores", "success" if res.nps_global >= 50 else "warning"),
                ("Tasa Reembolso / 1.000 Bol.", f"{float(res.tasa_reembolso_por_1000):.2f}‰", f"{res.boletos_afectados_totales} bol. afectados de {res.boletos_vendidos_circuito:,}", "primary"),
                ("Impacto Económico (USD)", _fmt_usd(res.monto_impacto_usd), f"{_fmt_bs(res.monto_impacto_bs)} · {res.reembolsos_totales} reemb. / {res.cortesias_totales} cort.", "secondary"),
                ("Casos Registrados", str(res.casos_totales), f"{res.casos_abiertos} abiertos o en revisión", "warning" if res.casos_abiertos > 0 else "success"),
            ]
        )
        pdf.add_section_title("Causas Principales de Reclamos y Cortesías")
        pdf.add_table(
            ["Motivo", "Casos", "Impacto USD", "Participación"],
            [[m.motivo_label, str(m.casos), _fmt_usd(m.monto_usd), f"{float(m.porcentaje):.1f}%"] for m in res.por_motivo],
            width_ratios=[2.5, 0.8, 1.0, 0.8],
            aligns=["left", "right", "right", "right"],
        )
        if len(res.por_sede) > 5:
            pdf.elements.append(PageBreak())
        pdf.add_section_title(f"Ranking por Sede — Tasa de Reembolso y NPS ({len(res.por_sede)} complejos)")
        pdf.add_table(
            ["Sede", "Ciudad", "Boletos Vend.", "Casos", "Reemb.", "Cortesías", "Tasa / 1.000", "Impacto ($)", "NPS", "Encuestas"],
            [
                [
                    s.sede_nombre,
                    s.ciudad,
                    f"{s.boletos_vendidos_periodo:,}",
                    str(s.casos_totales),
                    str(s.reembolsos_count),
                    str(s.cortesias_count),
                    f"{float(s.tasa_reembolso_por_1000):.2f}‰",
                    _fmt_usd(s.monto_impacto_usd),
                    f"{float(s.nps_score):+.1f}",
                    str(s.encuestas_nps),
                ]
                for s in res.por_sede
            ],
            width_ratios=[1.6, 1.0, 0.9, 0.6, 0.65, 0.7, 0.85, 0.9, 0.7, 0.7],
            aligns=["left", "left", "right", "right", "right", "right", "right", "right", "right", "right"],
        )
        if casos:
            pdf.elements.append(PageBreak())
            pdf.add_section_title(f"Detalle Reciente de Casos ({len(casos)} registros)")
            pdf.add_table(
                ["Código", "Fecha", "Sede", "Tipo", "Motivo", "Cliente", "Bol.", "Monto ($)", "Estado"],
                [
                    [
                        c.codigo,
                        c.fecha_evento.strftime("%d/%m/%Y"),
                        c.sede_nombre,
                        TIPO_LABELS.get(c.tipo, c.tipo),
                        c.motivo_label,
                        c.cliente_nombre,
                        str(c.boletos_afectados),
                        _fmt_usd(c.monto_usd),
                        ESTADO_LABELS.get(c.estado, c.estado),
                    ]
                    for c in casos
                ],
                width_ratios=[0.9, 0.75, 1.2, 0.85, 1.4, 1.2, 0.45, 0.8, 0.8],
                aligns=["left", "center", "left", "left", "left", "left", "right", "right", "center"],
            )
        fn = f"Reclamos_NPS_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.pdf"
        return pdf.to_bytes(), "application/pdf", fn

    def exportar_excel(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, cine_id=cine_id)
        casos = self.listar_casos(fecha_desde=res.fecha_desde, fecha_hasta=res.fecha_hasta, cine_id=cine_id, limit=500)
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
        ws1.title = "Sedes y NPS"
        _fill(
            ws1,
            ["Sede", "Ciudad", "Boletos Vendidos", "Casos", "Reembolsos", "Cortesías", "Tasa / 1000", "Impacto ($)", "NPS", "Encuestas"],
            [[s.sede_nombre, s.ciudad, s.boletos_vendidos_periodo, s.casos_totales, s.reembolsos_count, s.cortesias_count, float(s.tasa_reembolso_por_1000), float(s.monto_impacto_usd), float(s.nps_score), s.encuestas_nps] for s in res.por_sede],
        )
        ws2 = wb.create_sheet("Casos y Cortesías")
        _fill(
            ws2,
            ["Código", "Fecha", "Sede", "Tipo", "Motivo", "Película", "Cliente", "Boletos", "Monto USD", "Monto Bs", "Estado", "Aprobado Por"],
            [[c.codigo, c.fecha_evento.strftime("%d/%m/%Y"), c.sede_nombre, TIPO_LABELS.get(c.tipo, c.tipo), c.motivo_label, c.pelicula_titulo or "", c.cliente_nombre, c.boletos_afectados, float(c.monto_usd), float(c.monto_bs), c.estado, c.aprobado_por_nombre or ""] for c in casos],
        )
        buf = BytesIO()
        wb.save(buf)
        fn = f"Reclamos_NPS_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.xlsx"
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fn
