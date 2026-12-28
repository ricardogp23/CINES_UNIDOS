"""Puebla 14 eventos B2B realistas (corporativos, colegios, cumpleaños y premieres) en el circuito."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.eventos import EventoB2B
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado
from app.schemas.eventos import (
    EventoB2BCreate,
    EventoItemInput,
    EventoPagoCreate,
    EventoSeguimientoCreate,
)
from app.services.eventos_service import EventosService

TZ_VE = timezone(timedelta(hours=-4))


def seed_eventos_b2b(db: Session) -> dict[str, int]:
    existing_count = db.execute(select(func.count(EventoB2B.id))).scalar_one()
    if int(existing_count) >= 8:
        return {"eventos_creados": 0, "existentes": int(existing_count)}

    svc = EventosService(db)
    sedes = {c.nombre: c for c in db.execute(select(Cine).where(Cine.activo.is_(True))).scalars().all()}
    all_sedes = list(sedes.values())
    if not all_sedes:
        return {"eventos_creados": 0, "existentes": 0}

    admin = db.execute(select(Empleado).order_by(Empleado.id.asc()).limit(1)).scalars().first()
    if admin is None:
        return {"eventos_creados": 0, "existentes": 0}

    hoy = datetime.now(TZ_VE).date()

    def _sede(nombre: str) -> Cine:
        return sedes.get(nombre) or all_sedes[0]

    def _sala(cine_id: int, idx: int = 0) -> int | None:
        salas = list(
            db.execute(select(Sala).where(Sala.cine_id == cine_id, Sala.activa.is_(True)).order_by(Sala.id.asc()))
            .scalars()
            .all()
        )
        if not salas:
            return None
        return salas[idx % len(salas)].id

    escenarios = [
        {
            "sede": "Sambil Caracas",
            "sala_idx": 0,
            "tipo": "corporativo",
            "estado": "confirmado",
            "titulo": "Convención Anual Fuerza de Ventas 2026",
            "cliente": "María Alejandra Mendoza",
            "empresa": "Banco Mercantil C.A.",
            "rif": "J-00002961-0",
            "tel": "0414-2158890",
            "email": "mmendoza@mercantil.com.ve",
            "offset": 3,
            "ini": "09:00",
            "fin": "12:30",
            "asist": 180,
            "contenido": "Presentación Ejecutiva + Reel Institucional (HDMI)",
            "fmt": "HDMI",
            "prueba": "08:00",
            "tarifa": Decimal("750.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Corporativo Cotufa Mediana + Refresco 22oz", cantidad=180, precio_unitario_sin_iva_usd=Decimal("7.50")),
                EventoItemInput(categoria="servicio", descripcion="Soporte técnico cabina + 2 micrófonos inalámbricos + pódium", cantidad=1, precio_unitario_sin_iva_usd=Decimal("140.00")),
            ],
            "pago_pct": 1.0,
            "metodo": "transferencia_usd",
            "ref": "TRF-MRC-88412",
            "nota": "Cliente confirmó asistencia de junta directiva; habilitar ingreso VIP por hall principal.",
        },
        {
            "sede": "Líder",
            "sala_idx": 1,
            "tipo": "colegio",
            "estado": "anticipo_recibido",
            "titulo": "Función Escolar Fin de Lapso — Primaria",
            "cliente": "Prof. Carlos Eduardo Rojas",
            "empresa": "U.E. Colegio San Ignacio de Loyola",
            "rif": "J-00067123-4",
            "tel": "0412-9843310",
            "email": "coordinacion@sanignacio.edu.ve",
            "offset": 5,
            "ini": "09:30",
            "fin": "12:00",
            "asist": 140,
            "contenido": "Zootopia 2 (Doblada 2D)",
            "fmt": "DCP",
            "prueba": "08:45",
            "tarifa": Decimal("480.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Infantil Cotufa Pequeña + Jugo/Bebida 16oz", cantidad=140, precio_unitario_sin_iva_usd=Decimal("5.20")),
            ],
            "pago_pct": 0.5,
            "metodo": "pago_movil",
            "ref": "PM-2026-44910",
            "nota": "Llegada de 3 autobuses escolares a las 09:00 AM; asignar 2 anfitriones en acceso.",
        },
        {
            "sede": "Millennium",
            "sala_idx": 0,
            "tipo": "premiere",
            "estado": "confirmado",
            "titulo": "Avant-Premiere Prensa e Influencers — Avengers",
            "cliente": "Daniela Sofía Briceño",
            "empresa": "Distribuidora CineLatam Venezuela",
            "rif": "J-40198221-8",
            "tel": "0424-1187740",
            "email": "dbriceno@cinelatam.com",
            "offset": 2,
            "ini": "18:30",
            "fin": "21:30",
            "asist": 210,
            "contenido": "Avengers: Doomsday (Infinity Vision Atmos Subtitulada)",
            "fmt": "Infinity Vision Atmos",
            "prueba": "15:00",
            "tarifa": Decimal("850.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Mega Combo Premiere + Bebida Grande 32oz", cantidad=210, precio_unitario_sin_iva_usd=Decimal("9.80")),
                EventoItemInput(categoria="servicio", descripcion="Alfombra roja, backing fotográfico y delimitación prensa en lobby", cantidad=1, precio_unitario_sin_iva_usd=Decimal("260.00")),
            ],
            "pago_pct": 1.0,
            "metodo": "zelle",
            "ref": "ZLL-994218",
            "nota": "Llave KDM recibida y probada en cabina Infinity Vision / Láser; acceso prensa desde 17:30.",
        },
        {
            "sede": "Sambil Caracas",
            "sala_idx": 2,
            "tipo": "cumpleanos",
            "estado": "anticipo_recibido",
            "titulo": "Cumpleaños VIP #9 — Sebastián Morales",
            "cliente": "Patricia Morales de Silva",
            "empresa": "Familia Morales Silva",
            "rif": "V-16482910",
            "tel": "0414-3220091",
            "email": "patriciamorales@gmail.com",
            "offset": 6,
            "ini": "14:00",
            "fin": "17:00",
            "asist": 55,
            "contenido": "Zootopia 2 (3D Doblada)",
            "fmt": "3D",
            "prueba": "13:15",
            "tarifa": Decimal("380.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Cumpleaños Cotufa + Bebida + Tequeños", cantidad=55, precio_unitario_sin_iva_usd=Decimal("8.90")),
                EventoItemInput(categoria="servicio", descripcion="Espacio reservado en lobby 45 min para torta y fotos", cantidad=1, precio_unitario_sin_iva_usd=Decimal("85.00")),
            ],
            "pago_pct": 0.5,
            "metodo": "zelle",
            "ref": "ZLL-550129",
            "nota": "Solicitó mensaje de feliz cumpleaños en pantalla antes de iniciar los tráilers.",
        },
        {
            "sede": "Sambil Valencia",
            "sala_idx": 0,
            "tipo": "corporativo",
            "estado": "cotizado",
            "titulo": "Lanzamiento Línea Industrial 2027",
            "cliente": "Ing. Roberto Castellanos",
            "empresa": "Alimentos Polar Comercial C.A.",
            "rif": "J-00041312-6",
            "tel": "0414-4801122",
            "email": "rcastellanos@empresaspolar.com",
            "offset": 11,
            "ini": "09:00",
            "fin": "12:00",
            "asist": 160,
            "contenido": "Presentación Corporativa 4K (HDMI)",
            "fmt": "HDMI",
            "prueba": "08:00",
            "tarifa": Decimal("620.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Ejecutivo Cotufa + Bebida + Nachos", cantidad=160, precio_unitario_sin_iva_usd=Decimal("8.20")),
                EventoItemInput(categoria="servicio", descripcion="Estación de coffee-break en hall + sonido cabina", cantidad=1, precio_unitario_sin_iva_usd=Decimal("180.00")),
            ],
            "pago_pct": 0.0,
            "metodo": "transferencia_usd",
            "ref": None,
            "nota": "Presupuesto enviado a departamento de compras; espera orden de compra el lunes.",
        },
        {
            "sede": "Trinitarias",
            "sala_idx": 0,
            "tipo": "colegio",
            "estado": "confirmado",
            "titulo": "Mañana de Cine — Promoción Bachilleres",
            "cliente": "Lic. Andrea Giménez",
            "empresa": "Colegio Las Colinas Barquisimeto",
            "rif": "J-30445112-9",
            "tel": "0412-5119082",
            "email": "direccion@lascolinas.edu.ve",
            "offset": 4,
            "ini": "09:30",
            "fin": "12:15",
            "asist": 120,
            "contenido": "Jumanji: Mundo Abierto (2D)",
            "fmt": "DCP",
            "prueba": "08:45",
            "tarifa": Decimal("440.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Estudiantil Cotufa Mediana + Refresco", cantidad=120, precio_unitario_sin_iva_usd=Decimal("6.00")),
            ],
            "pago_pct": 1.0,
            "metodo": "transferencia_bs",
            "ref": "BNC-7782341",
            "nota": "Liquidado 100% a tasa BCV; enviar orden operativa al gerente de Trinitarias.",
        },
        {
            "sede": "Sambil Maracaibo",
            "sala_idx": 1,
            "tipo": "privado",
            "estado": "cotizado",
            "titulo": "Torneo E-Sports en Pantalla Gigante",
            "cliente": "Gabriel Urdaneta",
            "empresa": "Zulia Gaming Arena",
            "rif": "J-50112844-1",
            "tel": "0414-6217780",
            "email": "contacto@zuliagaming.ve",
            "offset": 14,
            "ini": "10:00",
            "fin": "14:00",
            "asist": 130,
            "contenido": "Consola PS5 / PC por entrada HDMI directa",
            "fmt": "HDMI",
            "prueba": "08:30",
            "tarifa": Decimal("560.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Gamer Cotufa + Bebida Grande + Hot Dog", cantidad=130, precio_unitario_sin_iva_usd=Decimal("9.50")),
                EventoItemInput(categoria="servicio", descripcion="Configuración HDMI baja latencia y audio sala", cantidad=1, precio_unitario_sin_iva_usd=Decimal("120.00")),
            ],
            "pago_pct": 0.0,
            "metodo": "zelle",
            "ref": None,
            "nota": "Cliente solicitó agendar prueba técnica HDMI previa antes de abonar anticipo.",
        },
        {
            "sede": "Las Américas",
            "sala_idx": 0,
            "tipo": "cumpleanos",
            "estado": "ejecutado",
            "titulo": "Cumpleaños Temático Superhéroes — Lucas",
            "cliente": "Jesús Alberto Páez",
            "empresa": "Familia Páez",
            "rif": "V-18234119",
            "tel": "0416-4321109",
            "email": "jpaez@hotmail.com",
            "offset": -4,
            "ini": "14:00",
            "fin": "16:45",
            "asist": 45,
            "contenido": "Spider-Man: Nuevo Horizonte (3D)",
            "fmt": "3D",
            "prueba": "13:30",
            "tarifa": Decimal("350.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Infantil + Vaso Coleccionable", cantidad=45, precio_unitario_sin_iva_usd=Decimal("8.50")),
            ],
            "pago_pct": 1.0,
            "metodo": "punto_venta",
            "ref": "POS-004821",
            "nota": "Evento ejecutado con 100% satisfacción; cliente solicitó factura fiscal enviada por correo.",
        },
        {
            "sede": "Orinokia",
            "sala_idx": 0,
            "tipo": "corporativo",
            "estado": "ejecutado",
            "titulo": "Foro de Seguridad Industrial — Guayana",
            "cliente": "Ing. Luisa Fernanda Salazar",
            "empresa": "Corporación Siderúrgica del Sur",
            "rif": "J-31200491-3",
            "tel": "0414-8862201",
            "email": "lsalazar@siderurgicasur.com",
            "offset": -6,
            "ini": "08:30",
            "fin": "12:00",
            "asist": 150,
            "contenido": "Videoconferencia + Documental Corporativo",
            "fmt": "HDMI",
            "prueba": "07:45",
            "tarifa": Decimal("590.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Corporativo Cotufa + Agua/Bebida", cantidad=150, precio_unitario_sin_iva_usd=Decimal("6.80")),
            ],
            "pago_pct": 1.0,
            "metodo": "transferencia_usd",
            "ref": "TRF-GY-33219",
            "nota": "Ejecutado sin novedades; sala entregada conforme al gerente de Orinokia.",
        },
        {
            "sede": "El Marqués",
            "sala_idx": 0,
            "tipo": "prospecto",
            "estado": "prospecto",
            "titulo": "Encuentro de Clientes VIP Fin de Año",
            "cliente": "Valentina Escalante",
            "empresa": "Seguros Caracas C.A.",
            "rif": "J-00038923-3",
            "tel": "0412-2094455",
            "email": "vescalante@seguroscaracas.com",
            "offset": 18,
            "ini": "10:00",
            "fin": "13:00",
            "asist": 110,
            "contenido": "Duna: Parte Tres (2D)",
            "fmt": "DCP",
            "prueba": "09:15",
            "tarifa": Decimal("520.00"),
            "items": [
                EventoItemInput(categoria="carameleria", descripcion="Combo Ejecutivo Cotufa + Bebida + Tequeños", cantidad=110, precio_unitario_sin_iva_usd=Decimal("9.20")),
            ],
            "pago_pct": 0.0,
            "metodo": "transferencia_usd",
            "ref": None,
            "nota": "Primer contacto telefónico; enviar propuesta formal con dos opciones de combos.",
        },
    ]

    creados = 0
    for esc in escenarios:
        sede = _sede(esc["sede"])
        sala_id = _sala(sede.id, esc["sala_idx"])
        fecha_ev = hoy + timedelta(days=esc["offset"])
        tipo_ev = esc["tipo"] if esc["tipo"] != "prospecto" else "corporativo"
        det = svc.crear_evento(
            EventoB2BCreate(
                cine_id=sede.id,
                sala_id=sala_id,
                tipo_evento=tipo_ev,  # type: ignore[arg-type]
                estado=esc["estado"],  # type: ignore[arg-type]
                titulo_evento=esc["titulo"],
                cliente_nombre=esc["cliente"],
                cliente_empresa=esc["empresa"],
                cliente_rif=esc["rif"],
                cliente_telefono=esc["tel"],
                cliente_email=esc["email"],
                fecha_evento=fecha_ev,
                hora_inicio=esc["ini"],
                hora_fin=esc["fin"],
                asistentes_estimados=esc["asist"],
                pelicula_o_contenido=esc["contenido"],
                formato_proyeccion=esc["fmt"],
                hora_prueba_tecnica=esc["prueba"],
                notas_operativas=esc["nota"],
                tarifa_sala_sin_iva_usd=esc["tarifa"],
                anticipo_requerido_pct=Decimal("50.00"),
                items=esc["items"],
            ),
            actor=admin,
        )
        svc.agregar_seguimiento(
            det.id,
            EventoSeguimientoCreate(tipo="llamada", comentario=f"Contacto comercial con {esc['cliente']}: {esc['nota']}"),
            actor=admin,
        )
        if esc["pago_pct"] > 0:
            monto = (Decimal(str(det.total_con_iva_usd)) * Decimal(str(esc["pago_pct"]))).quantize(Decimal("0.01"))
            svc.registrar_pago(
                det.id,
                EventoPagoCreate(
                    fecha_pago=min(hoy, fecha_ev - timedelta(days=1)) if esc["offset"] > 0 else fecha_ev,
                    monto_usd=monto,
                    metodo_pago=esc["metodo"],  # type: ignore[arg-type]
                    referencia=esc["ref"],
                    observacion="Anticipo/liquidación confirmada por Tesorería Cines Unidos.",
                ),
                actor=admin,
            )
            # Mantener estado ejecutado si ya pasó la fecha
            if esc["estado"] == "ejecutado":
                ev_obj = db.get(EventoB2B, det.id)
                if ev_obj:
                    ev_obj.estado = "ejecutado"
                    db.commit()
        creados += 1

    return {"eventos_creados": creados}


if __name__ == "__main__":
    db = SessionLocal()
    try:
        print("SEED EVENTOS B2B OK:", seed_eventos_b2b(db))
    finally:
        db.close()
