from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib import colors
from reportlab.platypus import Paragraph, Spacer, Table, TableStyle
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.eventos import (
    EventoB2B,
    EventoB2BItem,
    EventoB2BPago,
    EventoB2BSeguimiento,
)
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado
from app.schemas.eventos import (
    DisponibilidadSalasOut,
    EstadoEventoB2B,
    EventoB2BCreate,
    EventoB2BDetalleOut,
    EventoB2BResumenOut,
    EventoB2BUpdate,
    EventoItemOut,
    EventoPagoCreate,
    EventoPagoOut,
    EventoSeguimientoCreate,
    EventoSeguimientoOut,
    EventosPipelineResumenOut,
    SalaDisponibilidadItem,
    TipoEventoB2B,
)
from app.services.bcv_service import get_tasa_bcv_from_db
from app.services.reportes.pdf_builder import C_BORDER, C_HEADING, C_MUTED, C_PAGE, C_PRIMARY, C_SECONDARY, CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))
IVA_RATE = Decimal("0.16")

TIPO_EVENTO_LABELS: dict[str, str] = {
    "cumpleanos": "Cumpleaños",
    "colegio": "Colegio / Escolar",
    "premiere": "Premiere / Prensa",
    "corporativo": "Evento Corporativo",
    "privado": "Función Privada",
}

ESTADO_EVENTO_LABELS: dict[str, str] = {
    "prospecto": "Prospecto",
    "cotizado": "Cotizado",
    "anticipo_recibido": "Anticipo Recibido",
    "confirmado": "Confirmado",
    "ejecutado": "Ejecutado",
    "cancelado": "Cancelado",
}

METODO_PAGO_LABELS: dict[str, str] = {
    "zelle": "Zelle (USD)",
    "transferencia_usd": "Transferencia USD",
    "pago_movil": "Pago Móvil (Bs.)",
    "punto_venta": "Punto de Venta",
    "efectivo_usd": "Efectivo USD",
    "transferencia_bs": "Transferencia Bs.",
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


def _horarios_solapan(ini_a: str, fin_a: str, ini_b: str, fin_b: str) -> bool:
    return ini_a < fin_b and ini_b < fin_a


def _tarifa_sugerida_sala(capacidad: int) -> Decimal:
    if capacidad >= 220:
        return Decimal("750.00")
    if capacidad >= 150:
        return Decimal("580.00")
    if capacidad >= 90:
        return Decimal("450.00")
    return Decimal("340.00")


class EventosService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> EventosService:
        return cls(db)

    def _get_tasa_bcv(self) -> Decimal:
        snap = get_tasa_bcv_from_db(self.db, force_refresh=False)
        tasa = Decimal(str(snap.tasa_usd))
        return _d4(tasa if tasa > 0 else Decimal("1.0000"))

    def _generar_codigo(self) -> str:
        year = _hoy_ve().year
        prefix = f"EVT-{year}-"
        count = self.db.execute(
            select(func.count(EventoB2B.id)).where(EventoB2B.codigo.like(f"{prefix}%"))
        ).scalar_one()
        seq = int(count) + 1
        while True:
            cand = f"{prefix}{seq:04d}"
            exists = self.db.execute(select(EventoB2B.id).where(EventoB2B.codigo == cand)).first()
            if not exists:
                return cand
            seq += 1

    def _recalcular_totales(self, ev: EventoB2B, *, tasa_bcv: Decimal | None = None) -> None:
        combos = sum(
            (Decimal(it.subtotal_sin_iva_usd) for it in ev.items if it.categoria == "carameleria"),
            Decimal("0.00"),
        )
        servicios = sum(
            (Decimal(it.subtotal_sin_iva_usd) for it in ev.items if it.categoria != "carameleria"),
            Decimal("0.00"),
        )
        tarifa_sala = _d2(ev.tarifa_sala_sin_iva_usd)
        base_usd = _d2(tarifa_sala + combos + servicios)
        iva_usd = _d2(base_usd * IVA_RATE)
        total_usd = _d2(base_usd + iva_usd)

        tasa = _d4(tasa_bcv if tasa_bcv is not None else (ev.tasa_bcv or self._get_tasa_bcv()))
        base_bs = _d2(base_usd * tasa)
        iva_bs = _d2(iva_usd * tasa)
        total_bs = _d2(total_usd * tasa)

        pagado = _d2(sum((Decimal(p.monto_usd) for p in ev.pagos), Decimal("0.00")))
        saldo = _d2(max(Decimal("0.00"), total_usd - pagado))

        ev.subtotal_combos_sin_iva_usd = _d2(combos)
        ev.subtotal_servicios_sin_iva_usd = _d2(servicios)
        ev.base_sin_iva_usd = base_usd
        ev.iva_usd = iva_usd
        ev.total_con_iva_usd = total_usd
        ev.tasa_bcv = tasa
        ev.base_sin_iva_bs = base_bs
        ev.iva_bs = iva_bs
        ev.total_con_iva_bs = total_bs
        ev.anticipo_pagado_usd = pagado
        ev.saldo_pendiente_usd = saldo

    def _validar_disponibilidad_sala(
        self,
        *,
        sala_id: int | None,
        fecha_evento: date,
        hora_inicio: str,
        hora_fin: str,
        exclude_evento_id: int | None = None,
    ) -> EventoB2B | None:
        if sala_id is None:
            return None
        stmt = select(EventoB2B).where(
            EventoB2B.sala_id == sala_id,
            EventoB2B.fecha_evento == fecha_evento,
            EventoB2B.estado != "cancelado",
        )
        if exclude_evento_id is not None:
            stmt = stmt.where(EventoB2B.id != exclude_evento_id)
        existentes = list(self.db.execute(stmt).scalars().all())
        for other in existentes:
            if _horarios_solapan(hora_inicio, hora_fin, other.hora_inicio, other.hora_fin):
                return other
        return None

    def _to_resumen_out(self, ev: EventoB2B) -> EventoB2BResumenOut:
        tot = _d2(ev.total_con_iva_usd)
        req_pct = _d2(ev.anticipo_requerido_pct)
        req_usd = _d2(tot * (req_pct / Decimal("100")))
        pagado = _d2(ev.anticipo_pagado_usd)
        pct_pagado = _d2(min(Decimal("100.00"), (pagado / tot) * Decimal("100"))) if tot > 0 else Decimal("0.00")

        return EventoB2BResumenOut(
            id=ev.id,
            codigo=ev.codigo,
            cine_id=ev.cine_id,
            sede_nombre=ev.cine.nombre if ev.cine else f"Sede #{ev.cine_id}",
            ciudad=ev.cine.ciudad if ev.cine else "",
            sala_id=ev.sala_id,
            sala_nombre=ev.sala.nombre if ev.sala else None,
            sala_capacidad=ev.sala.capacidad if ev.sala else None,
            tipo_evento=ev.tipo_evento,  # type: ignore[arg-type]
            estado=ev.estado,  # type: ignore[arg-type]
            titulo_evento=ev.titulo_evento,
            cliente_nombre=ev.cliente_nombre,
            cliente_empresa=ev.cliente_empresa,
            cliente_rif=ev.cliente_rif,
            cliente_telefono=ev.cliente_telefono,
            cliente_email=ev.cliente_email,
            fecha_evento=ev.fecha_evento,
            hora_inicio=ev.hora_inicio,
            hora_fin=ev.hora_fin,
            asistentes_estimados=ev.asistentes_estimados,
            pelicula_o_contenido=ev.pelicula_o_contenido,
            formato_proyeccion=ev.formato_proyeccion,
            hora_prueba_tecnica=ev.hora_prueba_tecnica,
            notas_operativas=ev.notas_operativas,
            tarifa_sala_sin_iva_usd=_d2(ev.tarifa_sala_sin_iva_usd),
            subtotal_combos_sin_iva_usd=_d2(ev.subtotal_combos_sin_iva_usd),
            subtotal_servicios_sin_iva_usd=_d2(ev.subtotal_servicios_sin_iva_usd),
            base_sin_iva_usd=_d2(ev.base_sin_iva_usd),
            iva_usd=_d2(ev.iva_usd),
            total_con_iva_usd=tot,
            tasa_bcv=_d4(ev.tasa_bcv),
            base_sin_iva_bs=_d2(ev.base_sin_iva_bs),
            iva_bs=_d2(ev.iva_bs),
            total_con_iva_bs=_d2(ev.total_con_iva_bs),
            anticipo_requerido_pct=req_pct,
            anticipo_requerido_usd=req_usd,
            anticipo_pagado_usd=pagado,
            saldo_pendiente_usd=_d2(ev.saldo_pendiente_usd),
            porcentaje_pagado=pct_pagado,
            validez_dias=ev.validez_dias,
            responsable_nombre=ev.responsable_nombre,
            created_at=ev.created_at,
            updated_at=ev.updated_at,
        )

    def _to_detalle_out(self, ev: EventoB2B) -> EventoB2BDetalleOut:
        resumen = self._to_resumen_out(ev)
        return EventoB2BDetalleOut(
            **resumen.model_dump(),
            items=[EventoItemOut.model_validate(i) for i in ev.items],
            pagos=[EventoPagoOut.model_validate(p) for p in ev.pagos],
            seguimientos=[EventoSeguimientoOut.model_validate(s) for s in ev.seguimientos],
        )

    def _load_evento(self, evento_id: int) -> EventoB2B | None:
        return (
            self.db.execute(
                select(EventoB2B)
                .options(
                    joinedload(EventoB2B.cine),
                    joinedload(EventoB2B.sala),
                    joinedload(EventoB2B.items),
                    joinedload(EventoB2B.pagos),
                    joinedload(EventoB2B.seguimientos),
                )
                .where(EventoB2B.id == evento_id)
            )
            .unique()
            .scalars()
            .first()
        )

    def consultar_disponibilidad(
        self,
        *,
        cine_id: int,
        fecha_evento: date,
        hora_inicio: str = "10:00",
        hora_fin: str = "13:00",
        exclude_evento_id: int | None = None,
    ) -> DisponibilidadSalasOut:
        cine = self.db.get(Cine, cine_id)
        if cine is None:
            raise ValueError(f"Sede #{cine_id} no encontrada.")

        salas = list(
            self.db.execute(
                select(Sala)
                .where(Sala.cine_id == cine_id, Sala.activa.is_(True))
                .order_by(Sala.nombre.asc())
            )
            .scalars()
            .all()
        )
        stmt = select(EventoB2B).where(
            EventoB2B.cine_id == cine_id,
            EventoB2B.fecha_evento == fecha_evento,
            EventoB2B.estado != "cancelado",
            EventoB2B.sala_id.is_not(None),
        )
        if exclude_evento_id is not None:
            stmt = stmt.where(EventoB2B.id != exclude_evento_id)
        reservas = list(self.db.execute(stmt).scalars().all())

        out_salas: list[SalaDisponibilidadItem] = []
        for s in salas:
            conflicto = next(
                (r for r in reservas if r.sala_id == s.id and _horarios_solapan(hora_inicio, hora_fin, r.hora_inicio, r.hora_fin)),
                None,
            )
            out_salas.append(
                SalaDisponibilidadItem(
                    sala_id=s.id,
                    sala_nombre=s.nombre,
                    capacidad=s.capacidad,
                    disponible=conflicto is None,
                    tarifa_sugerida_sin_iva_usd=_tarifa_sugerida_sala(s.capacidad),
                    conflicto_codigo=conflicto.codigo if conflicto else None,
                    conflicto_titulo=conflicto.titulo_evento if conflicto else None,
                    conflicto_horario=f"{conflicto.hora_inicio}–{conflicto.hora_fin}" if conflicto else None,
                )
            )

        return DisponibilidadSalasOut(
            cine_id=cine.id,
            sede_nombre=cine.nombre,
            ciudad=cine.ciudad,
            fecha_evento=fecha_evento,
            hora_inicio=hora_inicio,
            hora_fin=hora_fin,
            salas_disponibles=sum(1 for x in out_salas if x.disponible),
            salas_totales=len(out_salas),
            salas=out_salas,
        )

    def crear_evento(self, payload: EventoB2BCreate, *, actor: Empleado) -> EventoB2BDetalleOut:
        cine = self.db.get(Cine, payload.cine_id)
        if cine is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")
        if payload.hora_fin <= payload.hora_inicio:
            raise ValueError("La hora de fin debe ser posterior a la hora de inicio.")

        if payload.sala_id is not None:
            sala = self.db.get(Sala, payload.sala_id)
            if sala is None or sala.cine_id != payload.cine_id:
                raise ValueError("La sala seleccionada no pertenece a la sede indicada.")
            conflicto = self._validar_disponibilidad_sala(
                sala_id=payload.sala_id,
                fecha_evento=payload.fecha_evento,
                hora_inicio=payload.hora_inicio,
                hora_fin=payload.hora_fin,
            )
            if conflicto is not None:
                raise ValueError(
                    f"La sala ya está reservada por {conflicto.codigo} ({conflicto.titulo_evento}) "
                    f"en horario {conflicto.hora_inicio}–{conflicto.hora_fin}."
                )

        tasa = self._get_tasa_bcv()
        codigo = self._generar_codigo()
        ev = EventoB2B(
            codigo=codigo,
            cine_id=payload.cine_id,
            sala_id=payload.sala_id,
            tipo_evento=payload.tipo_evento,
            estado=payload.estado,
            titulo_evento=payload.titulo_evento.strip(),
            cliente_nombre=payload.cliente_nombre.strip(),
            cliente_empresa=payload.cliente_empresa.strip() if payload.cliente_empresa else None,
            cliente_rif=payload.cliente_rif.strip() if payload.cliente_rif else None,
            cliente_telefono=payload.cliente_telefono.strip() if payload.cliente_telefono else None,
            cliente_email=payload.cliente_email.strip() if payload.cliente_email else None,
            fecha_evento=payload.fecha_evento,
            hora_inicio=payload.hora_inicio,
            hora_fin=payload.hora_fin,
            asistentes_estimados=payload.asistentes_estimados,
            pelicula_o_contenido=payload.pelicula_o_contenido.strip() if payload.pelicula_o_contenido else None,
            formato_proyeccion=payload.formato_proyeccion.strip(),
            hora_prueba_tecnica=payload.hora_prueba_tecnica.strip() if payload.hora_prueba_tecnica else None,
            notas_operativas=payload.notas_operativas.strip() if payload.notas_operativas else None,
            tarifa_sala_sin_iva_usd=_d2(payload.tarifa_sala_sin_iva_usd),
            anticipo_requerido_pct=_d2(payload.anticipo_requerido_pct),
            validez_dias=payload.validez_dias,
            tasa_bcv=tasa,
            responsable_id=actor.id,
            responsable_nombre=actor.nombre,
        )

        for it in payload.items:
            sub = _d2(Decimal(it.cantidad) * _d2(it.precio_unitario_sin_iva_usd))
            ev.items.append(
                EventoB2BItem(
                    producto_id=it.producto_id,
                    categoria=it.categoria,
                    descripcion=it.descripcion.strip(),
                    cantidad=it.cantidad,
                    precio_unitario_sin_iva_usd=_d2(it.precio_unitario_sin_iva_usd),
                    subtotal_sin_iva_usd=sub,
                )
            )

        self._recalcular_totales(ev, tasa_bcv=tasa)
        ev.seguimientos.append(
            EventoB2BSeguimiento(
                tipo="creacion",
                comentario=(
                    f"Presupuesto {codigo} emitido para {ev.cliente_empresa or ev.cliente_nombre} "
                    f"por {_fmt_usd(ev.total_con_iva_usd)} Con IVA 16% ({_fmt_bs(ev.total_con_iva_bs)} · BCV {float(tasa):,.2f}) "
                    f"con {len(ev.items)} ítem(s) de caramelería/servicios."
                ),
                estado_nuevo=ev.estado,
                autor_nombre=actor.nombre,
            )
        )

        self.db.add(ev)
        self.db.commit()
        loaded = self._load_evento(ev.id)
        assert loaded is not None
        return self._to_detalle_out(loaded)

    def obtener_evento(self, evento_id: int) -> EventoB2BDetalleOut:
        ev = self._load_evento(evento_id)
        if ev is None:
            raise ValueError(f"Evento #{evento_id} no encontrado.")
        return self._to_detalle_out(ev)

    def actualizar_evento(self, evento_id: int, payload: EventoB2BUpdate, *, actor: Empleado) -> EventoB2BDetalleOut:
        ev = self._load_evento(evento_id)
        if ev is None:
            raise ValueError(f"Evento #{evento_id} no encontrado.")

        new_sala = payload.sala_id if payload.sala_id is not None else ev.sala_id
        new_fecha = payload.fecha_evento or ev.fecha_evento
        new_ini = payload.hora_inicio or ev.hora_inicio
        new_fin = payload.hora_fin or ev.hora_fin
        if new_fin <= new_ini:
            raise ValueError("La hora de fin debe ser posterior a la hora de inicio.")

        new_estado = payload.estado or ev.estado
        if new_estado != "cancelado" and new_sala is not None:
            conflicto = self._validar_disponibilidad_sala(
                sala_id=new_sala,
                fecha_evento=new_fecha,
                hora_inicio=new_ini,
                hora_fin=new_fin,
                exclude_evento_id=ev.id,
            )
            if conflicto is not None:
                raise ValueError(
                    f"Conflicto de sala con {conflicto.codigo} ({conflicto.titulo_evento} · {conflicto.hora_inicio}–{conflicto.hora_fin})."
                )

        estado_prev = ev.estado
        for field_name in (
            "sala_id",
            "tipo_evento",
            "estado",
            "titulo_evento",
            "cliente_nombre",
            "cliente_empresa",
            "cliente_rif",
            "cliente_telefono",
            "cliente_email",
            "fecha_evento",
            "hora_inicio",
            "hora_fin",
            "asistentes_estimados",
            "pelicula_o_contenido",
            "formato_proyeccion",
            "hora_prueba_tecnica",
            "notas_operativas",
            "tarifa_sala_sin_iva_usd",
            "anticipo_requerido_pct",
            "validez_dias",
        ):
            val = getattr(payload, field_name)
            if val is not None:
                setattr(ev, field_name, val.strip() if isinstance(val, str) else val)

        if payload.items is not None:
            ev.items.clear()
            for it in payload.items:
                sub = _d2(Decimal(it.cantidad) * _d2(it.precio_unitario_sin_iva_usd))
                ev.items.append(
                    EventoB2BItem(
                        producto_id=it.producto_id,
                        categoria=it.categoria,
                        descripcion=it.descripcion.strip(),
                        cantidad=it.cantidad,
                        precio_unitario_sin_iva_usd=_d2(it.precio_unitario_sin_iva_usd),
                        subtotal_sin_iva_usd=sub,
                    )
                )

        self._recalcular_totales(ev)

        if ev.estado != estado_prev:
            motivo = f" Motivo: {payload.motivo_cambio.strip()}" if payload.motivo_cambio else ""
            ev.seguimientos.append(
                EventoB2BSeguimiento(
                    tipo="cambio_estado",
                    comentario=(
                        f"Estado comercial actualizado de {ESTADO_EVENTO_LABELS.get(estado_prev, estado_prev).upper()} "
                        f"a {ESTADO_EVENTO_LABELS.get(ev.estado, ev.estado).upper()}.{motivo}"
                    ),
                    estado_anterior=estado_prev,
                    estado_nuevo=ev.estado,
                    autor_nombre=actor.nombre,
                )
            )

        self.db.commit()
        refreshed = self._load_evento(ev.id)
        assert refreshed is not None
        return self._to_detalle_out(refreshed)

    def registrar_pago(self, evento_id: int, payload: EventoPagoCreate, *, actor: Empleado) -> EventoB2BDetalleOut:
        ev = self._load_evento(evento_id)
        if ev is None:
            raise ValueError(f"Evento #{evento_id} no encontrado.")
        if ev.estado == "cancelado":
            raise ValueError("No se pueden registrar pagos sobre un evento cancelado.")

        tasa = self._get_tasa_bcv()
        monto_usd = _d2(payload.monto_usd)
        monto_bs = _d2(monto_usd * tasa)
        fecha_p = payload.fecha_pago or _hoy_ve()

        pago = EventoB2BPago(
            evento_id=ev.id,
            fecha_pago=fecha_p,
            monto_usd=monto_usd,
            tasa_bcv=tasa,
            monto_bs=monto_bs,
            metodo_pago=payload.metodo_pago,
            referencia=payload.referencia.strip() if payload.referencia else None,
            observacion=payload.observacion.strip() if payload.observacion else None,
            registrado_por=actor.nombre,
        )
        ev.pagos.append(pago)
        self._recalcular_totales(ev)

        estado_prev = ev.estado
        if ev.saldo_pendiente_usd == Decimal("0.00") and ev.estado in ("prospecto", "cotizado", "anticipo_recibido"):
            ev.estado = "confirmado"
        elif ev.anticipo_pagado_usd > Decimal("0.00") and ev.estado in ("prospecto", "cotizado"):
            ev.estado = "anticipo_recibido"

        metodo_lbl = METODO_PAGO_LABELS.get(payload.metodo_pago, payload.metodo_pago)
        ref_txt = f" · Ref. {pago.referencia}" if pago.referencia else ""
        ev.seguimientos.append(
            EventoB2BSeguimiento(
                tipo="anticipo",
                comentario=(
                    f"Anticipo/abono registrado por {_fmt_usd(monto_usd)} ({_fmt_bs(monto_bs)}) vía {metodo_lbl}{ref_txt}. "
                    f"Saldo pendiente: {_fmt_usd(ev.saldo_pendiente_usd)}."
                ),
                estado_anterior=estado_prev if ev.estado != estado_prev else None,
                estado_nuevo=ev.estado if ev.estado != estado_prev else None,
                autor_nombre=actor.nombre,
            )
        )

        self.db.commit()
        refreshed = self._load_evento(ev.id)
        assert refreshed is not None
        return self._to_detalle_out(refreshed)

    def agregar_seguimiento(
        self,
        evento_id: int,
        payload: EventoSeguimientoCreate,
        *,
        actor: Empleado,
    ) -> EventoB2BDetalleOut:
        ev = self._load_evento(evento_id)
        if ev is None:
            raise ValueError(f"Evento #{evento_id} no encontrado.")
        ev.seguimientos.append(
            EventoB2BSeguimiento(
                tipo=payload.tipo,
                comentario=payload.comentario.strip(),
                autor_nombre=actor.nombre,
            )
        )
        self.db.commit()
        refreshed = self._load_evento(ev.id)
        assert refreshed is not None
        return self._to_detalle_out(refreshed)

    def _default_dates(self, fecha_desde: date | None, fecha_hasta: date | None) -> tuple[date, date]:
        hoy = _hoy_ve()
        f_desde = fecha_desde or date(hoy.year, hoy.month, 1)
        f_hasta = fecha_hasta or (hoy + timedelta(days=45))
        if f_desde > f_hasta:
            f_desde, f_hasta = f_hasta, f_desde
        return f_desde, f_hasta

    def listar_eventos(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        estado: EstadoEventoB2B | None = None,
        tipo_evento: TipoEventoB2B | None = None,
        q: str | None = None,
        limit: int = 200,
    ) -> list[EventoB2BResumenOut]:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        stmt = (
            select(EventoB2B)
            .options(joinedload(EventoB2B.cine), joinedload(EventoB2B.sala))
            .where(
                and_(
                    EventoB2B.fecha_evento >= f_desde,
                    EventoB2B.fecha_evento <= f_hasta,
                )
            )
        )
        if cine_id is not None:
            stmt = stmt.where(EventoB2B.cine_id == cine_id)
        if estado:
            stmt = stmt.where(EventoB2B.estado == estado)
        if tipo_evento:
            stmt = stmt.where(EventoB2B.tipo_evento == tipo_evento)
        if q and q.strip():
            like = f"%{q.strip()}%"
            stmt = stmt.where(
                or_(
                    EventoB2B.codigo.ilike(like),
                    EventoB2B.titulo_evento.ilike(like),
                    EventoB2B.cliente_nombre.ilike(like),
                    EventoB2B.cliente_empresa.ilike(like),
                )
            )

        stmt = stmt.order_by(EventoB2B.fecha_evento.asc(), EventoB2B.hora_inicio.asc()).limit(limit)
        rows = list(self.db.execute(stmt).scalars().all())
        return [self._to_resumen_out(r) for r in rows]

    def obtener_resumen(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_evento: TipoEventoB2B | None = None,
    ) -> EventosPipelineResumenOut:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        eventos = self.listar_eventos(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            cine_id=cine_id,
            tipo_evento=tipo_evento,
            limit=500,
        )
        tasa = self._get_tasa_bcv()
        activos = [e for e in eventos if e.estado != "cancelado"]
        confirmados = [e for e in activos if e.estado in ("anticipo_recibido", "confirmado", "ejecutado")]

        pipe_usd = _d2(sum((e.total_con_iva_usd for e in activos), Decimal("0.00")))
        pipe_bs = _d2(sum((e.total_con_iva_bs for e in activos), Decimal("0.00")))
        conf_usd = _d2(sum((e.total_con_iva_usd for e in confirmados), Decimal("0.00")))
        conf_bs = _d2(sum((e.total_con_iva_bs for e in confirmados), Decimal("0.00")))
        cobrados = _d2(sum((e.anticipo_pagado_usd for e in activos), Decimal("0.00")))
        saldos = _d2(sum((e.saldo_pendiente_usd for e in confirmados), Decimal("0.00")))
        cierre_pct = _d2((Decimal(len(confirmados)) / Decimal(len(activos))) * Decimal("100")) if activos else Decimal("0.00")

        por_estado: dict[str, int] = {k: 0 for k in ESTADO_EVENTO_LABELS}
        por_tipo: dict[str, int] = {k: 0 for k in TIPO_EVENTO_LABELS}
        for e in eventos:
            por_estado[e.estado] = por_estado.get(e.estado, 0) + 1
            por_tipo[e.tipo_evento] = por_tipo.get(e.tipo_evento, 0) + 1

        return EventosPipelineResumenOut(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            tasa_bcv_vigente=tasa,
            total_eventos=len(activos),
            eventos_confirmados=len(confirmados),
            pipeline_total_con_iva_usd=pipe_usd,
            pipeline_total_con_iva_bs=pipe_bs,
            ingresos_confirmados_usd=conf_usd,
            ingresos_confirmados_bs=conf_bs,
            anticipos_cobrados_usd=cobrados,
            saldo_por_cobrar_usd=saldos,
            tasa_cierre_pct=cierre_pct,
            asistentes_totales=sum(e.asistentes_estimados for e in activos),
            por_estado=por_estado,
            por_tipo=por_tipo,
        )

    def exportar_documento_pdf(
        self,
        evento_id: int,
        *,
        tipo: str = "presupuesto",
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        ev = self._load_evento(evento_id)
        if ev is None:
            raise ValueError(f"Evento #{evento_id} no encontrado.")
        det = self._to_detalle_out(ev)
        autor = actor.nombre if actor else (det.responsable_nombre or "Dirección Comercial Cines Unidos")

        if tipo == "orden_servicio":
            pdf = CinesPdfBuilder(
                title=f"Orden de Servicio Operativa — {det.codigo}",
                subtitle=f"{det.titulo_evento} · {det.sede_nombre} ({det.ciudad})",
                filtros=f"Fecha Evento: {det.fecha_evento.strftime('%d/%m/%Y')} · Horario: {det.hora_inicio}–{det.hora_fin} · Sala: {det.sala_nombre or 'Por asignar'}",
                autor=autor,
                is_landscape=False,
                extra_meta=f"Estado: {ESTADO_EVENTO_LABELS.get(det.estado, det.estado).upper()}",
            )
            pdf.add_kpis(
                [
                    ("Fecha y Horario", det.fecha_evento.strftime("%d/%m/%Y"), f"{det.hora_inicio} a {det.hora_fin} VET", "primary"),
                    ("Sala y Aforo", det.sala_nombre or "Por asignar", f"{det.asistentes_estimados} asistentes estimados", "secondary"),
                    ("Proyección", det.formato_proyeccion, f"Prueba técnica: {det.hora_prueba_tecnica or '24h antes'}", "warning"),
                    (
                        "Estatus Anticipo",
                        f"{float(det.porcentaje_pagado):.0f}%",
                        f"Pagado {_fmt_usd(det.anticipo_pagado_usd)} · Saldo {_fmt_usd(det.saldo_pendiente_usd)}",
                        "success" if det.saldo_pendiente_usd == 0 else "primary",
                    ),
                ]
            )

            pdf.add_section_title("1. Ficha Operativa de Sede y Contacto del Cliente")
            pdf.add_table(
                ["Campo Operativo", "Detalle"],
                [
                    ["Complejo / Sede", f"{det.sede_nombre} ({det.ciudad}) · Sala: {det.sala_nombre or 'Por confirmar'}"],
                    ["Cliente / Empresa", f"{det.cliente_empresa or det.cliente_nombre} · Contacto: {det.cliente_nombre}"],
                    ["Teléfono / Correo", f"{det.cliente_telefono or '—'} · {det.cliente_email or '—'}"],
                    ["Tipo de Evento", TIPO_EVENTO_LABELS.get(det.tipo_evento, det.tipo_evento)],
                    ["Película / Contenido", det.pelicula_o_contenido or "Contenido corporativo suministrado por cliente"],
                    ["Instrucciones Operativas", det.notas_operativas or "Abrir acceso 30 minutos antes del inicio. Verificar audio y climatización a 20 °C."],
                ],
                width_ratios=[1.4, 3.6],
                aligns=["left", "left"],
            )

            pdf.add_section_title("2. Requerimientos de Caramelería y Servicios en Sala")
            rows_items = [
                [
                    "Caramelería" if it.categoria == "carameleria" else "Servicio",
                    it.descripcion,
                    str(it.cantidad),
                    "Entregar en barra / sala 20 min antes",
                ]
                for it in det.items
            ]
            pdf.add_table(
                ["Área", "Producto / Combo / Servicio", "Cant.", "Indicaciones de Entrega"],
                rows_items or [["Sala", "Solo alquiler de sala sin caramelería", "1", "Verificar señalética y aseo"]],
                width_ratios=[1.0, 2.5, 0.6, 1.8],
                aligns=["left", "left", "right", "left"],
            )

            pdf.add_section_title("3. Conformidad y Firmas de Ejecución")
            sig_tbl = Table(
                [
                    [
                        Paragraph("<b>Ejecutivo Comercial B2B</b><br/><br/>___________________________<br/>" + (det.responsable_nombre or "Cines Unidos"), pdf.s_cell),
                        Paragraph("<b>Gerente de Complejo (Sede)</b><br/><br/>___________________________<br/>" + det.sede_nombre, pdf.s_cell),
                        Paragraph("<b>Recibido Conforme (Cliente)</b><br/><br/>___________________________<br/>" + det.cliente_nombre, pdf.s_cell),
                    ]
                ],
                colWidths=[pdf.content_width / 3.0] * 3,
            )
            sig_tbl.setStyle(
                TableStyle(
                    [
                        ("BOX", (0, 0), (-1, -1), 0.5, C_BORDER),
                        ("INNERGRID", (0, 0), (-1, -1), 0.5, C_BORDER),
                        ("BACKGROUND", (0, 0), (-1, -1), C_PAGE),
                        ("TOPPADDING", (0, 0), (-1, -1), 10),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ]
                )
            )
            pdf.elements.append(sig_tbl)
            return pdf.to_bytes(), "application/pdf", f"Orden_Servicio_{det.codigo}.pdf"

        # --- PRESUPUESTO / COTIZACIÓN CORPORATIVA B2B ---
        pdf = CinesPdfBuilder(
            title=f"Presupuesto Comercial B2B — {det.codigo}",
            subtitle=f"{det.titulo_evento} · {TIPO_EVENTO_LABELS.get(det.tipo_evento, det.tipo_evento)}",
            filtros=f"Sede: {det.sede_nombre} ({det.ciudad}) · Fecha Evento: {det.fecha_evento.strftime('%d/%m/%Y')} ({det.hora_inicio}–{det.hora_fin})",
            autor=autor,
            is_landscape=False,
            extra_meta=f"Tasa BCV: Bs. {float(det.tasa_bcv):,.4f}/USD · Validez: {det.validez_dias} días",
        )

        pdf.add_kpis(
            [
                ("Total Con IVA (USD)", _fmt_usd(det.total_con_iva_usd), f"Base Sin IVA: {_fmt_usd(det.base_sin_iva_usd)}", "primary"),
                ("Total Con IVA (Bs. BCV)", _fmt_bs(det.total_con_iva_bs), f"IVA 16%: {_fmt_bs(det.iva_bs)}", "secondary"),
                ("Anticipo Requerido", _fmt_usd(det.anticipo_requerido_usd), f"{float(det.anticipo_requerido_pct):.0f}% para bloqueo de sala", "warning"),
                ("Asistentes / Sala", f"{det.asistentes_estimados} pers.", f"{det.sala_nombre or 'Sala por asignar'} · {det.formato_proyeccion}", "success"),
            ]
        )

        pdf.add_section_title("1. Datos del Cliente y Evento")
        pdf.add_table(
            ["Cliente / Razón Social", "RIF / Contacto", "Sede y Sala", "Fecha y Horario"],
            [
                [
                    det.cliente_empresa or det.cliente_nombre,
                    f"{det.cliente_rif or 'N/A'} · {det.cliente_nombre}\n{det.cliente_telefono or ''} · {det.cliente_email or ''}",
                    f"{det.sede_nombre} ({det.ciudad})\n{det.sala_nombre or 'Por asignar'}",
                    f"{det.fecha_evento.strftime('%d/%m/%Y')}\n{det.hora_inicio} – {det.hora_fin} VET",
                ]
            ],
            width_ratios=[1.5, 1.8, 1.4, 1.2],
            aligns=["left", "left", "left", "left"],
        )

        pdf.add_section_title("2. Desglose Económico (Base Sin IVA + IVA 16% Venezuela)")
        rows_cot: list[list[str]] = [
            [
                "Alquiler de Sala",
                f"Alquiler {det.sala_nombre or 'Sala Privada'} ({det.hora_inicio}–{det.hora_fin}) · {det.pelicula_o_contenido or det.titulo_evento}",
                "1",
                _fmt_usd(det.tarifa_sala_sin_iva_usd),
                _fmt_usd(det.tarifa_sala_sin_iva_usd),
                _fmt_bs(det.tarifa_sala_sin_iva_usd * det.tasa_bcv),
            ]
        ]
        for it in det.items:
            rows_cot.append(
                [
                    "Caramelería" if it.categoria == "carameleria" else "Servicio",
                    it.descripcion,
                    str(it.cantidad),
                    _fmt_usd(it.precio_unitario_sin_iva_usd),
                    _fmt_usd(it.subtotal_sin_iva_usd),
                    _fmt_bs(it.subtotal_sin_iva_usd * det.tasa_bcv),
                ]
            )
        rows_cot.extend(
            [
                ["", "SUBTOTAL BASE IMPONIBLE (SIN IVA)", "", "", _fmt_usd(det.base_sin_iva_usd), _fmt_bs(det.base_sin_iva_bs)],
                ["", "IVA 16% VENEZUELA", "", "", _fmt_usd(det.iva_usd), _fmt_bs(det.iva_bs)],
                ["", "TOTAL PRESUPUESTO (CON IVA 16%)", "", "", _fmt_usd(det.total_con_iva_usd), _fmt_bs(det.total_con_iva_bs)],
            ]
        )
        pdf.add_table(
            ["Rubro", "Descripción", "Cant.", "Unit. ($)", "Subtotal ($)", "Equiv. Bs. BCV"],
            rows_cot,
            width_ratios=[1.05, 2.5, 0.5, 0.85, 0.95, 1.25],
            aligns=["left", "left", "right", "right", "right", "right"],
        )

        pdf.add_callout(
            "Condiciones Comerciales y Bloqueo de Sala",
            (
                f"1) Validez de la oferta: {det.validez_dias} días calendario. "
                f"2) La reserva firme de la sala requiere anticipo del {float(det.anticipo_requerido_pct):.0f}% ({_fmt_usd(det.anticipo_requerido_usd)}). "
                f"3) El saldo restante debe cancelarse 48 horas antes del evento. "
                f"4) Los pagos en bolívares se liquidan a la tasa oficial BCV vigente del día del pago. "
                f"5) Material audiovisual ({det.formato_proyeccion}) debe entregarse 24 horas antes para prueba técnica en cabina."
            ),
            tone="primary",
        )

        return pdf.to_bytes(), "application/pdf", f"Presupuesto_B2B_{det.codigo}.pdf"

    def exportar_pipeline_pdf(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_evento: TipoEventoB2B | None = None,
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            tipo_evento=tipo_evento,
        )
        eventos = self.listar_eventos(
            fecha_desde=res.fecha_desde,
            fecha_hasta=res.fecha_hasta,
            cine_id=cine_id,
            tipo_evento=tipo_evento,
            limit=300,
        )
        pdf = CinesPdfBuilder(
            title="Reporte Ejecutivo — Pipeline Comercial Eventos B2B",
            subtitle="Alquiler de Salas, Cumpleaños, Colegios, Premieres y Corporativos (USD / Bs. BCV · IVA 16%)",
            filtros=f"Periodo {res.fecha_desde.strftime('%d/%m/%Y')} al {res.fecha_hasta.strftime('%d/%m/%Y')}",
            autor=actor.nombre if actor else "Sistema Cines Unidos",
            is_landscape=True,
            extra_meta=f"Tasa BCV: Bs. {float(res.tasa_bcv_vigente):,.4f}/USD",
        )
        pdf.add_kpis(
            [
                ("Pipeline Activo (Con IVA)", _fmt_usd(res.pipeline_total_con_iva_usd), f"{res.total_eventos} eventos · {_fmt_bs(res.pipeline_total_con_iva_bs)}", "primary"),
                ("Ingresos Confirmados", _fmt_usd(res.ingresos_confirmados_usd), f"{res.eventos_confirmados} cerrados · Tasa cierre {float(res.tasa_cierre_pct):.1f}%", "success"),
                ("Anticipos Cobrados", _fmt_usd(res.anticipos_cobrados_usd), f"Saldo por cobrar: {_fmt_usd(res.saldo_por_cobrar_usd)}", "secondary"),
                ("Asistentes Proyectados", f"{res.asistentes_totales:,}", "Público total en funciones privadas B2B", "warning"),
            ]
        )

        rows = [
            [
                e.codigo,
                e.fecha_evento.strftime("%d/%m/%Y"),
                f"{e.sede_nombre}\n{e.sala_nombre or 'Por asignar'}",
                TIPO_EVENTO_LABELS.get(e.tipo_evento, e.tipo_evento),
                f"{e.cliente_empresa or e.cliente_nombre}\n{e.titulo_evento[:40]}",
                ESTADO_EVENTO_LABELS.get(e.estado, e.estado),
                str(e.asistentes_estimados),
                _fmt_usd(e.total_con_iva_usd),
                _fmt_usd(e.anticipo_pagado_usd),
                _fmt_usd(e.saldo_pendiente_usd),
            ]
            for e in eventos
        ]
        pdf.add_table(
            ["Código", "Fecha", "Sede / Sala", "Tipo", "Cliente / Evento", "Estado", "Asist.", "Total ($)", "Pagado ($)", "Saldo ($)"],
            rows or [["—", "—", "Sin eventos en el periodo", "—", "—", "—", "0", "$0.00", "$0.00", "$0.00"]],
            width_ratios=[1.05, 0.8, 1.35, 0.95, 2.0, 0.95, 0.55, 0.9, 0.85, 0.85],
            aligns=["left", "center", "left", "left", "left", "center", "right", "right", "right", "right"],
        )
        fn = f"Pipeline_Eventos_B2B_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.pdf"
        return pdf.to_bytes(), "application/pdf", fn

    def exportar_pipeline_excel(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_evento: TipoEventoB2B | None = None,
    ) -> tuple[bytes, str, str]:
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        eventos = self.listar_eventos(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            cine_id=cine_id,
            tipo_evento=tipo_evento,
            limit=500,
        )
        wb = Workbook()
        ws = wb.active
        ws.title = "Pipeline Eventos B2B"
        header_fill = PatternFill(start_color="4A1520", end_color="4A1520", fill_type="solid")
        header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin = Side(style="thin", color="D0D5DD")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)

        headers = [
            "Código",
            "Fecha",
            "Horario",
            "Sede",
            "Sala",
            "Tipo",
            "Estado",
            "Cliente / Empresa",
            "Evento",
            "Asistentes",
            "Sin IVA ($)",
            "IVA 16% ($)",
            "Con IVA ($)",
            "Con IVA (Bs.)",
            "Anticipo ($)",
            "Saldo ($)",
        ]
        ws.append(headers)
        for col in range(1, len(headers) + 1):
            c = ws.cell(row=1, column=col)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center", vertical="center")
            c.border = border

        for e in eventos:
            ws.append(
                [
                    e.codigo,
                    e.fecha_evento.strftime("%d/%m/%Y"),
                    f"{e.hora_inicio}-{e.hora_fin}",
                    e.sede_nombre,
                    e.sala_nombre or "",
                    TIPO_EVENTO_LABELS.get(e.tipo_evento, e.tipo_evento),
                    ESTADO_EVENTO_LABELS.get(e.estado, e.estado),
                    e.cliente_empresa or e.cliente_nombre,
                    e.titulo_evento,
                    e.asistentes_estimados,
                    float(e.base_sin_iva_usd),
                    float(e.iva_usd),
                    float(e.total_con_iva_usd),
                    float(e.total_con_iva_bs),
                    float(e.anticipo_pagado_usd),
                    float(e.saldo_pendiente_usd),
                ]
            )
            for col in range(1, len(headers) + 1):
                ws.cell(row=ws.max_row, column=col).border = border
        ws.freeze_panes = "A2"

        buf = BytesIO()
        wb.save(buf)
        fn = f"Pipeline_Eventos_B2B_{f_desde.strftime('%Y%m%d')}_{f_hasta.strftime('%Y%m%d')}.xlsx"
        return (
            buf.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            fn,
        )
