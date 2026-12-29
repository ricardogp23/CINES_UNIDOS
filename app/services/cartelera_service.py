from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
from uuid import uuid4

from fastapi import HTTPException, status
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.eventos import EventoB2B
from app.models.operaciones import Cine, Sala
from app.models.pos import FuncionVista
from app.schemas.cartelera import (
    CarteleraKpis,
    CarteleraRentabilidadResponse,
    DecisionPeliculaItem,
    FuncionEstadoUpdate,
    FuncionProgramadaRead,
    ProgramacionCarteleraResponse,
    ProgramarFuncionCreate,
    RentabilidadFormatoItem,
    RentabilidadFranjaItem,
    RentabilidadSedeItem,
)
from app.services.bcv_service import get_tasa_bcv_from_db

VET_TZ = timezone(timedelta(hours=-4))
Q2 = Decimal("0.01")


def _d2(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Q2, rounding=ROUND_HALF_UP)


def _franja_de_hora(hora_vet: int) -> tuple[str, str]:
    if hora_vet < 14:
        return ("Matinée", "11:00–13:59")
    if hora_vet < 17:
        return ("Tarde", "14:00–16:59")
    if hora_vet < 21:
        return ("Estelar", "17:00–20:59")
    return ("Nocturna", "21:00–23:59")


def _parse_hhmm(hhmm: str) -> time:
    parts = hhmm.strip().split(":")
    if len(parts) != 2:
        raise HTTPException(400, "Hora inválida; use formato HH:MM.")
    h, m = int(parts[0]), int(parts[1])
    if not (0 <= h <= 23 and 0 <= m <= 59):
        raise HTTPException(400, "Hora fuera de rango (00:00–23:59).")
    return time(h, m)


class CarteleraService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def _tasa_bcv(self) -> Decimal:
        row = get_tasa_bcv_from_db(self.db)
        if row and row.tasa_usd and row.tasa_usd > 0:
            return Decimal(str(row.tasa_usd))
        return Decimal("1.00")

    def rentabilidad(
        self,
        *,
        fecha_desde: date,
        fecha_hasta: date,
        cine_id: int | None = None,
        formato: str | None = None,
        umbral_ocupacion_baja: Decimal = Decimal("25.00"),
    ) -> CarteleraRentabilidadResponse:
        if fecha_hasta < fecha_desde:
            raise HTTPException(400, "fecha_hasta no puede ser anterior a fecha_desde.")

        ini_utc = datetime.combine(fecha_desde, time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
        fin_utc = datetime.combine(fecha_hasta + timedelta(days=1), time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
        tasa_bcv = self._tasa_bcv()

        stmt = (
            select(FuncionVista)
            .where(
                FuncionVista.inicio_utc >= ini_utc,
                FuncionVista.inicio_utc < fin_utc,
                FuncionVista.estado != "cancelada",
            )
            .order_by(FuncionVista.inicio_utc.asc())
        )
        if cine_id is not None:
            stmt = stmt.where(FuncionVista.cine_id == cine_id)
        if formato:
            stmt = stmt.where(FuncionVista.formato == formato.strip())

        funciones = list(self.db.scalars(stmt).all())
        cines_map = {c.id: c for c in self.db.scalars(select(Cine)).all()}

        tot_func = len(funciones)
        tot_bol = 0
        tot_cap = 0
        tot_usd = Decimal("0.00")
        tot_bs = Decimal("0.00")

        by_fmt: dict[str, dict] = {}
        by_film: dict[str, dict] = {}
        by_franja: dict[str, dict] = {
            "Matinée": {"rango": "11:00–13:59", "func": 0, "bol": 0, "cap": 0, "usd": Decimal("0.00")},
            "Tarde": {"rango": "14:00–16:59", "func": 0, "bol": 0, "cap": 0, "usd": Decimal("0.00")},
            "Estelar": {"rango": "17:00–20:59", "func": 0, "bol": 0, "cap": 0, "usd": Decimal("0.00")},
            "Nocturna": {"rango": "21:00–23:59", "func": 0, "bol": 0, "cap": 0, "usd": Decimal("0.00")},
        }
        by_sede: dict[int, dict] = {}

        for f in funciones:
            fmt = (f.formato or "2D").strip()
            lang = (f.idioma or "SUB").strip().upper()
            bol = int(f.boletos_vendidos or 0)
            cap = int(f.capacidad_sala or 0)
            usd = Decimal(str(f.recaudacion_usd or 0))
            bs = Decimal(str(f.recaudacion_bs or 0))
            if bs <= 0 and usd > 0:
                bs = _d2(usd * tasa_bcv)

            tot_bol += bol
            tot_cap += cap
            tot_usd += usd
            tot_bs += bs

            # Por formato
            ef = by_fmt.setdefault(
                fmt,
                {"sedes": set(), "func": 0, "bol": 0, "cap": 0, "usd": Decimal("0.00"), "bs": Decimal("0.00")},
            )
            ef["sedes"].add(f.cine_id)
            ef["func"] += 1
            ef["bol"] += bol
            ef["cap"] += cap
            ef["usd"] += usd
            ef["bs"] += bs

            # Por película
            titulo_key = (f.pelicula_titulo or "Sin título").strip().lower()
            ep = by_film.setdefault(
                titulo_key,
                {
                    "titulo": (f.pelicula_titulo or "Sin título").strip(),
                    "code": f.vista_film_code,
                    "formatos": set(),
                    "idiomas": set(),
                    "sedes": set(),
                    "func": 0,
                    "bol": 0,
                    "cap": 0,
                    "usd": Decimal("0.00"),
                    "bs": Decimal("0.00"),
                },
            )
            ep["formatos"].add(fmt)
            ep["idiomas"].add(lang)
            ep["sedes"].add(f.cine_id)
            ep["func"] += 1
            ep["bol"] += bol
            ep["cap"] += cap
            ep["usd"] += usd
            ep["bs"] += bs

            # Por franja horaria VET
            h_vet = f.inicio_utc.astimezone(VET_TZ).hour
            franja_nombre, _ = _franja_de_hora(h_vet)
            fr = by_franja[franja_nombre]
            fr["func"] += 1
            fr["bol"] += bol
            fr["cap"] += cap
            fr["usd"] += usd

            # Por sede
            es = by_sede.setdefault(
                f.cine_id,
                {"func": 0, "bol": 0, "cap": 0, "usd": Decimal("0.00"), "fmt_usd": defaultdict(Decimal)},
            )
            es["func"] += 1
            es["bol"] += bol
            es["cap"] += cap
            es["usd"] += usd
            es["fmt_usd"][fmt] += usd

        por_formato: list[RentabilidadFormatoItem] = []
        for fmt, e in sorted(by_fmt.items(), key=lambda kv: (-kv[1]["usd"], kv[0])):
            ocup = _d2((Decimal(e["bol"]) / Decimal(e["cap"])) * 100) if e["cap"] > 0 else Decimal("0.00")
            ticket = _d2(e["usd"] / Decimal(e["bol"])) if e["bol"] > 0 else Decimal("0.00")
            ing_func = _d2(e["usd"] / Decimal(e["func"])) if e["func"] > 0 else Decimal("0.00")
            revpas = _d2(e["usd"] / Decimal(e["cap"])) if e["cap"] > 0 else Decimal("0.00")
            part = _d2((e["usd"] / tot_usd) * 100) if tot_usd > 0 else Decimal("0.00")
            por_formato.append(
                RentabilidadFormatoItem(
                    formato=fmt,
                    funciones=e["func"],
                    sedes_count=len(e["sedes"]),
                    capacidad_total=e["cap"],
                    boletos_vendidos=e["bol"],
                    ocupacion_pct=ocup,
                    recaudacion_usd=_d2(e["usd"]),
                    recaudacion_bs=_d2(e["bs"]),
                    ticket_promedio_usd=ticket,
                    ingreso_por_funcion_usd=ing_func,
                    revpas_usd=revpas,
                    participacion_pct=part,
                )
            )

        decisiones: list[DecisionPeliculaItem] = []
        baja_ocup_count = 0
        for e in sorted(by_film.values(), key=lambda x: (-x["usd"], x["titulo"])):
            ocup = _d2((Decimal(e["bol"]) / Decimal(e["cap"])) * 100) if e["cap"] > 0 else Decimal("0.00")
            ticket = _d2(e["usd"] / Decimal(e["bol"])) if e["bol"] > 0 else Decimal("0.00")
            revpas = _d2(e["usd"] / Decimal(e["cap"])) if e["cap"] > 0 else Decimal("0.00")
            part = _d2((e["usd"] / tot_usd) * 100) if tot_usd > 0 else Decimal("0.00")

            if ocup >= Decimal("55.00"):
                rec = "mantener_ampliar"
                motivo = "Alta demanda: mantener en salas principales y priorizar tanda Estelar"
            elif ocup < umbral_ocupacion_baja and e["func"] >= 3:
                rec = "reducir_retirar"
                baja_ocup_count += 1
                motivo = f"Ocupación bajo {umbral_ocupacion_baja}%: reducir funciones o mover a sala menor"
            else:
                rec = "evaluar_horario"
                motivo = "Desempeño medio: concentrar en horarios Estelar (17–21h) y fin de semana"

            decisiones.append(
                DecisionPeliculaItem(
                    pelicula_titulo=e["titulo"],
                    vista_film_code=e["code"],
                    formatos=sorted(e["formatos"]),
                    idiomas=sorted(e["idiomas"]),
                    sedes_count=len(e["sedes"]),
                    funciones=e["func"],
                    boletos_vendidos=e["bol"],
                    capacidad_total=e["cap"],
                    ocupacion_pct=ocup,
                    recaudacion_usd=_d2(e["usd"]),
                    recaudacion_bs=_d2(e["bs"]),
                    ticket_promedio_usd=ticket,
                    revpas_usd=revpas,
                    participacion_pct=part,
                    recomendacion=rec,
                    motivo_recomendacion=motivo,
                )
            )

        por_franja = [
            RentabilidadFranjaItem(
                franja=nombre,
                rango=fr["rango"],
                funciones=fr["func"],
                boletos_vendidos=fr["bol"],
                ocupacion_pct=_d2((Decimal(fr["bol"]) / Decimal(fr["cap"])) * 100) if fr["cap"] > 0 else Decimal("0.00"),
                recaudacion_usd=_d2(fr["usd"]),
                revpas_usd=_d2(fr["usd"] / Decimal(fr["cap"])) if fr["cap"] > 0 else Decimal("0.00"),
            )
            for nombre, fr in by_franja.items()
        ]

        ranking_sedes: list[RentabilidadSedeItem] = []
        for cid, e in sorted(by_sede.items(), key=lambda kv: (-kv[1]["usd"], kv[0])):
            cine = cines_map.get(cid)
            ocup = _d2((Decimal(e["bol"]) / Decimal(e["cap"])) * 100) if e["cap"] > 0 else Decimal("0.00")
            revpas = _d2(e["usd"] / Decimal(e["cap"])) if e["cap"] > 0 else Decimal("0.00")
            fmt_lider = (
                max(e["fmt_usd"].items(), key=lambda kv: kv[1])[0]
                if e["fmt_usd"]
                else None
            )
            ranking_sedes.append(
                RentabilidadSedeItem(
                    cine_id=cid,
                    sede_nombre=cine.nombre if cine else f"Sede #{cid}",
                    ciudad=cine.ciudad if cine else "",
                    funciones=e["func"],
                    boletos_vendidos=e["bol"],
                    ocupacion_pct=ocup,
                    recaudacion_usd=_d2(e["usd"]),
                    revpas_usd=revpas,
                    formato_lider=fmt_lider,
                )
            )

        formato_top_revpas = (
            max(por_formato, key=lambda item: item.revpas_usd).formato
            if por_formato
            else None
        )

        kpis = CarteleraKpis(
            total_funciones=tot_func,
            total_boletos=tot_bol,
            capacidad_total=tot_cap,
            ocupacion_promedio_pct=_d2((Decimal(tot_bol) / Decimal(tot_cap)) * 100) if tot_cap > 0 else Decimal("0.00"),
            recaudacion_total_usd=_d2(tot_usd),
            recaudacion_total_bs=_d2(tot_bs),
            ticket_promedio_usd=_d2(tot_usd / Decimal(tot_bol)) if tot_bol > 0 else Decimal("0.00"),
            revpas_promedio_usd=_d2(tot_usd / Decimal(tot_cap)) if tot_cap > 0 else Decimal("0.00"),
            formato_mas_rentable=formato_top_revpas,
            peliculas_baja_ocupacion=baja_ocup_count,
        )

        return CarteleraRentabilidadResponse(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            umbral_ocupacion_baja=umbral_ocupacion_baja,
            tasa_bcv=tasa_bcv,
            kpis=kpis,
            por_formato=por_formato,
            decisiones_peliculas=decisiones,
            por_franja=por_franja,
            ranking_sedes=ranking_sedes,
        )

    def programacion(
        self,
        *,
        fecha: date,
        cine_id: int | None = None,
        formato: str | None = None,
        pelicula: str | None = None,
        limit: int = 200,
    ) -> ProgramacionCarteleraResponse:
        ini_utc = datetime.combine(fecha, time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
        fin_utc = datetime.combine(fecha + timedelta(days=1), time.min, tzinfo=VET_TZ).astimezone(timezone.utc)

        stmt = (
            select(FuncionVista)
            .where(FuncionVista.inicio_utc >= ini_utc, FuncionVista.inicio_utc < fin_utc)
            .order_by(FuncionVista.inicio_utc.asc(), FuncionVista.cine_id.asc())
        )
        if cine_id is not None:
            stmt = stmt.where(FuncionVista.cine_id == cine_id)
        if formato:
            stmt = stmt.where(FuncionVista.formato == formato.strip())
        if pelicula and pelicula.strip():
            stmt = stmt.where(FuncionVista.pelicula_titulo.ilike(f"%{pelicula.strip()}%"))

        rows = list(self.db.scalars(stmt.limit(limit)).all())
        cines_map = {c.id: c.nombre for c in self.db.scalars(select(Cine)).all()}
        salas_map = {s.id: s.nombre for s in self.db.scalars(select(Sala)).all()}

        # Catálogo reciente de títulos para autocompletar al programar
        recent_titles = sorted(
            {
                t
                for t in self.db.scalars(
                    select(FuncionVista.pelicula_titulo).distinct().limit(60)
                ).all()
                if t
            }
        )

        items: list[FuncionProgramadaRead] = []
        for f in rows:
            dt_vet = f.inicio_utc.astimezone(VET_TZ)
            cap = int(f.capacidad_sala or 0)
            bol = int(f.boletos_vendidos or 0)
            ocup = _d2((Decimal(bol) / Decimal(cap)) * 100) if cap > 0 else Decimal("0.00")
            sala_lbl = (
                salas_map.get(f.sala_id, f"Sala {f.vista_screen_number or '?'}")
                if f.sala_id
                else f"Sala {f.vista_screen_number or '?'}"
            )
            items.append(
                FuncionProgramadaRead(
                    id=f.id,
                    vista_session_id=f.vista_session_id,
                    cine_id=f.cine_id,
                    sede_nombre=cines_map.get(f.cine_id, f"Sede #{f.cine_id}"),
                    sala_id=f.sala_id,
                    sala_nombre=sala_lbl,
                    pelicula_titulo=f.pelicula_titulo,
                    vista_film_code=f.vista_film_code,
                    formato=f.formato or "2D",
                    idioma=(f.idioma or "SUB").upper(),
                    inicio_utc=f.inicio_utc,
                    fin_utc=f.fin_utc,
                    hora_vet=dt_vet.strftime("%H:%M"),
                    fecha_vet=dt_vet.strftime("%d/%m/%Y"),
                    capacidad_sala=cap,
                    boletos_vendidos=bol,
                    ocupacion_pct=ocup,
                    recaudacion_usd=_d2(f.recaudacion_usd or 0),
                    estado=f.estado,
                )
            )

        return ProgramacionCarteleraResponse(
            fecha=fecha,
            cine_id=cine_id,
            total=len(items),
            peliculas_disponibles=recent_titles,
            items=items,
        )

    def programar_funcion(self, payload: ProgramarFuncionCreate) -> FuncionProgramadaRead:
        cine = self.db.get(Cine, payload.cine_id)
        if cine is None or not cine.activo:
            raise HTTPException(404, f"Sede {payload.cine_id} no encontrada o inactiva.")
        sala = self.db.get(Sala, payload.sala_id)
        if sala is None or sala.cine_id != cine.id:
            raise HTTPException(400, "La sala seleccionada no pertenece a la sede indicada.")

        hora_ini = _parse_hhmm(payload.hora_inicio_vet)
        inicio_vet = datetime.combine(payload.fecha, hora_ini, tzinfo=VET_TZ)
        fin_vet = inicio_vet + timedelta(minutes=payload.duracion_minutos)
        inicio_utc = inicio_vet.astimezone(timezone.utc)
        fin_utc = fin_vet.astimezone(timezone.utc)

        # 1. Validación anti-choque contra otras funciones en la misma sala
        ventana_ini = inicio_utc - timedelta(hours=4)
        ventana_fin = fin_utc + timedelta(hours=4)
        existentes = list(
            self.db.scalars(
                select(FuncionVista).where(
                    FuncionVista.sala_id == sala.id,
                    FuncionVista.estado != "cancelada",
                    FuncionVista.inicio_utc >= ventana_ini,
                    FuncionVista.inicio_utc <= ventana_fin,
                )
            ).all()
        )
        for ex in existentes:
            ex_fin = ex.fin_utc or (ex.inicio_utc + timedelta(minutes=135))
            if ex.inicio_utc < fin_utc and ex_fin > inicio_utc:
                h_ex = ex.inicio_utc.astimezone(VET_TZ).strftime("%H:%M")
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Conflicto en {sala.nombre}: ya está programada «{ex.pelicula_titulo}» a las {h_ex} VET.",
                )

        # 2. Validación anti-choque contra Eventos B2B confirmados/reservados en la misma sala y fecha
        eventos_sala = list(
            self.db.scalars(
                select(EventoB2B).where(
                    EventoB2B.sala_id == sala.id,
                    EventoB2B.fecha_evento == payload.fecha,
                    EventoB2B.estado.in_(("cotizado", "anticipo_recibido", "confirmado")),
                )
            ).all()
        )
        for ev in eventos_sala:
            ev_ini_t = _parse_hhmm(ev.hora_inicio)
            ev_fin_t = _parse_hhmm(ev.hora_fin)
            ev_ini_dt = datetime.combine(payload.fecha, ev_ini_t, tzinfo=VET_TZ)
            ev_fin_dt = datetime.combine(payload.fecha, ev_fin_t, tzinfo=VET_TZ)
            if ev_fin_dt <= ev_ini_dt:
                ev_fin_dt += timedelta(days=1)
            if ev_ini_dt < fin_vet and ev_fin_dt > inicio_vet:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Conflicto con Evento B2B {ev.codigo} («{ev.titulo_evento}», {ev.hora_inicio}–{ev.hora_fin}) en {sala.nombre}.",
                )

        func_row = FuncionVista(
            vista_session_id=f"CU-PROG-{payload.cine_id}-{payload.sala_id}-{uuid4().hex[:10].upper()}",
            cine_id=cine.id,
            sala_id=sala.id,
            vista_screen_number=str(sala.id),
            vista_film_code=(payload.vista_film_code or "").strip() or None,
            pelicula_titulo=payload.pelicula_titulo.strip(),
            formato=payload.formato,
            idioma=payload.idioma,
            inicio_utc=inicio_utc,
            fin_utc=fin_utc,
            capacidad_sala=int(sala.capacidad or 180),
            boletos_vendidos=0,
            recaudacion_usd=Decimal("0.00"),
            recaudacion_bs=Decimal("0.00"),
            estado="programada",
        )
        self.db.add(func_row)
        self.db.commit()
        self.db.refresh(func_row)

        return FuncionProgramadaRead(
            id=func_row.id,
            vista_session_id=func_row.vista_session_id,
            cine_id=cine.id,
            sede_nombre=cine.nombre,
            sala_id=sala.id,
            sala_nombre=sala.nombre,
            pelicula_titulo=func_row.pelicula_titulo,
            vista_film_code=func_row.vista_film_code,
            formato=func_row.formato or "2D",
            idioma=func_row.idioma or "SUB",
            inicio_utc=func_row.inicio_utc,
            fin_utc=func_row.fin_utc,
            hora_vet=inicio_vet.strftime("%H:%M"),
            fecha_vet=inicio_vet.strftime("%d/%m/%Y"),
            capacidad_sala=func_row.capacidad_sala,
            boletos_vendidos=0,
            ocupacion_pct=Decimal("0.00"),
            recaudacion_usd=Decimal("0.00"),
            estado=func_row.estado,
        )

    def actualizar_estado_funcion(
        self, funcion_id: int, payload: FuncionEstadoUpdate
    ) -> FuncionProgramadaRead:
        func_row = self.db.get(FuncionVista, funcion_id)
        if func_row is None:
            raise HTTPException(404, f"Función #{funcion_id} no encontrada.")
        func_row.estado = payload.estado
        self.db.add(func_row)
        self.db.commit()
        self.db.refresh(func_row)

        cine = self.db.get(Cine, func_row.cine_id)
        sala = self.db.get(Sala, func_row.sala_id) if func_row.sala_id else None
        dt_vet = func_row.inicio_utc.astimezone(VET_TZ)
        cap = int(func_row.capacidad_sala or 0)
        bol = int(func_row.boletos_vendidos or 0)
        ocup = _d2((Decimal(bol) / Decimal(cap)) * 100) if cap > 0 else Decimal("0.00")

        return FuncionProgramadaRead(
            id=func_row.id,
            vista_session_id=func_row.vista_session_id,
            cine_id=func_row.cine_id,
            sede_nombre=cine.nombre if cine else f"Sede #{func_row.cine_id}",
            sala_id=func_row.sala_id,
            sala_nombre=sala.nombre if sala else f"Sala {func_row.vista_screen_number or '?'}",
            pelicula_titulo=func_row.pelicula_titulo,
            vista_film_code=func_row.vista_film_code,
            formato=func_row.formato or "2D",
            idioma=(func_row.idioma or "SUB").upper(),
            inicio_utc=func_row.inicio_utc,
            fin_utc=func_row.fin_utc,
            hora_vet=dt_vet.strftime("%H:%M"),
            fecha_vet=dt_vet.strftime("%d/%m/%Y"),
            capacidad_sala=cap,
            boletos_vendidos=bol,
            ocupacion_pct=ocup,
            recaudacion_usd=_d2(func_row.recaudacion_usd or 0),
            estado=func_row.estado,
        )

    def exportar_excel(
        self,
        *,
        fecha_desde: date,
        fecha_hasta: date,
        cine_id: int | None = None,
        formato: str | None = None,
    ) -> bytes:
        data = self.rentabilidad(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            formato=formato,
        )
        wb = Workbook()
        header_fill = PatternFill("solid", fgColor="4A1520")
        header_font = Font(bold=True, color="FFFFFF")

        ws1 = wb.active
        ws1.title = "Rentabilidad por Formato"
        h1 = [
            "Formato",
            "Sedes",
            "Funciones",
            "Capacidad",
            "Boletos",
            "Ocupación %",
            "Ticket Prom. ($)",
            "Ingreso/Func. ($)",
            "RevPAS ($/Butaca)",
            "Recaudación ($)",
            "Recaudación (Bs.)",
            "Participación %",
        ]
        ws1.append(h1)
        for i in range(1, len(h1) + 1):
            c = ws1.cell(row=1, column=i)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center")

        for item in data.por_formato:
            ws1.append(
                [
                    item.formato,
                    item.sedes_count,
                    item.funciones,
                    item.capacidad_total,
                    item.boletos_vendidos,
                    float(item.ocupacion_pct),
                    float(item.ticket_promedio_usd),
                    float(item.ingreso_por_funcion_usd),
                    float(item.revpas_usd),
                    float(item.recaudacion_usd),
                    float(item.recaudacion_bs),
                    float(item.participacion_pct),
                ]
            )

        ws2 = wb.create_sheet("Decisiones de Cartelera")
        h2 = [
            "Película",
            "Formatos",
            "Idiomas",
            "Sedes",
            "Funciones",
            "Boletos",
            "Ocupación %",
            "RevPAS ($/Butaca)",
            "Recaudación ($)",
            "Participación %",
            "Recomendación",
            "Acción sugerida",
        ]
        ws2.append(h2)
        for i in range(1, len(h2) + 1):
            c = ws2.cell(row=1, column=i)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center")

        rec_label = {
            "mantener_ampliar": "Mantener / Ampliar",
            "evaluar_horario": "Evaluar horario",
            "reducir_retirar": "Reducir / Retirar",
        }
        for p in data.decisiones_peliculas:
            ws2.append(
                [
                    p.pelicula_titulo,
                    ", ".join(p.formatos),
                    ", ".join(p.idiomas),
                    p.sedes_count,
                    p.funciones,
                    p.boletos_vendidos,
                    float(p.ocupacion_pct),
                    float(p.revpas_usd),
                    float(p.recaudacion_usd),
                    float(p.participacion_pct),
                    rec_label.get(p.recomendacion, p.recomendacion),
                    p.motivo_recomendacion,
                ]
            )

        for ws in (ws1, ws2):
            for col in ws.columns:
                ws.column_dimensions[col[0].column_letter].width = 18

        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue()
