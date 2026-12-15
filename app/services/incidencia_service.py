from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import EstadoOrdenTrabajo, RolEmpleado, TipoActivo
from app.models.mantenimiento import Activo
from app.models.operaciones import Incidencia, IncidenciaEstado
from app.models.personal import Empleado
from app.repositories.incidencia_repository import IncidenciaRepository
from app.schemas.common import PaginatedResponse
from app.schemas.operaciones import (
    EquipoAfectadoItem,
    IncidenciaBitacoraCreate,
    IncidenciaBitacoraRead,
    IncidenciaCreate,
    IncidenciaDetalleRead,
    IncidenciaEstadoCreate,
    IncidenciaEstadoRead,
    IncidenciaEstadoUpdate,
    IncidenciaRead,
    IncidenciaUpdate,
)
from app.services.incidencia_export import generar_excel_incidencias, generar_pdf_incidencias

FALLBACK_ESTADO_LABEL: dict[str, tuple[str, str, bool]] = {
    "abierta": ("Abierta", "danger", False),
    "en_proceso": ("En diagnóstico", "warning", False),
    "en_mantenimiento": ("En mantenimiento / Taller", "secondary", False),
    "espera_repuesto": ("En espera de repuesto", "amber", False),
    "cerrada": ("Cerrada", "success", True),
}

PRIORIDAD_LABEL_ES: dict[str, str] = {
    "baja": "Baja",
    "media": "Media",
    "alta": "Alta",
}

TECHNICAL_KEYWORDS: dict[TipoActivo, tuple[str, ...]] = {
    TipoActivo.PROYECTOR: ("proyector", "proyección", "proyeccion", "lámpara", "lampara", "lente"),
    TipoActivo.SONIDO: ("sonido", "audio", "dolby", "altavoz", "corneta", "parlante"),
    TipoActivo.REFRIGERACION: (
        "refrigeracion",
        "refrigeración",
        "aire acondicionado",
        "climatizacion",
        "climatización",
        "chiller",
        "hvac",
    ),
}


def _slugify_codigo(texto: str) -> str:
    norm = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", norm.strip().lower()).strip("_")
    return slug[:60] or "estado"


class IncidenciaService:
    """Capa de servicio con paridad 1:1 con Venelectronics: estatus configurables, equipos afectados, bitácora y exportación PDF/Excel."""

    def __init__(self, repository: IncidenciaRepository) -> None:
        self._repository = repository

    @classmethod
    def from_session(cls, db: Session) -> IncidenciaService:
        return cls(repository=IncidenciaRepository(db))

    @staticmethod
    def _infer_tipo_activo(texto_fuente: str) -> TipoActivo | None:
        texto = texto_fuente.lower()
        for tipo, keywords in TECHNICAL_KEYWORDS.items():
            if any(kw in texto for kw in keywords):
                return tipo
        return None

    @staticmethod
    def _derive_asunto(asunto: str | None, descripcion: str) -> str:
        clean = (asunto or "").strip()
        if clean:
            return clean[:180]
        first_line = descripcion.strip().splitlines()[0].strip()
        if len(first_line) > 100:
            return f"{first_line[:97]}..."
        return first_line or "Incidencia operativa"

    def _estados_map(self) -> dict[str, IncidenciaEstado]:
        estados = self._repository.list_estados(include_inactive=True)
        return {e.codigo: e for e in estados}

    @staticmethod
    def _resolve_estado_meta(
        codigo: str,
        estados_map: dict[str, IncidenciaEstado],
    ) -> tuple[str, str, bool]:
        obj = estados_map.get(codigo)
        if obj is not None:
            return obj.nombre, obj.color, bool(obj.es_cierre)
        return FALLBACK_ESTADO_LABEL.get(codigo, (codigo.replace("_", " ").capitalize(), "secondary", codigo == "cerrada"))

    def _base_read_fields(
        self,
        incidencia: Incidencia,
        estados_map: dict[str, IncidenciaEstado],
        *,
        orden_de_trabajo_id: int | None = None,
    ) -> dict:
        orden = incidencia.ordenes_de_trabajo[0] if incidencia.ordenes_de_trabajo else None
        linked_order_id = orden_de_trabajo_id if orden_de_trabajo_id is not None else (orden.id if orden else None)
        orden_estado = orden.estado.value if orden is not None else None
        activo = orden.activo if orden is not None else None
        sala = incidencia.sala
        cine = sala.cine if sala is not None else None
        reporta = incidencia.empleado_reporta
        responsable = incidencia.responsable

        est_nombre, est_color, est_cierre = self._resolve_estado_meta(incidencia.estado, estados_map)
        equipos_raw = incidencia.equipos_afectados if isinstance(incidencia.equipos_afectados, list) else []
        equipos = [EquipoAfectadoItem.model_validate(eq) for eq in equipos_raw]

        return {
            "id": incidencia.id,
            "sala_id": incidencia.sala_id,
            "empleado_reporta_id": incidencia.empleado_reporta_id,
            "asunto": incidencia.asunto or self._derive_asunto(None, incidencia.descripcion),
            "prioridad": (incidencia.prioridad or "media").lower(),
            "responsable_id": incidencia.responsable_id,
            "responsable_nombre": incidencia.responsable_nombre or (responsable.nombre if responsable else None),
            "descripcion": incidencia.descripcion,
            "estado": incidencia.estado,
            "estado_nombre": est_nombre,
            "estado_color": est_color,
            "estado_es_cierre": est_cierre,
            "equipos_afectados": equipos,
            "created_at": incidencia.created_at,
            "orden_de_trabajo_id": linked_order_id,
            "orden_de_trabajo_estado": orden_estado,
            "activo_tipo": activo.tipo.value if activo is not None else None,
            "activo_modelo": activo.modelo if activo is not None else None,
            "sala_nombre": sala.nombre if sala else None,
            "sede_id": cine.id if cine else None,
            "sede_nombre": cine.nombre if cine else None,
            "sede_ciudad": cine.ciudad if cine else None,
            "empleado_reporta_nombre": reporta.nombre if reporta else None,
            "total_eventos": len(incidencia.bitacora) if incidencia.bitacora else 0,
        }

    def _to_read_schema(
        self,
        incidencia: Incidencia,
        estados_map: dict[str, IncidenciaEstado] | None = None,
        *,
        orden_de_trabajo_id: int | None = None,
    ) -> IncidenciaRead:
        emap = estados_map if estados_map is not None else self._estados_map()
        return IncidenciaRead(**self._base_read_fields(incidencia, emap, orden_de_trabajo_id=orden_de_trabajo_id))

    def _to_detail_schema(
        self,
        incidencia: Incidencia,
        estados_map: dict[str, IncidenciaEstado] | None = None,
    ) -> IncidenciaDetalleRead:
        emap = estados_map if estados_map is not None else self._estados_map()
        fields = self._base_read_fields(incidencia, emap)
        eventos = [IncidenciaBitacoraRead.model_validate(item) for item in (incidencia.bitacora or [])]
        return IncidenciaDetalleRead(**fields, bitacora=eventos)

    # --- Gestión de estatus configurables ---

    def listar_estados(self, *, include_inactive: bool = False) -> list[IncidenciaEstadoRead]:
        estados = self._repository.list_estados(include_inactive=include_inactive)
        return [IncidenciaEstadoRead.model_validate(e) for e in estados]

    def crear_estado(self, payload: IncidenciaEstadoCreate, *, actor: Empleado) -> IncidenciaEstadoRead:
        if actor.rol != RolEmpleado.GERENTE:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un Gerente puede crear estatus de incidencias.",
            )
        codigo = _slugify_codigo(payload.codigo or payload.nombre)
        if self._repository.get_estado_by_codigo(codigo) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Ya existe un estatus con el código '{codigo}'.",
            )
        creado = self._repository.create_estado(
            codigo=codigo,
            nombre=payload.nombre.strip(),
            color=payload.color.strip().lower(),
            es_cierre=payload.es_cierre,
            orden=payload.orden,
        )
        return IncidenciaEstadoRead.model_validate(creado)

    def actualizar_estado_config(
        self,
        estado_id: int,
        payload: IncidenciaEstadoUpdate,
        *,
        actor: Empleado,
    ) -> IncidenciaEstadoRead:
        if actor.rol != RolEmpleado.GERENTE:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un Gerente puede modificar estatus de incidencias.",
            )
        estado_obj = self._repository.get_estado_by_id(estado_id)
        if estado_obj is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Estatus {estado_id} no encontrado.",
            )
        actualizado = self._repository.update_estado_config(
            estado_obj,
            nombre=payload.nombre.strip() if payload.nombre is not None else None,
            color=payload.color.strip().lower() if payload.color is not None else None,
            es_cierre=payload.es_cierre,
            orden=payload.orden,
            activo=payload.activo,
        )
        return IncidenciaEstadoRead.model_validate(actualizado)

    # --- Incidencias ---

    def _resolve_activo_tecnico(self, payload: IncidenciaCreate) -> Activo | None:
        if payload.activo_id is not None:
            activo = self._repository.get_activo_by_id(payload.activo_id)
            if activo is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Activo {payload.activo_id} no encontrado.",
                )
            if activo.sala_id != payload.sala_id:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"El activo {payload.activo_id} no pertenece a la sala {payload.sala_id}.",
                )
            return activo

        # Si el usuario seleccionó uno o más equipos afectados reales de la sala, vincular el primero a la OT
        for eq in payload.equipos_afectados:
            if eq.activo_id is not None:
                activo = self._repository.get_activo_by_id(eq.activo_id)
                if activo is not None and activo.sala_id == payload.sala_id:
                    return activo

        texto_combinado = f"{payload.asunto or ''} {payload.descripcion}"
        tipo_detectado = payload.tipo_activo or self._infer_tipo_activo(texto_combinado)
        if tipo_detectado is None:
            return None

        activo = self._repository.get_activo_by_sala_and_tipo(payload.sala_id, tipo_detectado)
        if activo is None and payload.tipo_activo is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"No existe un activo de tipo '{tipo_detectado.value}' registrado en la sala "
                    f"{payload.sala_id} para generar la orden de trabajo automática."
                ),
            )
        return activo

    def reportar_incidencia(self, payload: IncidenciaCreate) -> IncidenciaRead:
        """Registra una incidencia completa con estatus configurable, equipos afectados y bitácora."""
        sala = self._repository.get_sala(payload.sala_id)
        if sala is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sala {payload.sala_id} no encontrada.",
            )

        empleado = self._repository.get_empleado(payload.empleado_reporta_id)
        if empleado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Empleado {payload.empleado_reporta_id} no encontrado.",
            )
        if not empleado.activo:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"El empleado {payload.empleado_reporta_id} no está activo.",
            )

        responsable: Empleado | None = None
        if payload.responsable_id is not None:
            responsable = self._repository.get_empleado(payload.responsable_id)
            if responsable is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Responsable {payload.responsable_id} no encontrado.",
                )

        emap = self._estados_map()
        estado_inicial = (payload.estado or "abierta").strip().lower()
        if emap and estado_inicial not in emap:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Estatus '{estado_inicial}' no existe en el catálogo de estatus.",
            )

        activo_tecnico = self._resolve_activo_tecnico(payload)
        asunto_limpio = self._derive_asunto(payload.asunto, payload.descripcion)
        prioridad_limpia = payload.prioridad.lower()
        equipos_dicts = [eq.model_dump() for eq in payload.equipos_afectados]

        incidencia = self._repository.create(
            sala_id=payload.sala_id,
            empleado_reporta_id=payload.empleado_reporta_id,
            asunto=asunto_limpio,
            prioridad=prioridad_limpia,
            responsable_id=responsable.id if responsable else None,
            responsable_nombre=responsable.nombre if responsable else None,
            descripcion=payload.descripcion.strip(),
            estado=estado_inicial,
            equipos_afectados=equipos_dicts,
            commit=False,
        )

        est_nombre, _, _ = self._resolve_estado_meta(estado_inicial, emap)
        self._repository.add_bitacora(
            incidencia_id=incidencia.id,
            autor_id=empleado.id,
            autor_nombre=empleado.nombre,
            autor_rol=empleado.rol.value,
            tipo_evento="creacion",
            estado_anterior=None,
            estado_nuevo=estado_inicial,
            mensaje=(
                f"Caso abierto en estatus «{est_nombre}» (Prioridad "
                f"{PRIORIDAD_LABEL_ES.get(prioridad_limpia, prioridad_limpia)}): {payload.descripcion.strip()}"
            ),
            commit=False,
        )

        if equipos_dicts:
            resumen_eq = ", ".join(
                f"{e['tipo']} ({e['modelo']})" + (f" · Ref: {e['serial_nota']}" if e.get("serial_nota") else "")
                for e in equipos_dicts
            )
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=empleado.id,
                autor_nombre=empleado.nombre,
                autor_rol=empleado.rol.value,
                tipo_evento="equipos",
                estado_anterior=estado_inicial,
                estado_nuevo=estado_inicial,
                mensaje=f"Equipos de sala vinculados al reporte ({len(equipos_dicts)}): {resumen_eq}.",
                commit=False,
            )

        if responsable is not None:
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=empleado.id,
                autor_nombre=empleado.nombre,
                autor_rol=empleado.rol.value,
                tipo_evento="asignacion",
                estado_anterior=estado_inicial,
                estado_nuevo=estado_inicial,
                mensaje=f"Responsable asignado al abrir el caso: {responsable.nombre}.",
                commit=False,
            )

        orden_id: int | None = None
        if activo_tecnico is not None:
            orden = self._repository.create_orden_de_trabajo(
                activo_id=activo_tecnico.id,
                incidencia_id=incidencia.id,
                descripcion=(
                    f"[Auto-Mantenimiento] Incidencia #{incidencia.id} "
                    f"({activo_tecnico.tipo.value}): {asunto_limpio} — {incidencia.descripcion}"
                ),
                fecha_programada=datetime.now(timezone.utc),
                estado=EstadoOrdenTrabajo.PENDIENTE,
                commit=False,
            )
            orden_id = orden.id
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=None,
                autor_nombre="Sistema Cines Unidos",
                autor_rol="sistema",
                tipo_evento="orden_creada",
                estado_anterior=estado_inicial,
                estado_nuevo=estado_inicial,
                mensaje=(
                    f"Se generó automáticamente la orden de mantenimiento #{orden.id} "
                    f"para el equipo {activo_tecnico.tipo.value} ({activo_tecnico.modelo})."
                ),
                commit=False,
            )

        self._repository.commit()
        reloaded = self._repository.get_by_id(incidencia.id) or incidencia
        return self._to_read_schema(reloaded, emap, orden_de_trabajo_id=orden_id)

    def obtener_incidencia(self, incidencia_id: int) -> IncidenciaDetalleRead:
        incidencia = self._repository.get_by_id(incidencia_id)
        if incidencia is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Incidencia {incidencia_id} no encontrada.",
            )
        return self._to_detail_schema(incidencia)

    def actualizar_incidencia(
        self,
        incidencia_id: int,
        payload: IncidenciaUpdate,
        *,
        actor: Empleado | None = None,
    ) -> IncidenciaDetalleRead:
        """Actualiza estatus configurable, prioridad, responsable o datos y registra cada acción en la bitácora."""
        incidencia = self._repository.get_by_id(incidencia_id)
        if incidencia is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Incidencia {incidencia_id} no encontrada.",
            )

        emap = self._estados_map()
        estado_previo = incidencia.estado
        nuevo_estado = payload.estado.strip().lower() if payload.estado else None
        if nuevo_estado is not None and emap and nuevo_estado not in emap:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Estatus '{nuevo_estado}' no existe en el catálogo configurado.",
            )

        prioridad_previa = (incidencia.prioridad or "media").lower()
        responsable_previo_id = incidencia.responsable_id
        responsable_previo_nombre = incidencia.responsable_nombre

        nuevo_responsable_id = responsable_previo_id
        nuevo_responsable_nombre = responsable_previo_nombre
        update_responsable = False

        if payload.quitar_responsable:
            nuevo_responsable_id = None
            nuevo_responsable_nombre = None
            update_responsable = True
        elif payload.responsable_id is not None:
            emp = self._repository.get_empleado(payload.responsable_id)
            if emp is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Responsable {payload.responsable_id} no encontrado.",
                )
            nuevo_responsable_id = emp.id
            nuevo_responsable_nombre = emp.nombre
            update_responsable = True

        # Auto-asignar al actor si se toma un caso sin responsable
        if (
            nuevo_estado is not None
            and nuevo_estado != "abierta"
            and not update_responsable
            and responsable_previo_id is None
            and actor is not None
        ):
            nuevo_responsable_id = actor.id
            nuevo_responsable_nombre = actor.nombre
            update_responsable = True

        self._repository.update_fields(
            incidencia,
            estado=nuevo_estado,
            prioridad=payload.prioridad.lower() if payload.prioridad else None,
            responsable_id=nuevo_responsable_id,
            responsable_nombre=nuevo_responsable_nombre,
            update_responsable=update_responsable,
            asunto=payload.asunto.strip() if payload.asunto else None,
            descripcion=payload.descripcion.strip() if payload.descripcion else None,
            commit=False,
        )

        autor_id = actor.id if actor else None
        autor_nombre = actor.nombre if actor else "Operador"
        autor_rol = actor.rol.value if actor else None
        nota_limpia = (payload.nota or "").strip()
        estado_actual = nuevo_estado or estado_previo

        if nuevo_estado is not None and nuevo_estado != estado_previo:
            prev_nombre, _, _ = self._resolve_estado_meta(estado_previo, emap)
            new_nombre, _, new_cierre = self._resolve_estado_meta(nuevo_estado, emap)
            if new_cierre:
                tipo_evento = "cierre"
                mensaje = (
                    nota_limpia
                    if nota_limpia
                    else f"Incidencia cerrada («{prev_nombre}» → «{new_nombre}»). La sala queda operativa."
                )
            else:
                tipo_evento = "cambio_estado"
                mensaje = (
                    nota_limpia
                    if nota_limpia
                    else f"Estatus actualizado: «{prev_nombre}» → «{new_nombre}»."
                )
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=autor_id,
                autor_nombre=autor_nombre,
                autor_rol=autor_rol,
                tipo_evento=tipo_evento,
                estado_anterior=estado_previo,
                estado_nuevo=nuevo_estado,
                mensaje=mensaje,
                commit=False,
            )

        if payload.prioridad is not None and payload.prioridad.lower() != prioridad_previa:
            p_old = PRIORIDAD_LABEL_ES.get(prioridad_previa, prioridad_previa)
            p_new = PRIORIDAD_LABEL_ES.get(payload.prioridad.lower(), payload.prioridad)
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=autor_id,
                autor_nombre=autor_nombre,
                autor_rol=autor_rol,
                tipo_evento="prioridad",
                estado_anterior=estado_actual,
                estado_nuevo=estado_actual,
                mensaje=f"Prioridad cambiada: {p_old} → {p_new}.",
                commit=False,
            )

        if update_responsable and nuevo_responsable_id != responsable_previo_id:
            if nuevo_responsable_nombre:
                msg_resp = (
                    f"Responsable reasignado: {responsable_previo_nombre or 'Sin asignar'} → {nuevo_responsable_nombre}."
                )
            else:
                msg_resp = f"Responsable removido (antes: {responsable_previo_nombre or 'Sin asignar'})."
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=autor_id,
                autor_nombre=autor_nombre,
                autor_rol=autor_rol,
                tipo_evento="asignacion",
                estado_anterior=estado_actual,
                estado_nuevo=estado_actual,
                mensaje=msg_resp,
                commit=False,
            )

        if nota_limpia and (nuevo_estado is None or nuevo_estado == estado_previo):
            self._repository.add_bitacora(
                incidencia_id=incidencia.id,
                autor_id=autor_id,
                autor_nombre=autor_nombre,
                autor_rol=autor_rol,
                tipo_evento="nota",
                estado_anterior=estado_actual,
                estado_nuevo=estado_actual,
                mensaje=nota_limpia,
                commit=False,
            )

        self._repository.commit()
        reloaded = self._repository.get_by_id(incidencia.id) or incidencia
        return self._to_detail_schema(reloaded, emap)

    def eliminar_incidencia(self, incidencia_id: int, *, actor: Empleado) -> None:
        if actor.rol != RolEmpleado.GERENTE:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un Gerente puede eliminar incidencias.",
            )
        incidencia = self._repository.get_by_id(incidencia_id)
        if incidencia is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Incidencia {incidencia_id} no encontrada.",
            )
        self._repository.delete_incidencia(incidencia)

    def agregar_nota_bitacora(
        self,
        incidencia_id: int,
        payload: IncidenciaBitacoraCreate,
        *,
        actor: Empleado,
    ) -> IncidenciaBitacoraRead:
        incidencia = self._repository.get_by_id(incidencia_id)
        if incidencia is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Incidencia {incidencia_id} no encontrada.",
            )

        entry = self._repository.add_bitacora(
            incidencia_id=incidencia.id,
            autor_id=actor.id,
            autor_nombre=actor.nombre,
            autor_rol=actor.rol.value,
            tipo_evento=payload.tipo_evento,
            estado_anterior=incidencia.estado,
            estado_nuevo=incidencia.estado,
            mensaje=payload.mensaje.strip(),
            commit=True,
        )
        return IncidenciaBitacoraRead.model_validate(entry)

    def listar_incidencias(
        self,
        *,
        cine_id: int | None = None,
        sala_id: int | None = None,
        estado: str | None = None,
        prioridad: str | None = None,
        q: str | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[IncidenciaRead]:
        if fecha_desde is not None and fecha_hasta is not None and fecha_hasta < fecha_desde:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="fecha_hasta debe ser mayor o igual a fecha_desde.",
            )

        emap = self._estados_map()
        incidencias, total = self._repository.list_with_filters(
            cine_id=cine_id,
            sala_id=sala_id,
            estado=estado,
            prioridad=prioridad,
            q=q,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[IncidenciaRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_read_schema(item, emap) for item in incidencias],
        )

    def exportar_incidencias(
        self,
        *,
        formato: str,
        cine_id: int | None = None,
        sala_id: int | None = None,
        estado: str | None = None,
        prioridad: str | None = None,
        q: str | None = None,
        fecha_desde: datetime | None = None,
        fecha_hasta: datetime | None = None,
    ) -> tuple[bytes, str, str]:
        fmt = formato.strip().lower()
        if fmt not in ("pdf", "excel", "xlsx"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Formato no soportado. Use 'pdf' o 'excel'.",
            )

        emap = self._estados_map()
        incidencias, _ = self._repository.list_with_filters(
            cine_id=cine_id,
            sala_id=sala_id,
            estado=estado,
            prioridad=prioridad,
            q=q,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            limit=1000,
            offset=0,
        )
        items = [self._to_read_schema(item, emap) for item in incidencias]

        partes: list[str] = []
        if cine_id:
            cine = self._repository.get_cine(cine_id)
            partes.append(f"Sede: {cine.nombre if cine else cine_id}")
        if estado:
            est_n, _, _ = self._resolve_estado_meta(estado.strip().lower(), emap)
            partes.append(f"Estatus: {est_n}")
        if prioridad:
            partes.append(f"Prioridad: {prioridad.capitalize()}")
        if q:
            partes.append(f"Búsqueda: '{q}'")
        if fecha_desde or fecha_hasta:
            d_txt = fecha_desde.strftime("%d/%m/%Y") if fecha_desde else "…"
            h_txt = fecha_hasta.strftime("%d/%m/%Y") if fecha_hasta else "…"
            partes.append(f"Periodo: {d_txt} a {h_txt}")
        filtros_resumen = " · ".join(partes) if partes else "Todos los registros"

        if fmt in ("excel", "xlsx"):
            content = generar_excel_incidencias(items, filtros_resumen=filtros_resumen)
            return (
                content,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "reporte_incidencias_cines_unidos.xlsx",
            )

        content = generar_pdf_incidencias(items, filtros_resumen=filtros_resumen)
        return (
            content,
            "application/pdf",
            "reporte_incidencias_cines_unidos.pdf",
        )

    def listar_por_sala(
        self,
        sala_id: int,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> PaginatedResponse[IncidenciaRead]:
        sala = self._repository.get_sala(sala_id)
        if sala is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sala {sala_id} no encontrada.",
            )

        emap = self._estados_map()
        incidencias, total = self._repository.list_by_sala(
            sala_id=sala_id,
            limit=limit,
            offset=offset,
        )
        return PaginatedResponse[IncidenciaRead](
            total=total,
            limit=limit,
            offset=offset,
            items=[self._to_read_schema(item, emap) for item in incidencias],
        )
