from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.lib import colors
from reportlab.platypus import PageBreak, Spacer
from sqlalchemy import and_, select
from sqlalchemy.orm import Session, joinedload

from app.models.checklist import (
    ChecklistAuditoria,
    ChecklistPlantillaItem,
    ChecklistRespuesta,
)
from app.models.operaciones import Cine, Incidencia, Sala
from app.models.personal import Empleado
from app.schemas.checklist import (
    ActualizarRespuestasRequest,
    ChecklistAreaScoreItem,
    ChecklistAuditoriaDetalleOut,
    ChecklistAuditoriaResumenOut,
    ChecklistDashboardResumenOut,
    ChecklistHallazgoRecienteItem,
    ChecklistPlantillaItemOut,
    ChecklistRespuestaOut,
    ChecklistSedeRankingItem,
    CompletarAuditoriaRequest,
    IniciarAuditoriaRequest,
    TipoTurnoChecklist,
)
from app.services.reportes.pdf_builder import CinesPdfBuilder

TZ_VE = timezone(timedelta(hours=-4))

AREA_LABELS: dict[str, str] = {
    "cuarto_frio": "Cuarto Frío y Cadena de Frío",
    "proyeccion_audio": "Proyección y Audio",
    "salas_limpieza": "Salas, Clima y Limpieza",
    "carameleria_bebidas": "Caramelería y Bebidas",
    "taquilla_caja": "Taquilla, Caja y POS",
    "seguridad_energia": "Seguridad y Energía",
}

DEFAULT_PLANTILLA_ITEMS: list[dict[str, Any]] = [
    # --- APERTURA (10:30 AM) ---
    {
        "codigo": "AP-FRI-01",
        "tipo_turno": "apertura",
        "area": "cuarto_frio",
        "titulo": "Temperatura Cuarto Frío Principal",
        "descripcion": "Validar termómetro calibrado del cuarto frío de caramelería antes de abrir barra (rango óptimo 0 °C a 4 °C).",
        "es_critico": True,
        "requiere_valor_numerico": True,
        "unidad_medida": "°C",
        "rango_min": Decimal("0.00"),
        "rango_max": Decimal("4.00"),
        "orden": 1,
    },
    {
        "codigo": "AP-FRI-02",
        "tipo_turno": "apertura",
        "area": "cuarto_frio",
        "titulo": "Temperatura Congelador de Insumos",
        "descripcion": "Confirmar congelador sellado y operando entre -18 °C y -12 °C sin escarcha excesiva.",
        "es_critico": True,
        "requiere_valor_numerico": True,
        "unidad_medida": "°C",
        "rango_min": Decimal("-18.00"),
        "rango_max": Decimal("-12.00"),
        "orden": 2,
    },
    {
        "codigo": "AP-PRO-01",
        "tipo_turno": "apertura",
        "area": "proyeccion_audio",
        "titulo": "Encendido de Proyectores y Servidores DCP",
        "descripcion": "Verificar encendido sin alertas de lámpara/láser, llaves KDM vigentes y playlists cargadas en todas las salas.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 3,
    },
    {
        "codigo": "AP-PRO-02",
        "tipo_turno": "apertura",
        "area": "proyeccion_audio",
        "titulo": "Prueba de Audio Dolby y Nivel de Salas",
        "descripcion": "Comprobar canales de audio, nivel estándar de proyección y sincronía de imagen/sonido previo a la primera función.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 4,
    },
    {
        "codigo": "AP-SAL-01",
        "tipo_turno": "apertura",
        "area": "salas_limpieza",
        "titulo": "Climatización HVAC / Confort de Salas",
        "descripcion": "Validar chillers y manejadoras de aire activos logrando confort térmico entre 18 °C y 23 °C.",
        "es_critico": False,
        "requiere_valor_numerico": True,
        "unidad_medida": "°C",
        "rango_min": Decimal("18.00"),
        "rango_max": Decimal("23.00"),
        "orden": 5,
    },
    {
        "codigo": "AP-SAL-02",
        "tipo_turno": "apertura",
        "area": "salas_limpieza",
        "titulo": "Limpieza de Butacas, Pasillos y Sanitarios",
        "descripcion": "Inspección visual de salas, baños abastecidos, lobby limpio y luminarias de escalones operativas.",
        "es_critico": False,
        "requiere_valor_numerico": False,
        "orden": 6,
    },
    {
        "codigo": "AP-CAR-01",
        "tipo_turno": "apertura",
        "area": "carameleria_bebidas",
        "titulo": "Presión CO₂ y Niveles de Sirope Bebidas",
        "descripcion": "Verificar manómetro de CO₂ en rango operativo (40 a 65 PSI) y bolsas de sirope suficientes para la jornada.",
        "es_critico": False,
        "requiere_valor_numerico": True,
        "unidad_medida": "PSI",
        "rango_min": Decimal("40.00"),
        "rango_max": Decimal("65.00"),
        "orden": 7,
    },
    {
        "codigo": "AP-CAR-02",
        "tipo_turno": "apertura",
        "area": "carameleria_bebidas",
        "titulo": "Calibración de Cotuferas y Stock en Barra",
        "descripcion": "Cotuferas precalentadas, vitrinas de tequeños/hot-dogs operativas y barra surtida desde Depósito Principal.",
        "es_critico": False,
        "requiere_valor_numerico": False,
        "orden": 8,
    },
    {
        "codigo": "AP-TAQ-01",
        "tipo_turno": "apertura",
        "area": "taquilla_caja",
        "titulo": "Fondo de Caja, POS y Tasa BCV del Día",
        "descripcion": "Confirmar fondos de apertura asignados, puntos de venta con línea, tasa BCV actualizada y cartelera visible.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 9,
    },
    {
        "codigo": "AP-SEG-01",
        "tipo_turno": "apertura",
        "area": "seguridad_energia",
        "titulo": "Salidas de Emergencia y Planta Eléctrica",
        "descripcion": "Salidas de emergencia despejadas, extintores vigentes y nivel de combustible de planta >= 60%.",
        "es_critico": True,
        "requiere_valor_numerico": True,
        "unidad_medida": "%",
        "rango_min": Decimal("60.00"),
        "rango_max": Decimal("100.00"),
        "orden": 10,
    },
    # --- CIERRE (11:00 PM) ---
    {
        "codigo": "CI-TAQ-01",
        "tipo_turno": "cierre",
        "area": "taquilla_caja",
        "titulo": "Cuadre de Cajas Taquilla y Caramelería",
        "descripcion": "Conciliar efectivo USD, bolívares, Zelle, Pago Móvil y lotes POS contra reporte de facturación del día.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 1,
    },
    {
        "codigo": "CI-TAQ-02",
        "tipo_turno": "cierre",
        "area": "taquilla_caja",
        "titulo": "Resguardo en Bóveda y Cierre de Lotes POS",
        "descripcion": "Efectivo depositado en caja fuerte con planilla firmada y todos los terminales bancarios con cierre ejecutado.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 2,
    },
    {
        "codigo": "CI-CAR-01",
        "tipo_turno": "cierre",
        "area": "carameleria_bebidas",
        "titulo": "Limpieza Profunda de Cotuferas y Barra",
        "descripcion": "Ollas de cotufas lavadas, planchas/hornos apagados, boquillas de bebidas higienizadas y área libre de residuos.",
        "es_critico": False,
        "requiere_valor_numerico": False,
        "orden": 3,
    },
    {
        "codigo": "CI-CAR-02",
        "tipo_turno": "cierre",
        "area": "carameleria_bebidas",
        "titulo": "Registro de Mermas (551) y Cierre de Barra",
        "descripcion": "Declarar mermas operativas del turno en Inventario ERP y validar existencias de cierre en barra.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 4,
    },
    {
        "codigo": "CI-FRI-01",
        "tipo_turno": "cierre",
        "area": "cuarto_frio",
        "titulo": "Sellado y Temperatura Cuarto Frío al Cierre",
        "descripcion": "Verificar puertas herméticas, luces interiores apagadas y temperatura en rango 0 °C a 4 °C.",
        "es_critico": True,
        "requiere_valor_numerico": True,
        "unidad_medida": "°C",
        "rango_min": Decimal("0.00"),
        "rango_max": Decimal("4.00"),
        "orden": 5,
    },
    {
        "codigo": "CI-PRO-01",
        "tipo_turno": "cierre",
        "area": "proyeccion_audio",
        "titulo": "Apagado Seguro de Proyectores y Cabinas",
        "descripcion": "Ciclo de enfriamiento de lámparas/láser completado, amplificadores apagados y cabina asegurada.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 6,
    },
    {
        "codigo": "CI-SAL-01",
        "tipo_turno": "cierre",
        "area": "salas_limpieza",
        "titulo": "Revisión Final de Salas Vacías",
        "descripcion": "Recorrido completo de todas las salas verificando ausencia de público, daños en butacas y objetos extraviados.",
        "es_critico": False,
        "requiere_valor_numerico": False,
        "orden": 7,
    },
    {
        "codigo": "CI-SAL-02",
        "tipo_turno": "cierre",
        "area": "salas_limpieza",
        "titulo": "Apagado de Climatización e Iluminación",
        "descripcion": "Chillers/A/A apagados según protocolo nocturno, pantallas de cartelera en standby y ahorro energético activo.",
        "es_critico": False,
        "requiere_valor_numerico": False,
        "orden": 8,
    },
    {
        "codigo": "CI-SEG-01",
        "tipo_turno": "cierre",
        "area": "seguridad_energia",
        "titulo": "Cierre de Accesos, Emergencias y CCTV",
        "descripcion": "Santamarías/puertas bloqueadas, salidas de emergencia cerradas desde interior y grabación CCTV verificada.",
        "es_critico": True,
        "requiere_valor_numerico": False,
        "orden": 9,
    },
    {
        "codigo": "CI-SEG-02",
        "tipo_turno": "cierre",
        "area": "seguridad_energia",
        "titulo": "Activación de Alarma y Novedades de Turno",
        "descripcion": "Panel de alarma armado, llaves resguardadas y bitácora entregada a gerencia del turno siguiente.",
        "es_critico": False,
        "requiere_valor_numerico": False,
        "orden": 10,
    },
]


def _hoy_ve() -> date:
    return datetime.now(TZ_VE).date()


def _d2(val: Decimal | float | int) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


class ChecklistService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @classmethod
    def from_session(cls, db: Session) -> ChecklistService:
        return cls(db)

    def ensure_plantilla_seeded(self) -> list[ChecklistPlantillaItem]:
        existentes = list(
            self.db.execute(
                select(ChecklistPlantillaItem).order_by(
                    ChecklistPlantillaItem.tipo_turno.asc(), ChecklistPlantillaItem.orden.asc()
                )
            )
            .scalars()
            .all()
        )
        if existentes:
            return existentes

        nuevos = [ChecklistPlantillaItem(**row) for row in DEFAULT_PLANTILLA_ITEMS]
        self.db.add_all(nuevos)
        self.db.commit()
        return list(
            self.db.execute(
                select(ChecklistPlantillaItem).order_by(
                    ChecklistPlantillaItem.tipo_turno.asc(), ChecklistPlantillaItem.orden.asc()
                )
            )
            .scalars()
            .all()
        )

    def listar_plantilla(
        self,
        *,
        tipo_turno: TipoTurnoChecklist | None = None,
        area: str | None = None,
    ) -> list[ChecklistPlantillaItemOut]:
        self.ensure_plantilla_seeded()
        stmt = select(ChecklistPlantillaItem).where(ChecklistPlantillaItem.activo.is_(True))
        if tipo_turno:
            stmt = stmt.where(ChecklistPlantillaItem.tipo_turno == tipo_turno)
        if area:
            stmt = stmt.where(ChecklistPlantillaItem.area == area)
        stmt = stmt.order_by(ChecklistPlantillaItem.tipo_turno.asc(), ChecklistPlantillaItem.orden.asc())
        rows = list(self.db.execute(stmt).scalars().all())
        return [
            ChecklistPlantillaItemOut(
                id=r.id,
                codigo=r.codigo,
                tipo_turno=r.tipo_turno,
                area=r.area,
                area_label=AREA_LABELS.get(r.area, r.area),
                titulo=r.titulo,
                descripcion=r.descripcion,
                es_critico=r.es_critico,
                requiere_valor_numerico=r.requiere_valor_numerico,
                unidad_medida=r.unidad_medida,
                rango_min=r.rango_min,
                rango_max=r.rango_max,
                orden=r.orden,
                activo=r.activo,
            )
            for r in rows
        ]

    def _to_resumen_out(self, aud: ChecklistAuditoria) -> ChecklistAuditoriaResumenOut:
        return ChecklistAuditoriaResumenOut(
            id=aud.id,
            cine_id=aud.cine_id,
            sede_nombre=aud.cine.nombre if aud.cine else f"Sede #{aud.cine_id}",
            ciudad=aud.cine.ciudad if aud.cine else "",
            fecha_operativa=aud.fecha_operativa,
            tipo_turno=aud.tipo_turno,  # type: ignore[arg-type]
            estado=aud.estado,  # type: ignore[arg-type]
            responsable_nombre=aud.responsable_nombre,
            score_cumplimiento=_d2(aud.score_cumplimiento),
            total_items=aud.total_items,
            items_ok=aud.items_ok,
            items_falla=aud.items_falla,
            items_criticos_falla=aud.items_criticos_falla,
            observaciones_generales=aud.observaciones_generales,
            iniciado_at=aud.iniciado_at,
            completado_at=aud.completado_at,
        )

    def _to_detalle_out(self, aud: ChecklistAuditoria) -> ChecklistAuditoriaDetalleOut:
        resumen = self._to_resumen_out(aud)
        resps = sorted(
            aud.respuestas,
            key=lambda r: (r.plantilla_item.orden if r.plantilla_item else 999, r.id),
        )
        items_out = [
            ChecklistRespuestaOut(
                id=r.id,
                plantilla_item_id=r.plantilla_item_id,
                codigo=r.plantilla_item.codigo,
                area=r.plantilla_item.area,
                area_label=AREA_LABELS.get(r.plantilla_item.area, r.plantilla_item.area),
                titulo=r.plantilla_item.titulo,
                descripcion=r.plantilla_item.descripcion,
                es_critico=r.plantilla_item.es_critico,
                requiere_valor_numerico=r.plantilla_item.requiere_valor_numerico,
                unidad_medida=r.plantilla_item.unidad_medida,
                rango_min=r.plantilla_item.rango_min,
                rango_max=r.plantilla_item.rango_max,
                orden=r.plantilla_item.orden,
                estado=r.estado,  # type: ignore[arg-type]
                valor_medido=r.valor_medido,
                fuera_de_rango=r.fuera_de_rango,
                observacion=r.observacion,
                incidencia_generada_id=r.incidencia_generada_id,
            )
            for r in resps
            if r.plantilla_item is not None
        ]
        return ChecklistAuditoriaDetalleOut(**resumen.model_dump(), respuestas=items_out)

    def _recalcular_score(self, aud: ChecklistAuditoria) -> None:
        resps = aud.respuestas
        aplicables = [r for r in resps if r.estado != "na"]
        ok_count = sum(1 for r in aplicables if r.estado == "ok")
        falla_count = sum(1 for r in aplicables if r.estado == "falla")
        crit_falla = sum(
            1 for r in aplicables if r.estado == "falla" and r.plantilla_item is not None and r.plantilla_item.es_critico
        )
        total = len(aplicables)
        score = _d2((Decimal(ok_count) / Decimal(total)) * Decimal("100")) if total > 0 else Decimal("100.00")

        aud.total_items = len(resps)
        aud.items_ok = ok_count
        aud.items_falla = falla_count
        aud.items_criticos_falla = crit_falla
        aud.score_cumplimiento = score
        if aud.completado_at is not None:
            aud.estado = "con_hallazgos" if falla_count > 0 else "completado"

    def _crear_incidencia_para_respuesta(
        self,
        aud: ChecklistAuditoria,
        resp: ChecklistRespuesta,
        actor: Empleado,
    ) -> Incidencia | None:
        if resp.incidencia_generada_id is not None:
            return resp.incidencia_generada
        sala = (
            self.db.execute(
                select(Sala).where(Sala.cine_id == aud.cine_id, Sala.activa.is_(True)).order_by(Sala.id.asc()).limit(1)
            )
            .scalars()
            .first()
        )
        if sala is None:
            return None
        item = resp.plantilla_item
        medida_txt = (
            f" Lectura registrada: {resp.valor_medido} {item.unidad_medida or ''}."
            if resp.valor_medido is not None
            else ""
        )
        obs_txt = f" Observación: {resp.observacion}" if resp.observacion else ""
        turno_lbl = "Apertura" if aud.tipo_turno == "apertura" else "Cierre"
        inc = Incidencia(
            sala_id=sala.id,
            empleado_reporta_id=actor.id,
            asunto=f"[Checklist {turno_lbl}] {item.titulo}"[:180],
            prioridad="alta" if item.es_critico else "media",
            descripcion=(
                f"Hallazgo automático en auditoría operativa ({turno_lbl} · {aud.fecha_operativa.strftime('%d/%m/%Y')}) "
                f"en {aud.cine.nombre if aud.cine else 'Sede'}. Ítem {item.codigo}: {item.titulo}.{medida_txt}{obs_txt}"
            ),
            estado="abierta",
            responsable_id=actor.id,
            responsable_nombre=actor.nombre,
        )
        self.db.add(inc)
        self.db.flush()
        resp.incidencia_generada_id = inc.id
        return inc

    def _load_auditoria(self, auditoria_id: int) -> ChecklistAuditoria | None:
        return (
            self.db.execute(
                select(ChecklistAuditoria)
                .options(
                    joinedload(ChecklistAuditoria.cine),
                    joinedload(ChecklistAuditoria.respuestas).joinedload(ChecklistRespuesta.plantilla_item),
                )
                .where(ChecklistAuditoria.id == auditoria_id)
            )
            .unique()
            .scalars()
            .first()
        )

    def iniciar_o_obtener_auditoria(
        self,
        payload: IniciarAuditoriaRequest,
        *,
        actor: Empleado,
    ) -> ChecklistAuditoriaDetalleOut:
        self.ensure_plantilla_seeded()
        cine = self.db.get(Cine, payload.cine_id)
        if cine is None:
            raise ValueError(f"Sede #{payload.cine_id} no encontrada.")

        fecha_op = payload.fecha_operativa or _hoy_ve()
        existente = (
            self.db.execute(
                select(ChecklistAuditoria)
                .options(
                    joinedload(ChecklistAuditoria.cine),
                    joinedload(ChecklistAuditoria.respuestas).joinedload(ChecklistRespuesta.plantilla_item),
                )
                .where(
                    ChecklistAuditoria.cine_id == payload.cine_id,
                    ChecklistAuditoria.fecha_operativa == fecha_op,
                    ChecklistAuditoria.tipo_turno == payload.tipo_turno,
                )
            )
            .unique()
            .scalars()
            .first()
        )
        if existente is not None:
            return self._to_detalle_out(existente)

        plantilla = list(
            self.db.execute(
                select(ChecklistPlantillaItem)
                .where(
                    ChecklistPlantillaItem.tipo_turno == payload.tipo_turno,
                    ChecklistPlantillaItem.activo.is_(True),
                )
                .order_by(ChecklistPlantillaItem.orden.asc())
            )
            .scalars()
            .all()
        )

        aud = ChecklistAuditoria(
            cine_id=payload.cine_id,
            fecha_operativa=fecha_op,
            tipo_turno=payload.tipo_turno,
            estado="en_progreso",
            responsable_id=actor.id,
            responsable_nombre=actor.nombre,
            total_items=len(plantilla),
            score_cumplimiento=Decimal("0.00"),
        )
        self.db.add(aud)
        self.db.flush()

        for item in plantilla:
            self.db.add(
                ChecklistRespuesta(
                    auditoria_id=aud.id,
                    plantilla_item_id=item.id,
                    estado="pendiente",
                )
            )
        self.db.commit()
        cargada = self._load_auditoria(aud.id)
        assert cargada is not None
        return self._to_detalle_out(cargada)

    def obtener_auditoria(self, auditoria_id: int) -> ChecklistAuditoriaDetalleOut:
        aud = self._load_auditoria(auditoria_id)
        if aud is None:
            raise ValueError(f"Auditoría #{auditoria_id} no encontrada.")
        return self._to_detalle_out(aud)

    def actualizar_respuestas(
        self,
        auditoria_id: int,
        payload: ActualizarRespuestasRequest,
        *,
        actor: Empleado,
    ) -> ChecklistAuditoriaDetalleOut:
        aud = self._load_auditoria(auditoria_id)
        if aud is None:
            raise ValueError(f"Auditoría #{auditoria_id} no encontrada.")

        by_id = {r.id: r for r in aud.respuestas}
        for upd in payload.respuestas:
            resp = by_id.get(upd.respuesta_id)
            if resp is None:
                continue
            resp.estado = upd.estado
            resp.valor_medido = upd.valor_medido
            resp.observacion = upd.observacion.strip() if upd.observacion else None

            # Verificar rango térmico/técnico
            item = resp.plantilla_item
            fuera = False
            if upd.valor_medido is not None and item is not None:
                if item.rango_min is not None and upd.valor_medido < item.rango_min:
                    fuera = True
                if item.rango_max is not None and upd.valor_medido > item.rango_max:
                    fuera = True
            resp.fuera_de_rango = fuera
            if fuera and resp.estado == "ok":
                resp.estado = "falla"

            if upd.crear_incidencia and resp.estado == "falla":
                self._crear_incidencia_para_respuesta(aud, resp, actor)

        if payload.observaciones_generales is not None:
            aud.observaciones_generales = payload.observaciones_generales.strip() or None
        aud.responsable_id = actor.id
        aud.responsable_nombre = actor.nombre
        self._recalcular_score(aud)
        self.db.commit()

        refreshed = self._load_auditoria(auditoria_id)
        assert refreshed is not None
        return self._to_detalle_out(refreshed)

    def completar_auditoria(
        self,
        auditoria_id: int,
        payload: CompletarAuditoriaRequest,
        *,
        actor: Empleado,
    ) -> ChecklistAuditoriaDetalleOut:
        aud = self._load_auditoria(auditoria_id)
        if aud is None:
            raise ValueError(f"Auditoría #{auditoria_id} no encontrada.")

        if payload.observaciones_generales is not None:
            aud.observaciones_generales = payload.observaciones_generales.strip() or None

        if payload.auto_crear_incidencias_criticas:
            for resp in aud.respuestas:
                if (
                    resp.estado == "falla"
                    and resp.plantilla_item is not None
                    and resp.plantilla_item.es_critico
                    and resp.incidencia_generada_id is None
                ):
                    self._crear_incidencia_para_respuesta(aud, resp, actor)

        aud.responsable_id = actor.id
        aud.responsable_nombre = actor.nombre
        aud.completado_at = datetime.now(timezone.utc)
        self._recalcular_score(aud)
        aud.estado = "con_hallazgos" if aud.items_falla > 0 else "completado"
        self.db.commit()

        refreshed = self._load_auditoria(auditoria_id)
        assert refreshed is not None
        return self._to_detalle_out(refreshed)

    def _default_dates(self, fecha_desde: date | None, fecha_hasta: date | None) -> tuple[date, date]:
        hoy = _hoy_ve()
        f_hasta = fecha_hasta or hoy
        f_desde = fecha_desde or (f_hasta - timedelta(days=13))
        if f_desde > f_hasta:
            f_desde, f_hasta = f_hasta, f_desde
        return f_desde, f_hasta

    def listar_auditorias(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_turno: TipoTurnoChecklist | None = None,
        estado: str | None = None,
        limit: int = 120,
    ) -> list[ChecklistAuditoriaResumenOut]:
        self.ensure_plantilla_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)
        stmt = (
            select(ChecklistAuditoria)
            .options(joinedload(ChecklistAuditoria.cine))
            .where(
                ChecklistAuditoria.fecha_operativa >= f_desde,
                ChecklistAuditoria.fecha_operativa <= f_hasta,
            )
        )
        if cine_id is not None:
            stmt = stmt.where(ChecklistAuditoria.cine_id == cine_id)
        if tipo_turno:
            stmt = stmt.where(ChecklistAuditoria.tipo_turno == tipo_turno)
        if estado:
            stmt = stmt.where(ChecklistAuditoria.estado == estado)
        stmt = stmt.order_by(
            ChecklistAuditoria.fecha_operativa.desc(),
            ChecklistAuditoria.id.desc(),
        ).limit(limit)

        rows = list(self.db.execute(stmt).scalars().all())
        return [self._to_resumen_out(r) for r in rows]

    def obtener_resumen(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_turno: TipoTurnoChecklist | None = None,
    ) -> ChecklistDashboardResumenOut:
        self.ensure_plantilla_seeded()
        f_desde, f_hasta = self._default_dates(fecha_desde, fecha_hasta)

        sedes_q = select(Cine).where(Cine.activo.is_(True)).order_by(Cine.nombre.asc())
        if cine_id is not None:
            sedes_q = sedes_q.where(Cine.id == cine_id)
        sedes = list(self.db.execute(sedes_q).scalars().all())

        aud_stmt = (
            select(ChecklistAuditoria)
            .options(
                joinedload(ChecklistAuditoria.cine),
                joinedload(ChecklistAuditoria.respuestas).joinedload(ChecklistRespuesta.plantilla_item),
            )
            .where(
                and_(
                    ChecklistAuditoria.fecha_operativa >= f_desde,
                    ChecklistAuditoria.fecha_operativa <= f_hasta,
                )
            )
            .order_by(ChecklistAuditoria.fecha_operativa.desc(), ChecklistAuditoria.id.desc())
        )
        if cine_id is not None:
            aud_stmt = aud_stmt.where(ChecklistAuditoria.cine_id == cine_id)
        if tipo_turno:
            aud_stmt = aud_stmt.where(ChecklistAuditoria.tipo_turno == tipo_turno)

        auditorias = list(self.db.execute(aud_stmt).unique().scalars().all())

        # Agregados globales
        total_aud = len(auditorias)
        completadas = sum(1 for a in auditorias if a.estado == "completado")
        con_hallazgos = sum(1 for a in auditorias if a.estado == "con_hallazgos")
        criticos_tot = sum(a.items_criticos_falla for a in auditorias)
        score_global = (
            _d2(sum(Decimal(a.score_cumplimiento) for a in auditorias) / Decimal(total_aud))
            if total_aud > 0
            else Decimal("0.00")
        )

        # Por sede
        by_cine: dict[int, list[ChecklistAuditoria]] = {s.id: [] for s in sedes}
        for a in auditorias:
            by_cine.setdefault(a.cine_id, []).append(a)

        ranking: list[ChecklistSedeRankingItem] = []
        for s in sedes:
            lst = by_cine.get(s.id, [])
            n = len(lst)
            avg_s = _d2(sum(Decimal(x.score_cumplimiento) for x in lst) / Decimal(n)) if n > 0 else Decimal("0.00")
            ranking.append(
                ChecklistSedeRankingItem(
                    cine_id=s.id,
                    sede_nombre=s.nombre,
                    ciudad=s.ciudad,
                    auditorias_totales=n,
                    aperturas_ok=sum(1 for x in lst if x.tipo_turno == "apertura" and x.estado != "en_progreso"),
                    cierres_ok=sum(1 for x in lst if x.tipo_turno == "cierre" and x.estado != "en_progreso"),
                    score_promedio=avg_s,
                    hallazgos_totales=sum(x.items_falla for x in lst),
                    hallazgos_criticos=sum(x.items_criticos_falla for x in lst),
                    ultimo_registro=max((x.fecha_operativa for x in lst), default=None),
                )
            )
        ranking.sort(key=lambda r: (-float(r.score_promedio), -r.auditorias_totales, r.sede_nombre))

        # Por área + hallazgos recientes
        area_acc: dict[str, dict[str, int]] = {
            k: {"total": 0, "ok": 0, "falla": 0} for k in AREA_LABELS
        }
        hallazgos: list[ChecklistHallazgoRecienteItem] = []
        incidencias_gen = 0

        for a in auditorias:
            for r in a.respuestas:
                if r.plantilla_item is None or r.estado == "na":
                    continue
                ar = r.plantilla_item.area
                if ar not in area_acc:
                    area_acc[ar] = {"total": 0, "ok": 0, "falla": 0}
                if r.estado in ("ok", "falla"):
                    area_acc[ar]["total"] += 1
                    if r.estado == "ok":
                        area_acc[ar]["ok"] += 1
                    else:
                        area_acc[ar]["falla"] += 1
                if r.incidencia_generada_id is not None:
                    incidencias_gen += 1
                if r.estado == "falla":
                    hallazgos.append(
                        ChecklistHallazgoRecienteItem(
                            auditoria_id=a.id,
                            fecha_operativa=a.fecha_operativa,
                            tipo_turno=a.tipo_turno,
                            sede_nombre=a.cine.nombre if a.cine else f"Sede #{a.cine_id}",
                            ciudad=a.cine.ciudad if a.cine else "",
                            area_label=AREA_LABELS.get(ar, ar),
                            item_codigo=r.plantilla_item.codigo,
                            item_titulo=r.plantilla_item.titulo,
                            es_critico=r.plantilla_item.es_critico,
                            valor_medido=r.valor_medido,
                            unidad_medida=r.plantilla_item.unidad_medida,
                            observacion=r.observacion,
                            incidencia_generada_id=r.incidencia_generada_id,
                        )
                    )

        por_area = [
            ChecklistAreaScoreItem(
                area=k,
                area_label=AREA_LABELS.get(k, k),
                total_checks=v["total"],
                checks_ok=v["ok"],
                checks_falla=v["falla"],
                cumplimiento_pct=_d2((Decimal(v["ok"]) / Decimal(v["total"])) * Decimal("100"))
                if v["total"] > 0
                else Decimal("100.00"),
            )
            for k, v in area_acc.items()
        ]
        por_area.sort(key=lambda x: float(x.cumplimiento_pct))

        sedes_evaluadas = sum(1 for r in ranking if r.auditorias_totales > 0)
        sedes_alto = sum(1 for r in ranking if r.auditorias_totales > 0 and r.score_promedio >= Decimal("95.00"))

        return ChecklistDashboardResumenOut(
            fecha_desde=f_desde,
            fecha_hasta=f_hasta,
            score_global_pct=score_global,
            auditorias_totales=total_aud,
            auditorias_completadas=completadas,
            auditorias_con_hallazgos=con_hallazgos,
            hallazgos_criticos_totales=criticos_tot,
            incidencias_auto_generadas=incidencias_gen,
            sedes_evaluadas=sedes_evaluadas,
            sedes_totales=len(sedes),
            sedes_cumplimiento_alto=sedes_alto,
            ranking_sedes=ranking,
            por_area=por_area,
            hallazgos_recientes=hallazgos[:40],
        )

    @staticmethod
    def _build_area_bars_drawing(areas: list[ChecklistAreaScoreItem], width: float, *, expanded: bool = False) -> Drawing:
        row_h = 34.0 if expanded else 18.0
        h = max(220.0 if expanded else 96.0, (24.0 if expanded else 18.0) + len(areas) * row_h)
        d = Drawing(width, h)
        c_bg = colors.HexColor("#FBFCFC")
        c_border = colors.HexColor("#D0D5DD")
        c_primary = colors.HexColor("#C00A25")
        c_success = colors.HexColor("#15803D")
        c_warn = colors.HexColor("#B45309")
        c_head = colors.HexColor("#0F172A")
        c_muted = colors.HexColor("#475569")

        d.add(Rect(0, 0, width, h, fillColor=c_bg, strokeColor=c_border, strokeWidth=0.6, rx=4, ry=4))
        pad = 14.0 if expanded else 12.0
        label_w = min(176.0, width * 0.24)
        val_w = min(108.0, width * 0.16)
        bar_w = max(80.0, width - 2 * pad - label_w - val_w)
        bar_h = 12.0 if expanded else 7.5
        y = h - (24.0 if expanded else 16.0)

        for item in areas:
            pct = float(item.cumplimiento_pct)
            fill = c_success if pct >= 95 else (c_warn if pct >= 85 else c_primary)
            d.add(String(pad, y, item.area_label[:30], fontName="Helvetica-Bold", fontSize=8.4 if expanded else 7.6, fillColor=c_head))
            bx = pad + label_w
            d.add(Rect(bx, y - 2, bar_w, bar_h, fillColor=colors.HexColor("#E2E8F0"), strokeColor=None, rx=2.5, ry=2.5))
            fw = max(2.0, bar_w * (pct / 100.0))
            d.add(Rect(bx, y - 2, fw, bar_h, fillColor=fill, strokeColor=None, rx=2.5, ry=2.5))
            d.add(
                String(
                    width - pad,
                    y,
                    f"{pct:.1f}% ({item.checks_falla} fallas)",
                    fontName="Helvetica-Bold",
                    fontSize=8.0 if expanded else 7.3,
                    fillColor=fill if item.checks_falla > 0 else c_muted,
                    textAnchor="end",
                )
            )
            y -= row_h
        return d

    def exportar_pdf(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_turno: TipoTurnoChecklist | None = None,
        actor: Empleado | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            tipo_turno=tipo_turno,
        )
        sede_lbl = "Todas las sedes (Circuito)"
        if cine_id is not None:
            c = self.db.get(Cine, cine_id)
            if c is not None:
                sede_lbl = f"{c.nombre} ({c.ciudad})"
        turno_lbl = (
            "Solo Apertura (10:30 AM)"
            if tipo_turno == "apertura"
            else "Solo Cierre (11:00 PM)"
            if tipo_turno == "cierre"
            else "Apertura y Cierre"
        )
        autor = actor.nombre if actor else "Sistema Cines Unidos"

        pdf = CinesPdfBuilder(
            title="Reporte de Auditoría Operativa — Checklist de Sedes",
            subtitle="Cumplimiento diario de Apertura y Cierre, cadena de frío, proyección, salas y hallazgos críticos",
            filtros=f"Periodo {res.fecha_desde.strftime('%d/%m/%Y')} al {res.fecha_hasta.strftime('%d/%m/%Y')} · {sede_lbl} · {turno_lbl}",
            autor=autor,
            is_landscape=True,
        )

        pdf.add_kpis(
            [
                (
                    "Score Global de Cumplimiento",
                    f"{float(res.score_global_pct):.1f}%",
                    f"{res.sedes_cumplimiento_alto}/{res.sedes_evaluadas} sedes >= 95%",
                    "success" if res.score_global_pct >= Decimal("95") else "primary",
                ),
                (
                    "Auditorías Ejecutadas",
                    f"{res.auditorias_totales}",
                    f"{res.auditorias_completadas} sin fallas · {res.auditorias_con_hallazgos} con hallazgos",
                    "secondary",
                ),
                (
                    "Hallazgos Críticos",
                    f"{res.hallazgos_criticos_totales}",
                    f"{res.incidencias_auto_generadas} incidencia(s) vinculadas en CMMS",
                    "warning" if res.hallazgos_criticos_totales > 0 else "success",
                ),
                (
                    "Cobertura de Red",
                    f"{res.sedes_evaluadas}/{res.sedes_totales}",
                    f"Sedes auditadas en el periodo ({turno_lbl})",
                    "primary",
                ),
            ]
        )

        multi_sede = len(res.ranking_sedes) > 8
        pdf.add_section_title("Cumplimiento por Área Operativa")
        pdf.elements.append(self._build_area_bars_drawing(res.por_area, pdf.content_width, expanded=multi_sede))
        pdf.elements.append(Spacer(1, 8))

        if multi_sede:
            worst = res.por_area[0] if res.por_area else None
            best = res.por_area[-1] if res.por_area else None
            pdf.add_callout(
                "Síntesis de Auditoría del Circuito",
                (
                    f"Score promedio global: {float(res.score_global_pct):.1f}% en {res.auditorias_totales} auditorías ({res.sedes_cumplimiento_alto}/{res.sedes_evaluadas} complejos >= 95%). "
                    + (f"Área con mayor oportunidad de mejora: {worst.area_label} ({float(worst.cumplimiento_pct):.1f}%, {worst.checks_falla} fallas). " if worst else "")
                    + (f"Área líder: {best.area_label} ({float(best.cumplimiento_pct):.1f}%)." if best else "")
                ),
                tone="primary" if res.hallazgos_criticos_totales > 0 else "success",
            )
            # Ranking completo de las 20 sedes en página nueva completa (sin partirse a mitad de hoja)
            pdf.elements.append(PageBreak())

        complejo_lbl = "1 complejo" if len(res.ranking_sedes) == 1 else f"{len(res.ranking_sedes)} complejos"
        pdf.add_section_title(f"Ranking de Cumplimiento por Sede ({complejo_lbl})")
        rows_sedes = [
            [
                r.sede_nombre,
                r.ciudad,
                str(r.auditorias_totales),
                str(r.aperturas_ok),
                str(r.cierres_ok),
                f"{float(r.score_promedio):.1f}%",
                str(r.hallazgos_totales),
                str(r.hallazgos_criticos),
                r.ultimo_registro.strftime("%d/%m/%Y") if r.ultimo_registro else "Sin dato",
            ]
            for r in res.ranking_sedes
        ]
        pdf.add_table(
            ["Sede", "Ciudad", "Auditorías", "Aperturas", "Cierres", "Score %", "Hallazgos", "Críticos", "Últ. Auditoría"],
            rows_sedes or [["Sin sedes evaluadas", "—", "0", "0", "0", "0.0%", "0", "0", "—"]],
            width_ratios=[1.8, 1.1, 0.75, 0.75, 0.7, 0.8, 0.75, 0.7, 0.95],
            aligns=["left", "left", "right", "right", "right", "right", "right", "right", "center"],
        )

        # Hallazgos: en 1 sede sin fallas fluye en Página 1; con hallazgos en multi-sede inicia limpio en hoja completa
        if not res.hallazgos_recientes:
            pdf.add_smart_page_break(26)
            pdf.add_section_title("Detalle de Hallazgos y Fallas Detectadas (0)")
            pdf.add_callout(
                "100% cumplimiento operativo en el periodo",
                f"No se registraron fallas ni hallazgos críticos en {sede_lbl} para los filtros aplicados ({turno_lbl}).",
                tone="success",
            )
        else:
            if multi_sede or len(res.hallazgos_recientes) > 5:
                pdf.elements.append(PageBreak())
            else:
                pdf.add_smart_page_break(48)
            pdf.add_section_title(f"Detalle de Hallazgos y Fallas Detectadas ({len(res.hallazgos_recientes)})")
            rows_hall = [
                [
                    h.fecha_operativa.strftime("%d/%m/%Y"),
                    "Apertura" if h.tipo_turno == "apertura" else "Cierre",
                    f"{h.sede_nombre} ({h.ciudad})",
                    h.area_label,
                    f"{h.item_codigo} · {h.item_titulo}" + (" [CRÍTICO]" if h.es_critico else ""),
                    f"{h.valor_medido} {h.unidad_medida or ''}".strip() if h.valor_medido is not None else "—",
                    h.observacion or "Sin observación adicional",
                    f"#{h.incidencia_generada_id}" if h.incidencia_generada_id else "—",
                ]
                for h in res.hallazgos_recientes
            ]
            pdf.add_table(
                ["Fecha", "Turno", "Sede", "Área", "Ítem Auditado", "Lectura", "Observación", "Ticket"],
                rows_hall,
                width_ratios=[0.85, 0.7, 1.5, 1.2, 2.0, 0.75, 2.0, 0.65],
                aligns=["center", "center", "left", "left", "left", "right", "left", "center"],
            )

        filename = f"Checklist_Operativo_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.pdf"
        return pdf.to_bytes(), "application/pdf", filename

    def exportar_excel(
        self,
        *,
        fecha_desde: date | None = None,
        fecha_hasta: date | None = None,
        cine_id: int | None = None,
        tipo_turno: TipoTurnoChecklist | None = None,
    ) -> tuple[bytes, str, str]:
        res = self.obtener_resumen(
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            cine_id=cine_id,
            tipo_turno=tipo_turno,
        )
        auds = self.listar_auditorias(
            fecha_desde=res.fecha_desde,
            fecha_hasta=res.fecha_hasta,
            cine_id=cine_id,
            tipo_turno=tipo_turno,
            limit=500,
        )

        wb = Workbook()
        header_fill = PatternFill(start_color="4A1520", end_color="4A1520", fill_type="solid")
        header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin_side = Side(style="thin", color="D0D5DD")
        border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

        def _style_sheet(ws: Any, headers: list[str], rows: list[list[Any]], widths: list[int]) -> None:
            ws.append(headers)
            for col_idx in range(1, len(headers) + 1):
                cell = ws.cell(row=1, column=col_idx)
                cell.fill = header_fill
                cell.font = header_font
                cell.alignment = Alignment(horizontal="center", vertical="center")
                cell.border = border
            for row in rows:
                ws.append(row)
                r_idx = ws.max_row
                for col_idx in range(1, len(headers) + 1):
                    c = ws.cell(row=r_idx, column=col_idx)
                    c.border = border
                    c.alignment = Alignment(vertical="center")
            for idx, w in enumerate(widths, start=1):
                ws.column_dimensions[chr(64 + idx)].width = w
            ws.freeze_panes = "A2"

        ws1 = wb.active
        ws1.title = "Resumen Sedes"
        _style_sheet(
            ws1,
            ["Sede", "Ciudad", "Auditorías", "Aperturas", "Cierres", "Score (%)", "Hallazgos", "Críticos", "Último Registro"],
            [
                [
                    r.sede_nombre,
                    r.ciudad,
                    r.auditorias_totales,
                    r.aperturas_ok,
                    r.cierres_ok,
                    float(r.score_promedio),
                    r.hallazgos_totales,
                    r.hallazgos_criticos,
                    r.ultimo_registro.strftime("%d/%m/%Y") if r.ultimo_registro else "",
                ]
                for r in res.ranking_sedes
            ],
            [24, 16, 12, 12, 12, 12, 12, 12, 16],
        )

        ws2 = wb.create_sheet("Auditorías")
        _style_sheet(
            ws2,
            ["ID", "Fecha", "Sede", "Ciudad", "Turno", "Estado", "Responsable", "Score (%)", "OK", "Fallas", "Críticos", "Observaciones"],
            [
                [
                    a.id,
                    a.fecha_operativa.strftime("%d/%m/%Y"),
                    a.sede_nombre,
                    a.ciudad,
                    "Apertura" if a.tipo_turno == "apertura" else "Cierre",
                    a.estado,
                    a.responsable_nombre or "",
                    float(a.score_cumplimiento),
                    a.items_ok,
                    a.items_falla,
                    a.items_criticos_falla,
                    a.observaciones_generales or "",
                ]
                for a in auds
            ],
            [8, 13, 24, 15, 12, 15, 22, 12, 8, 9, 10, 36],
        )

        ws3 = wb.create_sheet("Hallazgos y Fallas")
        _style_sheet(
            ws3,
            ["Fecha", "Turno", "Sede", "Área", "Código", "Ítem", "Crítico", "Lectura", "Observación", "Ticket CMMS"],
            [
                [
                    h.fecha_operativa.strftime("%d/%m/%Y"),
                    "Apertura" if h.tipo_turno == "apertura" else "Cierre",
                    f"{h.sede_nombre} ({h.ciudad})",
                    h.area_label,
                    h.item_codigo,
                    h.item_titulo,
                    "SÍ" if h.es_critico else "NO",
                    f"{h.valor_medido} {h.unidad_medida or ''}".strip() if h.valor_medido is not None else "",
                    h.observacion or "",
                    f"#{h.incidencia_generada_id}" if h.incidencia_generada_id else "",
                ]
                for h in res.hallazgos_recientes
            ],
            [13, 11, 24, 24, 12, 32, 9, 12, 36, 13],
        )

        buf = BytesIO()
        wb.save(buf)
        filename = f"Checklist_Operativo_{res.fecha_desde.strftime('%Y%m%d')}_{res.fecha_hasta.strftime('%Y%m%d')}.xlsx"
        return (
            buf.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            filename,
        )
