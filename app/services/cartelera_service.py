from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
from uuid import uuid4

from fastapi import HTTPException, status
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.cartelera import PeliculaCartelera, TarifaFormatoVE
from app.models.eventos import EventoB2B
from app.models.operaciones import Cine, Sala
from app.models.pos import FuncionVista
from app.schemas.cartelera import (
    CarteleraKpis,
    CarteleraRentabilidadResponse,
    DecisionPeliculaItem,
    FuncionEstadoUpdate,
    FuncionProgramadaRead,
    FuncionProgramadaUpdate,
    PeliculaCarteleraCreate,
    PeliculaCarteleraRead,
    PeliculaCarteleraUpdate,
    ProgramacionCarteleraResponse,
    ProgramarFuncionCreate,
    RentabilidadFormatoItem,
    RentabilidadFranjaItem,
    RentabilidadSedeItem,
    TarifaFormatoVERead,
    TarifaFormatoVEUpdate,
)
from app.services.bcv_service import get_tasa_bcv_from_db

VET_TZ = timezone(timedelta(hours=-4))
Q2 = Decimal("0.01")

TARIFAS_BASE_VE: tuple[tuple[str, Decimal, Decimal, Decimal, Decimal, int, int], ...] = (
    ("Infinity Vision Atmos", Decimal("6.50"), Decimal("4.00"), Decimal("60.00"), Decimal("25.00"), 15, 1),
    ("Infinity Vision", Decimal("6.00"), Decimal("3.60"), Decimal("58.00"), Decimal("25.00"), 15, 2),
    ("Dolby Atmos", Decimal("5.50"), Decimal("3.30"), Decimal("55.00"), Decimal("25.00"), 15, 3),
    ("Premium", Decimal("7.00"), Decimal("4.20"), Decimal("55.00"), Decimal("25.00"), 20, 4),
    ("3D", Decimal("5.00"), Decimal("3.00"), Decimal("52.00"), Decimal("25.00"), 15, 5),
    ("2D", Decimal("4.20"), Decimal("2.50"), Decimal("50.00"), Decimal("25.00"), 15, 6),
)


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
    try:
        h, m = int(parts[0]), int(parts[1])
    except ValueError as exc:
        raise HTTPException(400, "Hora inválida; use formato numérico HH:MM.") from exc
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

    def _ensure_tarifas_base(self) -> dict[str, TarifaFormatoVE]:
        rows = list(
            self.db.scalars(select(TarifaFormatoVE).order_by(TarifaFormatoVE.orden.asc())).all()
        )
        if not rows:
            for fmt, tarifa, revpas, ocup, baja, buf, orden in TARIFAS_BASE_VE:
                row = TarifaFormatoVE(
                    formato=fmt,
                    tarifa_referencia_usd=tarifa,
                    meta_revpas_usd=revpas,
                    meta_ocupacion_pct=ocup,
                    umbral_baja_ocupacion_pct=baja,
                    buffer_limpieza_min=buf,
                    orden=orden,
                    activo=True,
                )
                self.db.add(row)
            self.db.commit()
            rows = list(
                self.db.scalars(select(TarifaFormatoVE).order_by(TarifaFormatoVE.orden.asc())).all()
            )
        return {r.formato: r for r in rows}

    def _buffer_limpieza_min(self, formato: str | None) -> int:
        if not formato:
            return 15
        row = self.db.scalar(
            select(TarifaFormatoVE).where(TarifaFormatoVE.formato == formato.strip())
        )
        return int(row.buffer_limpieza_min) if row is not None else 15

    def _funcion_to_read(
        self,
        func_row: FuncionVista,
        cines_map: dict[int, str],
        salas_map: dict[int, str],
    ) -> FuncionProgramadaRead:
        dt_vet = func_row.inicio_utc.astimezone(VET_TZ)
        fin_dt_vet = func_row.fin_utc.astimezone(VET_TZ) if func_row.fin_utc else None
        dur_min = (
            max(45, int(round((func_row.fin_utc - func_row.inicio_utc).total_seconds() / 60)))
            if func_row.fin_utc
            else 130
        )
        cap = int(func_row.capacidad_sala or 0)
        bol = int(func_row.boletos_vendidos or 0)
        ocup = _d2((Decimal(bol) / Decimal(cap)) * 100) if cap > 0 else Decimal("0.00")
        sala_lbl = (
            salas_map.get(func_row.sala_id, f"Sala {func_row.vista_screen_number or '?'}")
            if func_row.sala_id
            else f"Sala {func_row.vista_screen_number or '?'}"
        )
        return FuncionProgramadaRead(
            id=func_row.id,
            vista_session_id=func_row.vista_session_id,
            cine_id=func_row.cine_id,
            sede_nombre=cines_map.get(func_row.cine_id, f"Sede #{func_row.cine_id}"),
            sala_id=func_row.sala_id,
            sala_nombre=sala_lbl,
            pelicula_id=func_row.pelicula_id,
            pelicula_titulo=func_row.pelicula_titulo,
            vista_film_code=func_row.vista_film_code,
            formato=func_row.formato or "2D",
            idioma=(func_row.idioma or "SUB").upper(),
            inicio_utc=func_row.inicio_utc,
            fin_utc=func_row.fin_utc,
            duracion_minutos=dur_min,
            hora_vet=dt_vet.strftime("%H:%M"),
            hora_fin_vet=fin_dt_vet.strftime("%H:%M") if fin_dt_vet else None,
            fecha_vet=dt_vet.strftime("%d/%m/%Y"),
            fecha_iso_vet=dt_vet.strftime("%Y-%m-%d"),
            capacidad_sala=cap,
            boletos_vendidos=bol,
            ocupacion_pct=ocup,
            recaudacion_usd=_d2(func_row.recaudacion_usd or 0),
            estado=func_row.estado,
            origen=func_row.origen or "vista_pos",
            notas_programacion=func_row.notas_programacion,
        )

    def _validar_disponibilidad_sala(
        self,
        *,
        sala: Sala,
        inicio_utc: datetime,
        fin_utc: datetime,
        buffer_min: int,
        excluir_funcion_id: int | None = None,
    ) -> None:
        """Valida cero choques contra funciones activas (incluyendo aseo/limpieza) y Eventos B2B."""
        inicio_vet = inicio_utc.astimezone(VET_TZ)
        fin_vet = fin_utc.astimezone(VET_TZ)
        buffer_delta = timedelta(minutes=max(0, buffer_min))

        # 1. Choques contra otras funciones en la misma sala
        ventana_ini = inicio_utc - timedelta(hours=5)
        ventana_fin = fin_utc + timedelta(hours=5)
        stmt = select(FuncionVista).where(
            FuncionVista.sala_id == sala.id,
            FuncionVista.estado != "cancelada",
            FuncionVista.inicio_utc >= ventana_ini,
            FuncionVista.inicio_utc <= ventana_fin,
        )
        if excluir_funcion_id is not None:
            stmt = stmt.where(FuncionVista.id != excluir_funcion_id)

        for ex in self.db.scalars(stmt).all():
            ex_fin = ex.fin_utc or (ex.inicio_utc + timedelta(minutes=135))
            # Aplicar margen de limpieza entre funciones consecutivas
            if ex.inicio_utc < (fin_utc + buffer_delta) and (ex_fin + buffer_delta) > inicio_utc:
                h_ini_ex = ex.inicio_utc.astimezone(VET_TZ).strftime("%H:%M")
                h_fin_ex = ex_fin.astimezone(VET_TZ).strftime("%H:%M")
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"Conflicto en {sala.nombre}: «{ex.pelicula_titulo}» ocupa {h_ini_ex}–{h_fin_ex} VET "
                        f"(se requieren {buffer_min} min de aseo entre funciones)."
                    ),
                )

        # 2. Choques contra Eventos B2B (incluye eventos del día anterior que crucen medianoche)
        fechas_check = {
            inicio_vet.date() - timedelta(days=1),
            inicio_vet.date(),
            fin_vet.date(),
        }
        eventos_sala = list(
            self.db.scalars(
                select(EventoB2B).where(
                    EventoB2B.sala_id == sala.id,
                    EventoB2B.fecha_evento.in_(fechas_check),
                    EventoB2B.estado.in_(("cotizado", "anticipo_recibido", "confirmado")),
                )
            ).all()
        )
        for ev in eventos_sala:
            ev_ini_t = _parse_hhmm(ev.hora_inicio)
            ev_fin_t = _parse_hhmm(ev.hora_fin)
            ev_ini_dt = datetime.combine(ev.fecha_evento, ev_ini_t, tzinfo=VET_TZ)
            ev_fin_dt = datetime.combine(ev.fecha_evento, ev_fin_t, tzinfo=VET_TZ)
            if ev_fin_dt <= ev_ini_dt:
                ev_fin_dt += timedelta(days=1)
            if ev_ini_dt < fin_vet and ev_fin_dt > inicio_vet:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"Conflicto con Evento B2B {ev.codigo} («{ev.titulo_evento}», "
                        f"{ev.hora_inicio}–{ev.hora_fin}) en {sala.nombre}."
                    ),
                )

    def _resolver_pelicula(
        self,
        *,
        pelicula_id: int | None,
        pelicula_titulo: str,
        vista_film_code: str | None,
        duracion_minutos: int,
        formato: str,
        idioma: str,
    ) -> PeliculaCartelera:
        pel: PeliculaCartelera | None = None
        if pelicula_id is not None:
            pel = self.db.get(PeliculaCartelera, pelicula_id)
            if pel is None:
                raise HTTPException(404, f"Película #{pelicula_id} no encontrada en catálogo.")
            return pel

        code_clean = (vista_film_code or "").strip() or None
        if code_clean:
            pel = self.db.scalar(
                select(PeliculaCartelera).where(PeliculaCartelera.codigo_vista == code_clean)
            )
        if pel is None:
            pel = self.db.scalar(
                select(PeliculaCartelera).where(
                    func.lower(PeliculaCartelera.titulo) == pelicula_titulo.strip().lower()
                )
            )
        if pel is not None:
            return pel

        pel = PeliculaCartelera(
            codigo_vista=code_clean,
            titulo=pelicula_titulo.strip(),
            duracion_minutos=duracion_minutos,
            clasificacion_ve="B",
            formatos_habilitados=[formato],
            idiomas_habilitados=[idioma],
            estado="en_cartelera",
            activa=True,
        )
        self.db.add(pel)
        self.db.flush()
        return pel

    # ------------------------------------------------------------------
    # Rentabilidad por Formato (RevPAS) y Decisiones de Cartelera
    # ------------------------------------------------------------------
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
        tarifas_map = self._ensure_tarifas_base()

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

            h_vet = f.inicio_utc.astimezone(VET_TZ).hour
            franja_nombre, _ = _franja_de_hora(h_vet)
            fr = by_franja[franja_nombre]
            fr["func"] += 1
            fr["bol"] += bol
            fr["cap"] += cap
            fr["usd"] += usd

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
            cfg = tarifas_map.get(fmt)
            meta_revpas = _d2(cfg.meta_revpas_usd) if cfg else None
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
                    tarifa_referencia_usd=_d2(cfg.tarifa_referencia_usd) if cfg else None,
                    meta_revpas_usd=meta_revpas,
                    meta_ocupacion_pct=_d2(cfg.meta_ocupacion_pct) if cfg else None,
                    cumple_meta_revpas=(revpas >= meta_revpas) if meta_revpas is not None else None,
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

    # ------------------------------------------------------------------
    # Parrilla diaria y CRUD de Funciones
    # ------------------------------------------------------------------
    def programacion(
        self,
        *,
        fecha: date,
        cine_id: int | None = None,
        sala_id: int | None = None,
        formato: str | None = None,
        estado: str | None = None,
        pelicula: str | None = None,
        limit: int = 250,
    ) -> ProgramacionCarteleraResponse:
        ini_utc = datetime.combine(fecha, time.min, tzinfo=VET_TZ).astimezone(timezone.utc)
        fin_utc = datetime.combine(fecha + timedelta(days=1), time.min, tzinfo=VET_TZ).astimezone(timezone.utc)

        base_filters = [
            FuncionVista.inicio_utc >= ini_utc,
            FuncionVista.inicio_utc < fin_utc,
        ]
        if cine_id is not None:
            base_filters.append(FuncionVista.cine_id == cine_id)
        if sala_id is not None:
            base_filters.append(FuncionVista.sala_id == sala_id)
        if formato:
            base_filters.append(FuncionVista.formato == formato.strip())
        if estado:
            base_filters.append(FuncionVista.estado == estado.strip())
        if pelicula and pelicula.strip():
            base_filters.append(FuncionVista.pelicula_titulo.ilike(f"%{pelicula.strip()}%"))

        total_real = int(
            self.db.scalar(select(func.count(FuncionVista.id)).where(*base_filters)) or 0
        )
        rows = list(
            self.db.scalars(
                select(FuncionVista)
                .where(*base_filters)
                .order_by(FuncionVista.inicio_utc.asc(), FuncionVista.cine_id.asc(), FuncionVista.id.asc())
                .limit(limit)
            ).all()
        )
        cines_map = {c.id: c.nombre for c in self.db.scalars(select(Cine)).all()}
        salas_map = {s.id: s.nombre for s in self.db.scalars(select(Sala)).all()}

        # Catálogo ordenado combinando peliculas_cartelera + títulos históricos
        titles_set: set[str] = set()
        for t in self.db.scalars(
            select(PeliculaCartelera.titulo).where(PeliculaCartelera.activa.is_(True))
        ).all():
            if t:
                titles_set.add(t)
        for t in self.db.scalars(
            select(FuncionVista.pelicula_titulo)
            .distinct()
            .order_by(FuncionVista.pelicula_titulo.asc())
            .limit(80)
        ).all():
            if t:
                titles_set.add(t)

        items = [self._funcion_to_read(f, cines_map, salas_map) for f in rows]

        return ProgramacionCarteleraResponse(
            fecha=fecha,
            cine_id=cine_id,
            total=total_real,
            peliculas_disponibles=sorted(titles_set),
            items=items,
        )

    def programar_funcion(
        self,
        payload: ProgramarFuncionCreate,
        *,
        creado_por_id: int | None = None,
    ) -> FuncionProgramadaRead:
        cine = self.db.get(Cine, payload.cine_id)
        if cine is None or not cine.activo:
            raise HTTPException(404, f"Sede {payload.cine_id} no encontrada o inactiva.")
        sala = self.db.get(Sala, payload.sala_id)
        if sala is None or sala.cine_id != cine.id:
            raise HTTPException(400, "La sala seleccionada no pertenece a la sede indicada.")
        if not sala.activa:
            raise HTTPException(400, f"La sala «{sala.nombre}» se encuentra inactiva o fuera de servicio.")

        pel = self._resolver_pelicula(
            pelicula_id=payload.pelicula_id,
            pelicula_titulo=payload.pelicula_titulo,
            vista_film_code=payload.vista_film_code,
            duracion_minutos=payload.duracion_minutos,
            formato=payload.formato,
            idioma=payload.idioma,
        )
        duracion = payload.duracion_minutos or pel.duracion_minutos or 130

        hora_ini = _parse_hhmm(payload.hora_inicio_vet)
        inicio_vet = datetime.combine(payload.fecha, hora_ini, tzinfo=VET_TZ)
        fin_vet = inicio_vet + timedelta(minutes=duracion)
        inicio_utc = inicio_vet.astimezone(timezone.utc)
        fin_utc = fin_vet.astimezone(timezone.utc)

        buffer_min = self._buffer_limpieza_min(payload.formato)
        self._validar_disponibilidad_sala(
            sala=sala,
            inicio_utc=inicio_utc,
            fin_utc=fin_utc,
            buffer_min=buffer_min,
        )

        func_row = FuncionVista(
            vista_session_id=f"CU-PROG-{payload.cine_id}-{payload.sala_id}-{uuid4().hex[:10].upper()}",
            cine_id=cine.id,
            sala_id=sala.id,
            pelicula_id=pel.id,
            vista_screen_number=sala.vista_screen_number or str(sala.id),
            vista_film_code=pel.codigo_vista or ((payload.vista_film_code or "").strip() or None),
            pelicula_titulo=pel.titulo,
            formato=payload.formato,
            idioma=payload.idioma,
            inicio_utc=inicio_utc,
            fin_utc=fin_utc,
            capacidad_sala=int(sala.capacidad or 180),
            boletos_vendidos=0,
            recaudacion_usd=Decimal("0.00"),
            recaudacion_bs=Decimal("0.00"),
            estado="programada",
            origen="crm_manual",
            creado_por_id=creado_por_id,
            notas_programacion=(payload.notas_programacion or "").strip() or None,
        )
        self.db.add(func_row)
        self.db.commit()
        self.db.refresh(func_row)

        return self._funcion_to_read(func_row, {cine.id: cine.nombre}, {sala.id: sala.nombre})

    def actualizar_funcion(
        self,
        funcion_id: int,
        payload: FuncionProgramadaUpdate,
    ) -> FuncionProgramadaRead:
        func_row = self.db.get(FuncionVista, funcion_id)
        if func_row is None:
            raise HTTPException(404, f"Función #{funcion_id} no encontrada.")
        if func_row.estado == "finalizada":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="No se puede modificar una función ya finalizada.",
            )

        cine = self.db.get(Cine, func_row.cine_id)
        target_sala_id = payload.sala_id if payload.sala_id is not None else func_row.sala_id
        if target_sala_id is None:
            raise HTTPException(400, "La función no tiene sala asignada; indique sala_id.")
        sala = self.db.get(Sala, target_sala_id)
        if sala is None or sala.cine_id != func_row.cine_id:
            raise HTTPException(400, "La sala indicada no pertenece a la sede de la función.")
        if not sala.activa:
            raise HTTPException(400, f"La sala «{sala.nombre}» se encuentra inactiva.")

        dt_vet_actual = func_row.inicio_utc.astimezone(VET_TZ)
        dur_actual = (
            max(45, int(round((func_row.fin_utc - func_row.inicio_utc).total_seconds() / 60)))
            if func_row.fin_utc
            else 130
        )

        nueva_fecha = payload.fecha or dt_vet_actual.date()
        nueva_hora = _parse_hhmm(payload.hora_inicio_vet) if payload.hora_inicio_vet else dt_vet_actual.time().replace(second=0, microsecond=0)
        nueva_dur = payload.duracion_minutos or dur_actual
        nuevo_formato = payload.formato or func_row.formato or "2D"
        nuevo_idioma = payload.idioma or func_row.idioma or "SUB"

        inicio_vet = datetime.combine(nueva_fecha, nueva_hora, tzinfo=VET_TZ)
        fin_vet = inicio_vet + timedelta(minutes=nueva_dur)
        inicio_utc = inicio_vet.astimezone(timezone.utc)
        fin_utc = fin_vet.astimezone(timezone.utc)

        if func_row.estado != "cancelada":
            buffer_min = self._buffer_limpieza_min(nuevo_formato)
            self._validar_disponibilidad_sala(
                sala=sala,
                inicio_utc=inicio_utc,
                fin_utc=fin_utc,
                buffer_min=buffer_min,
                excluir_funcion_id=func_row.id,
            )

        if payload.pelicula_id is not None or payload.pelicula_titulo is not None:
            pel = self._resolver_pelicula(
                pelicula_id=payload.pelicula_id,
                pelicula_titulo=payload.pelicula_titulo or func_row.pelicula_titulo,
                vista_film_code=payload.vista_film_code or func_row.vista_film_code,
                duracion_minutos=nueva_dur,
                formato=nuevo_formato,
                idioma=nuevo_idioma,
            )
            func_row.pelicula_id = pel.id
            func_row.pelicula_titulo = pel.titulo
            func_row.vista_film_code = pel.codigo_vista or func_row.vista_film_code

        func_row.sala_id = sala.id
        func_row.vista_screen_number = sala.vista_screen_number or str(sala.id)
        func_row.capacidad_sala = int(sala.capacidad or func_row.capacidad_sala or 180)
        func_row.formato = nuevo_formato
        func_row.idioma = nuevo_idioma
        func_row.inicio_utc = inicio_utc
        func_row.fin_utc = fin_utc
        if payload.notas_programacion is not None:
            func_row.notas_programacion = payload.notas_programacion.strip() or None

        self.db.add(func_row)
        self.db.commit()
        self.db.refresh(func_row)

        return self._funcion_to_read(
            func_row,
            {func_row.cine_id: cine.nombre if cine else f"Sede #{func_row.cine_id}"},
            {sala.id: sala.nombre},
        )

    def actualizar_estado_funcion(
        self, funcion_id: int, payload: FuncionEstadoUpdate
    ) -> FuncionProgramadaRead:
        func_row = self.db.get(FuncionVista, funcion_id)
        if func_row is None:
            raise HTTPException(404, f"Función #{funcion_id} no encontrada.")

        if func_row.estado == "finalizada":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="No se puede cambiar el estado de una función ya finalizada.",
            )

        # Si se reactiva una función cancelada, volver a validar choques contra funciones y eventos B2B
        if payload.estado == "programada" and func_row.estado == "cancelada" and func_row.sala_id:
            sala = self.db.get(Sala, func_row.sala_id)
            if sala is not None:
                if not sala.activa:
                    raise HTTPException(400, f"La sala «{sala.nombre}» está inactiva; no se puede reactivar.")
                fin_utc = func_row.fin_utc or (func_row.inicio_utc + timedelta(minutes=135))
                buffer_min = self._buffer_limpieza_min(func_row.formato)
                self._validar_disponibilidad_sala(
                    sala=sala,
                    inicio_utc=func_row.inicio_utc,
                    fin_utc=fin_utc,
                    buffer_min=buffer_min,
                    excluir_funcion_id=func_row.id,
                )

        func_row.estado = payload.estado
        self.db.add(func_row)
        self.db.commit()
        self.db.refresh(func_row)

        cine = self.db.get(Cine, func_row.cine_id)
        sala = self.db.get(Sala, func_row.sala_id) if func_row.sala_id else None
        return self._funcion_to_read(
            func_row,
            {func_row.cine_id: cine.nombre if cine else f"Sede #{func_row.cine_id}"},
            {sala.id: sala.nombre} if sala else {},
        )

    def eliminar_funcion(self, funcion_id: int) -> None:
        func_row = self.db.get(FuncionVista, funcion_id)
        if func_row is None:
            raise HTTPException(404, f"Función #{funcion_id} no encontrada.")
        if func_row.origen != "crm_manual":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Las funciones sincronizadas desde VISTA POS no pueden eliminarse; solo cancelarse.",
            )
        if int(func_row.boletos_vendidos or 0) > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="No se puede eliminar una función que ya tiene boletos vendidos.",
            )
        self.db.delete(func_row)
        self.db.commit()

    # ------------------------------------------------------------------
    # Catálogo Maestro de Películas (peliculas_cartelera)
    # ------------------------------------------------------------------
    def listar_peliculas(
        self,
        *,
        estado: str | None = None,
        q: str | None = None,
        solo_activas: bool = True,
    ) -> list[PeliculaCarteleraRead]:
        stmt = select(PeliculaCartelera)
        if solo_activas:
            stmt = stmt.where(PeliculaCartelera.activa.is_(True))
        if estado:
            stmt = stmt.where(PeliculaCartelera.estado == estado.strip())
        if q and q.strip():
            stmt = stmt.where(PeliculaCartelera.titulo.ilike(f"%{q.strip()}%"))
        stmt = stmt.order_by(
            PeliculaCartelera.estado.asc(),
            PeliculaCartelera.fecha_estreno.desc().nullslast(),
            PeliculaCartelera.titulo.asc(),
        )
        rows = list(self.db.scalars(stmt).all())

        # Conteo de funciones vinculadas
        counts_map = {
            pid: int(cnt)
            for pid, cnt in self.db.execute(
                select(FuncionVista.pelicula_id, func.count(FuncionVista.id))
                .where(FuncionVista.pelicula_id.is_not(None))
                .group_by(FuncionVista.pelicula_id)
            ).all()
        }

        return [
            PeliculaCarteleraRead(
                id=p.id,
                codigo_vista=p.codigo_vista,
                titulo=p.titulo,
                duracion_minutos=p.duracion_minutos,
                clasificacion_ve=p.clasificacion_ve,
                distribuidora=p.distribuidora,
                genero=p.genero,
                formatos_habilitados=list(p.formatos_habilitados or []),
                idiomas_habilitados=list(p.idiomas_habilitados or []),
                fecha_estreno=p.fecha_estreno,
                estado=p.estado,
                sinopsis_corta=p.sinopsis_corta,
                activa=p.activa,
                funciones_totales=counts_map.get(p.id, 0),
            )
            for p in rows
        ]

    def crear_pelicula(self, payload: PeliculaCarteleraCreate) -> PeliculaCarteleraRead:
        code_clean = (payload.codigo_vista or "").strip().upper() or None
        if code_clean:
            dup = self.db.scalar(
                select(PeliculaCartelera).where(PeliculaCartelera.codigo_vista == code_clean)
            )
            if dup is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Ya existe una película con el código VISTA «{code_clean}».",
                )

        dup_title = self.db.scalar(
            select(PeliculaCartelera).where(
                func.lower(PeliculaCartelera.titulo) == payload.titulo.strip().lower()
            )
        )
        if dup_title is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"La película «{payload.titulo.strip()}» ya existe en el catálogo.",
            )

        pel = PeliculaCartelera(
            codigo_vista=code_clean,
            titulo=payload.titulo.strip(),
            duracion_minutos=payload.duracion_minutos,
            clasificacion_ve=payload.clasificacion_ve,
            distribuidora=(payload.distribuidora or "").strip() or None,
            genero=(payload.genero or "").strip() or None,
            formatos_habilitados=list(dict.fromkeys(payload.formatos_habilitados or ["2D"])),
            idiomas_habilitados=list(dict.fromkeys(payload.idiomas_habilitados or ["SUB"])),
            fecha_estreno=payload.fecha_estreno,
            estado=payload.estado,
            sinopsis_corta=(payload.sinopsis_corta or "").strip() or None,
            activa=True,
        )
        self.db.add(pel)
        self.db.commit()
        self.db.refresh(pel)

        return PeliculaCarteleraRead(
            id=pel.id,
            codigo_vista=pel.codigo_vista,
            titulo=pel.titulo,
            duracion_minutos=pel.duracion_minutos,
            clasificacion_ve=pel.clasificacion_ve,
            distribuidora=pel.distribuidora,
            genero=pel.genero,
            formatos_habilitados=list(pel.formatos_habilitados or []),
            idiomas_habilitados=list(pel.idiomas_habilitados or []),
            fecha_estreno=pel.fecha_estreno,
            estado=pel.estado,
            sinopsis_corta=pel.sinopsis_corta,
            activa=pel.activa,
            funciones_totales=0,
        )

    def actualizar_pelicula(
        self, pelicula_id: int, payload: PeliculaCarteleraUpdate
    ) -> PeliculaCarteleraRead:
        pel = self.db.get(PeliculaCartelera, pelicula_id)
        if pel is None:
            raise HTTPException(404, f"Película #{pelicula_id} no encontrada.")

        if payload.codigo_vista is not None:
            code_clean = payload.codigo_vista.strip().upper() or None
            if code_clean and code_clean != pel.codigo_vista:
                dup = self.db.scalar(
                    select(PeliculaCartelera).where(
                        PeliculaCartelera.codigo_vista == code_clean,
                        PeliculaCartelera.id != pel.id,
                    )
                )
                if dup is not None:
                    raise HTTPException(409, f"El código VISTA «{code_clean}» ya está asignado.")
            pel.codigo_vista = code_clean

        if payload.titulo is not None:
            pel.titulo = payload.titulo.strip()
        if payload.duracion_minutos is not None:
            pel.duracion_minutos = payload.duracion_minutos
        if payload.clasificacion_ve is not None:
            pel.clasificacion_ve = payload.clasificacion_ve
        if payload.distribuidora is not None:
            pel.distribuidora = payload.distribuidora.strip() or None
        if payload.genero is not None:
            pel.genero = payload.genero.strip() or None
        if payload.formatos_habilitados is not None:
            pel.formatos_habilitados = list(dict.fromkeys(payload.formatos_habilitados))
        if payload.idiomas_habilitados is not None:
            pel.idiomas_habilitados = list(dict.fromkeys(payload.idiomas_habilitados))
        if payload.fecha_estreno is not None:
            pel.fecha_estreno = payload.fecha_estreno
        if payload.estado is not None:
            pel.estado = payload.estado
        if payload.sinopsis_corta is not None:
            pel.sinopsis_corta = payload.sinopsis_corta.strip() or None
        if payload.activa is not None:
            pel.activa = payload.activa

        self.db.add(pel)
        self.db.commit()
        self.db.refresh(pel)

        cnt = int(
            self.db.scalar(
                select(func.count(FuncionVista.id)).where(FuncionVista.pelicula_id == pel.id)
            )
            or 0
        )
        return PeliculaCarteleraRead(
            id=pel.id,
            codigo_vista=pel.codigo_vista,
            titulo=pel.titulo,
            duracion_minutos=pel.duracion_minutos,
            clasificacion_ve=pel.clasificacion_ve,
            distribuidora=pel.distribuidora,
            genero=pel.genero,
            formatos_habilitados=list(pel.formatos_habilitados or []),
            idiomas_habilitados=list(pel.idiomas_habilitados or []),
            fecha_estreno=pel.fecha_estreno,
            estado=pel.estado,
            sinopsis_corta=pel.sinopsis_corta,
            activa=pel.activa,
            funciones_totales=cnt,
        )

    # ------------------------------------------------------------------
    # Configuración de Tarifas y Metas por Formato Oficial VE
    # ------------------------------------------------------------------
    def listar_tarifas_formatos(self) -> list[TarifaFormatoVERead]:
        tarifas = self._ensure_tarifas_base()
        return [
            TarifaFormatoVERead.model_validate(r)
            for r in sorted(tarifas.values(), key=lambda x: (x.orden, x.formato))
        ]

    def actualizar_tarifa_formato(
        self, formato: str, payload: TarifaFormatoVEUpdate
    ) -> TarifaFormatoVERead:
        self._ensure_tarifas_base()
        row = self.db.scalar(
            select(TarifaFormatoVE).where(TarifaFormatoVE.formato == formato.strip())
        )
        if row is None:
            raise HTTPException(404, f"Formato oficial «{formato}» no encontrado.")

        if payload.tarifa_referencia_usd is not None:
            row.tarifa_referencia_usd = _d2(payload.tarifa_referencia_usd)
        if payload.meta_revpas_usd is not None:
            row.meta_revpas_usd = _d2(payload.meta_revpas_usd)
        if payload.meta_ocupacion_pct is not None:
            row.meta_ocupacion_pct = _d2(payload.meta_ocupacion_pct)
        if payload.umbral_baja_ocupacion_pct is not None:
            row.umbral_baja_ocupacion_pct = _d2(payload.umbral_baja_ocupacion_pct)
        if payload.buffer_limpieza_min is not None:
            row.buffer_limpieza_min = payload.buffer_limpieza_min
        if payload.activo is not None:
            row.activo = payload.activo

        self.db.add(row)
        self.db.commit()
        self.db.refresh(row)
        return TarifaFormatoVERead.model_validate(row)

    # ------------------------------------------------------------------
    # Exportación Excel (.xlsx)
    # ------------------------------------------------------------------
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
            "Meta RevPAS ($)",
            "Cumple Meta",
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
                    float(item.meta_revpas_usd) if item.meta_revpas_usd is not None else None,
                    "Sí" if item.cumple_meta_revpas else ("No" if item.cumple_meta_revpas is False else "—"),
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
