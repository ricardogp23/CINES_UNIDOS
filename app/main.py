from fastapi import FastAPI, Request

from app.api.v1.activos import router as activos_router
from app.api.v1.auditoria import router as auditoria_router
from app.api.v1.resumen import router as resumen_router
from app.api.v1.auth import router as auth_router
from app.api.v1.bcv import router as bcv_router
from app.api.v1.bitacora import router as bitacora_router
from app.api.v1.cartelera import router as cartelera_router
from app.api.v1.checklists import router as checklists_router
from app.api.v1.combos import router as combos_router
from app.api.v1.compras import router as compras_router
from app.api.v1.cron import router as cron_router
from app.api.v1.empleados import router as empleados_router
from app.api.v1.eventos import router as eventos_router
from app.api.v1.facturacion import router as facturacion_router
from app.api.v1.incidencias import router as incidencias_router
from app.api.v1.integracion_pos import router as integracion_pos_router
from app.api.v1.inventario_erp import router as inventario_erp_router
from app.api.v1.mermas import router as mermas_router
from app.api.v1.movimientos import router as movimientos_router
from app.api.v1.ordenes_trabajo import router as ordenes_trabajo_router
from app.api.v1.permisos import router as permisos_router
from app.api.v1.preventivo import router as preventivo_router
from app.api.v1.productos import router as productos_router
from app.api.v1.reclamos import router as reclamos_router
from app.api.v1.reportes import router as reportes_router
from app.api.v1.router import api_v1_router
from app.api.v1.sedes import router as sedes_router
from app.api.v1.turnos import router as turnos_router
from app.api.v1.usuarios import router as usuarios_router
from app.api.v1.vista import router as vista_router
from app.core.config import settings

app = FastAPI(
    title=settings.app_name,
    description=(
        "API de Gestión Interna — Cines Unidos. "
        "Módulos: Operaciones de Sala, Caramelería/Inventario, Personal/Turnos y Mantenimiento (CMMS)."
    ),
    version="0.6.0",
    debug=settings.debug,
)

app.include_router(auth_router, prefix=settings.api_v1_prefix)
app.include_router(bcv_router, prefix=settings.api_v1_prefix)
app.include_router(usuarios_router, prefix=settings.api_v1_prefix)
app.include_router(permisos_router, prefix=settings.api_v1_prefix)
app.include_router(sedes_router, prefix=settings.api_v1_prefix)
app.include_router(api_v1_router, prefix=settings.api_v1_prefix)
app.include_router(incidencias_router, prefix=settings.api_v1_prefix)
app.include_router(activos_router, prefix=settings.api_v1_prefix)
app.include_router(ordenes_trabajo_router, prefix=settings.api_v1_prefix)
app.include_router(empleados_router, prefix=settings.api_v1_prefix)
app.include_router(turnos_router, prefix=settings.api_v1_prefix)
app.include_router(productos_router, prefix=settings.api_v1_prefix)
app.include_router(combos_router, prefix=settings.api_v1_prefix)
app.include_router(movimientos_router, prefix=settings.api_v1_prefix)
app.include_router(integracion_pos_router, prefix=settings.api_v1_prefix)
app.include_router(inventario_erp_router, prefix=settings.api_v1_prefix)
app.include_router(reportes_router, prefix=settings.api_v1_prefix)
app.include_router(cron_router, prefix=settings.api_v1_prefix)
app.include_router(vista_router, prefix=settings.api_v1_prefix)
app.include_router(facturacion_router, prefix=settings.api_v1_prefix)
app.include_router(checklists_router, prefix=settings.api_v1_prefix)
app.include_router(eventos_router, prefix=settings.api_v1_prefix)
app.include_router(mermas_router, prefix=settings.api_v1_prefix)
app.include_router(reclamos_router, prefix=settings.api_v1_prefix)
app.include_router(preventivo_router, prefix=settings.api_v1_prefix)
app.include_router(compras_router, prefix=settings.api_v1_prefix)
app.include_router(bitacora_router, prefix=settings.api_v1_prefix)
app.include_router(cartelera_router, prefix=settings.api_v1_prefix)
app.include_router(auditoria_router, prefix=settings.api_v1_prefix)
app.include_router(resumen_router, prefix=settings.api_v1_prefix)


import json
from typing import Any

from sqlalchemy import select, text
from app.core.cache import invalidate_catalog_cache, invalidate_dashboard_cache
from app.core.security import decode_access_token
from app.db.session import engine, get_db
from app.models.personal import Empleado
from app.services.auditoria_service import inferir_contexto_auditoria, registrar_evento_auditoria

_MAX_AUDIT_REQ_BYTES = 64 * 1024
_MAX_AUDIT_RESP_BYTES = 16 * 1024
_RESP_SUMMARY_KEYS = (
    "id",
    "codigo",
    "estado",
    "email",
    "nombre",
    "rol",
    "cine_id",
    "pelicula_titulo",
    "formato",
    "detail",
)


def _extract_response_summary(raw: bytes, status_code: int) -> dict[str, Any] | None:
    if not raw:
        return None
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except Exception:
        return None
    if isinstance(parsed, dict):
        if status_code >= 400:
            detail = parsed.get("detail")
            return {"detail": detail} if detail is not None else None
        summary = {k: parsed[k] for k in _RESP_SUMMARY_KEYS if k in parsed and parsed[k] is not None}
        return summary or None
    return None


class AuditLogASGIMiddleware:
    """ASGI middleware puro que captura payload JSON sanitizado sin consumir ni bloquear el stream."""

    def __init__(self, app_asgi) -> None:
        self.app_asgi = app_asgi

    async def __call__(self, scope, receive, send) -> None:
        if scope.get("type") != "http":
            await self.app_asgi(scope, receive, send)
            return

        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", ""))
        if not path.startswith(settings.api_v1_prefix):
            await self.app_asgi(scope, receive, send)
            return

        is_mutation = method in ("POST", "PUT", "PATCH", "DELETE")
        headers_dict = {
            k.decode("latin-1").lower(): v.decode("latin-1")
            for k, v in scope.get("headers", [])
        }
        content_type = headers_dict.get("content-type", "").lower()
        capture_req_body = is_mutation and ("application/json" in content_type or content_type == "")

        req_chunks: list[bytes] = []
        req_size = 0

        async def receive_wrapper():
            nonlocal req_size
            message = await receive()
            if capture_req_body and message.get("type") == "http.request":
                chunk = message.get("body", b"")
                if chunk and req_size < _MAX_AUDIT_REQ_BYTES:
                    remaining = _MAX_AUDIT_REQ_BYTES - req_size
                    req_chunks.append(chunk[:remaining])
                    req_size += len(chunk)
            return message

        status_code = 500
        resp_content_type = ""
        resp_chunks: list[bytes] = []
        resp_size = 0

        async def send_wrapper(message) -> None:
            nonlocal status_code, resp_content_type, resp_size
            msg_type = message.get("type")
            if msg_type == "http.response.start":
                status_code = int(message.get("status", 500))
                for k, v in message.get("headers", []):
                    if k.decode("latin-1").lower() == "content-type":
                        resp_content_type = v.decode("latin-1").lower()
                        break
            elif msg_type == "http.response.body":
                if "application/json" in resp_content_type and resp_size < _MAX_AUDIT_RESP_BYTES:
                    chunk = message.get("body", b"")
                    if chunk:
                        remaining = _MAX_AUDIT_RESP_BYTES - resp_size
                        resp_chunks.append(chunk[:remaining])
                        resp_size += len(chunk)
            await send(message)

        await self.app_asgi(scope, receive_wrapper, send_wrapper)

        should_audit = is_mutation or status_code == 403
        if not should_audit:
            return

        if is_mutation and status_code < 400:
            if "/sedes" in path or "/salas" in path:
                invalidate_catalog_cache()
            else:
                invalidate_dashboard_cache()

        try:
            req_payload: Any = None
            raw_req = b"".join(req_chunks).strip()
            if raw_req:
                try:
                    req_payload = json.loads(raw_req.decode("utf-8"))
                except Exception:
                    req_payload = {"raw_bytes": len(raw_req)}

            raw_query = scope.get("query_string", b"").decode("latin-1")
            query_dict: dict[str, str] = {}
            if raw_query:
                from urllib.parse import parse_qsl
                for qk, qv in parse_qsl(raw_query, keep_blank_values=False):
                    query_dict[qk] = qv

            resp_summary = _extract_response_summary(b"".join(resp_chunks), status_code)

            detalle: dict[str, Any] = {}
            if req_payload is not None:
                detalle["payload"] = req_payload
            if query_dict:
                detalle["query"] = query_dict
            if resp_summary:
                detalle["respuesta"] = resp_summary

            db_dep = app.dependency_overrides.get(get_db, get_db)
            db_gen = db_dep()
            db = next(db_gen)
            try:
                actor: Empleado | None = None
                auth_hdr = headers_dict.get("authorization", "")
                if auth_hdr.lower().startswith("bearer "):
                    token = auth_hdr.split(" ", 1)[1].strip()
                    try:
                        token_payload = decode_access_token(token)
                        sub = token_payload.get("sub")
                        if sub is not None:
                            actor = db.get(Empleado, int(sub))
                    except Exception:
                        actor = None

                # En login aún no existe header Bearer: identificar usuario por email enviado
                if actor is None and isinstance(req_payload, dict) and req_payload.get("email"):
                    email_in = str(req_payload["email"]).strip().lower()
                    actor = db.scalar(select(Empleado).where(Empleado.email == email_in))

                modulo, accion, entidad, entidad_id, severidad, resumen = inferir_contexto_auditoria(
                    method, path, status_code
                )
                if entidad_id is None and isinstance(resp_summary, dict) and resp_summary.get("id") is not None:
                    entidad_id = str(resp_summary["id"])

                cine_objetivo: int | None = None
                if isinstance(req_payload, dict) and req_payload.get("cine_id") is not None:
                    try:
                        cine_objetivo = int(req_payload["cine_id"])
                    except (TypeError, ValueError):
                        cine_objetivo = None
                elif isinstance(resp_summary, dict) and resp_summary.get("cine_id") is not None:
                    try:
                        cine_objetivo = int(resp_summary["cine_id"])
                    except (TypeError, ValueError):
                        cine_objetivo = None

                client_info = scope.get("client")
                ip_origen = (
                    headers_dict.get("x-forwarded-for", "").split(",")[0].strip()
                    or (client_info[0] if client_info else None)
                )

                registrar_evento_auditoria(
                    db,
                    modulo=modulo,
                    accion=accion,
                    resumen=resumen,
                    metodo_http=method,
                    ruta=path,
                    status_code=status_code,
                    severidad=severidad,
                    usuario=actor,
                    usuario_nombre=actor.nombre if actor else "Anónimo / Público",
                    usuario_email=actor.email if actor else "anonimo@cines.local",
                    usuario_rol=actor.rol.value if actor else "anonimo",
                    cine_id=cine_objetivo,
                    entidad=entidad,
                    entidad_id=entidad_id,
                    ip_origen=ip_origen,
                    detalle=detalle or None,
                )
            finally:
                try:
                    next(db_gen)
                except StopIteration:
                    pass
        except Exception:
            # La auditoría nunca debe interrumpir una respuesta operativa
            pass


app.add_middleware(AuditLogASGIMiddleware)


@app.get("/health", tags=["Health"])
def health_check(warm: bool = False) -> dict[str, str]:
    if warm:
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:
            pass
    return {"status": "ok"}
