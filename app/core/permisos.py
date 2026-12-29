from __future__ import annotations

from collections.abc import Sequence

from app.models.enums import RolEmpleado
from app.models.personal import Empleado, UsuarioPermiso

# Catálogo completo de permisos granulares por módulo (18 módulos operativos + legados).
CATALOGO_PERMISOS: dict[str, list[str]] = {
    "resumen": ["ver", "exportar"],
    "checklists": ["ver", "ejecutar", "firmar", "exportar"],
    "sedes": ["ver", "crear", "editar"],
    "incidencias": ["ver", "crear", "cambiar_estado", "exportar"],
    "reclamos": ["ver", "crear", "resolver", "exportar"],
    "bitacora": ["ver", "crear", "editar"],
    "activos": ["ver", "crear", "editar"],
    "ordenes": ["ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"],
    "preventivo": ["ver", "registrar_horometro", "crear_equipo", "exportar"],
    "facturacion": ["ver", "exportar"],
    "cartelera": ["ver", "programar", "exportar"],
    "eventos": ["ver", "crear", "editar", "aprobar", "exportar"],
    "productos": ["ver", "crear", "editar", "exportar"],
    "movimientos": ["ver", "crear", "aprobar", "reversar", "conteo_fisico", "exportar"],
    "mermas": ["ver", "crear", "cerrar", "editar_recetas", "exportar"],
    "compras": ["ver", "crear", "aprobar", "recibir", "exportar"],
    "turnos": ["ver", "crear", "cancelar", "exportar"],
    "empleados": ["ver", "crear", "editar", "desactivar", "ver_disponibilidad"],
    "ingesta_pos": ["ingestar", "sync"],
    "usuarios": ["ver", "admin"],
    "auditoria": ["ver", "exportar"],
    "configuracion": ["ver", "admin"],
}


def _todos_los_permisos() -> dict[str, set[str]]:
    return {modulo: set(acciones) for modulo, acciones in CATALOGO_PERMISOS.items()}


def _gerente_corporativo_permisos() -> dict[str, set[str]]:
    todos = _todos_los_permisos()
    # Gerencia Corporativa opera toda la red, pero Configuración maestra de BD/almacenes queda reservada a Superusuario
    todos["configuracion"] = set()
    return todos


PERMISOS_POR_ROL: dict[RolEmpleado, dict[str, set[str]]] = {
    # 1. Superusuario / TI (control total + único autorizado a editar permisos individuales)
    RolEmpleado.SISTEMA: _todos_los_permisos(),
    # 2. Gerencia Corporativa (20 sedes, dirección ejecutiva y aprobaciones)
    RolEmpleado.GERENTE_CORPORATIVO: _gerente_corporativo_permisos(),
    # 3. Gerente de Complejo / Sucursal (operación integral de su sede)
    RolEmpleado.GERENTE_SEDE: {
        "resumen": {"ver", "exportar"},
        "checklists": {"ver", "ejecutar", "firmar", "exportar"},
        "sedes": {"ver"},
        "incidencias": {"ver", "crear", "cambiar_estado", "exportar"},
        "reclamos": {"ver", "crear", "resolver", "exportar"},
        "bitacora": {"ver", "crear", "editar"},
        "activos": {"ver"},
        "ordenes": {"ver", "asignar_tecnico", "cambiar_estado", "completar"},
        "preventivo": {"ver"},
        "facturacion": {"ver", "exportar"},
        "cartelera": {"ver", "programar", "exportar"},
        "eventos": {"ver", "crear", "editar", "exportar"},
        "productos": {"ver", "crear", "editar", "exportar"},
        "movimientos": {"ver", "crear", "conteo_fisico", "exportar"},
        "mermas": {"ver", "crear", "cerrar", "exportar"},
        "compras": {"ver", "crear", "recibir", "exportar"},
        "turnos": {"ver", "crear", "cancelar", "exportar"},
        "empleados": {"ver", "ver_disponibilidad"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "configuracion": set(),
    },
    # 4. Supervisor de Turno / Piso
    RolEmpleado.SUPERVISOR: {
        "resumen": {"ver"},
        "checklists": {"ver", "ejecutar"},
        "sedes": {"ver"},
        "incidencias": {"ver", "crear", "cambiar_estado"},
        "reclamos": {"ver", "crear"},
        "bitacora": {"ver", "crear"},
        "activos": {"ver"},
        "ordenes": {"ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"},
        "preventivo": set(),
        "facturacion": set(),
        "cartelera": {"ver"},
        "eventos": {"ver"},
        "productos": {"ver"},
        "movimientos": {"ver", "crear"},
        "mermas": {"ver", "crear"},
        "compras": set(),
        "turnos": {"ver", "crear", "cancelar"},
        "empleados": {"ver", "ver_disponibilidad"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "configuracion": set(),
    },
    # 5. Jefe de Caramelería / Inventario y Compras
    RolEmpleado.INVENTARIO_COMPRAS: {
        "resumen": {"ver"},
        "checklists": set(),
        "sedes": {"ver"},
        "incidencias": {"ver"},
        "reclamos": set(),
        "bitacora": set(),
        "activos": set(),
        "ordenes": set(),
        "preventivo": set(),
        "facturacion": set(),
        "eventos": set(),
        "productos": {"ver", "crear", "editar", "exportar"},
        "movimientos": {"ver", "crear", "aprobar", "reversar", "conteo_fisico", "exportar"},
        "mermas": {"ver", "crear", "cerrar", "editar_recetas", "exportar"},
        "compras": {"ver", "crear", "aprobar", "recibir", "exportar"},
        "turnos": set(),
        "empleados": {"ver"},
        "ingesta_pos": {"ingestar", "sync"},
        "usuarios": set(),
        "configuracion": set(),
    },
    # 6. Técnico de Proyección y Mantenimiento
    RolEmpleado.TECNICO: {
        "resumen": {"ver"},
        "checklists": set(),
        "sedes": {"ver"},
        "incidencias": {"ver", "cambiar_estado"},
        "reclamos": set(),
        "bitacora": {"ver", "crear"},
        "activos": {"ver", "crear", "editar"},
        "ordenes": {"ver", "cambiar_estado", "completar"},
        "preventivo": {"ver", "registrar_horometro", "crear_equipo", "exportar"},
        "facturacion": set(),
        "eventos": set(),
        "productos": {"ver"},
        "movimientos": {"ver"},
        "mermas": set(),
        "compras": set(),
        "turnos": {"ver"},
        "empleados": {"ver"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "configuracion": set(),
    },
    # 7. Analista de Finanzas / Auditoría / BI (solo consulta + exportación)
    RolEmpleado.FINANZAS_BI: {
        "resumen": {"ver", "exportar"},
        "checklists": {"ver", "exportar"},
        "sedes": {"ver"},
        "incidencias": {"ver", "exportar"},
        "reclamos": {"ver", "exportar"},
        "bitacora": {"ver"},
        "activos": set(),
        "ordenes": {"ver"},
        "preventivo": {"ver"},
        "facturacion": {"ver", "exportar"},
        "cartelera": {"ver", "exportar"},
        "eventos": {"ver", "exportar"},
        "productos": {"ver", "exportar"},
        "movimientos": {"ver", "exportar"},
        "mermas": {"ver", "exportar"},
        "compras": {"ver", "exportar"},
        "turnos": {"ver"},
        "empleados": {"ver"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "auditoria": {"ver", "exportar"},
        "configuracion": set(),
    },
    # 8. Ejecutivo Comercial B2B
    RolEmpleado.COMERCIAL_B2B: {
        "resumen": {"ver"},
        "checklists": set(),
        "sedes": {"ver"},
        "incidencias": set(),
        "reclamos": set(),
        "bitacora": set(),
        "activos": set(),
        "ordenes": set(),
        "preventivo": set(),
        "facturacion": {"ver"},
        "cartelera": {"ver"},
        "eventos": {"ver", "crear", "editar", "aprobar", "exportar"},
        "productos": set(),
        "movimientos": set(),
        "mermas": set(),
        "compras": set(),
        "turnos": set(),
        "empleados": {"ver"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "configuracion": set(),
    },
    # Roles legados conservados por compatibilidad
    RolEmpleado.GERENTE: _todos_los_permisos(),
    RolEmpleado.ACOMODADOR: {
        "resumen": set(),
        "checklists": set(),
        "sedes": {"ver"},
        "incidencias": {"ver", "crear"},
        "reclamos": set(),
        "bitacora": set(),
        "activos": {"ver"},
        "ordenes": {"ver"},
        "preventivo": set(),
        "facturacion": set(),
        "eventos": set(),
        "productos": {"ver"},
        "movimientos": {"ver"},
        "mermas": set(),
        "compras": set(),
        "turnos": {"ver"},
        "empleados": {"ver"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "configuracion": set(),
    },
}

# Metadatos oficiales de los 8 perfiles pre-configurados (única fuente de verdad para UI/API)
PERFILES_PRECONFIGURADOS: list[dict[str, object]] = [
    {
        "rol": RolEmpleado.SISTEMA.value,
        "nombre": "Superusuario / TI",
        "alcance_sugerido": "corporativo",
        "descripcion": "Control total del circuito, catálogos maestros, integraciones y gestión exclusiva de permisos.",
    },
    {
        "rol": RolEmpleado.GERENTE_CORPORATIVO.value,
        "nombre": "Gerente Corporativo",
        "alcance_sugerido": "corporativo",
        "descripcion": "Dirección ejecutiva de las 20 sedes, reportes PDF/Excel, aprobaciones de OCs y gestión de cuentas.",
    },
    {
        "rol": RolEmpleado.GERENTE_SEDE.value,
        "nombre": "Gerente de Complejo",
        "alcance_sugerido": "sede",
        "descripcion": "Gestión integral de una sucursal: checklists (firma), incidencias, turnos, stock, mermas y facturación de su sede.",
    },
    {
        "rol": RolEmpleado.SUPERVISOR.value,
        "nombre": "Supervisor de Turno",
        "alcance_sugerido": "sede",
        "descripcion": "Operación diaria en piso: checklists, incidencias, reclamos, bitácora, turnos, surtido de barra y merma operativa.",
    },
    {
        "rol": RolEmpleado.INVENTARIO_COMPRAS.value,
        "nombre": "Jefe de Caramelería / Compras",
        "alcance_sugerido": "sede",
        "descripcion": "Control de caramelería, movimientos y tránsito, conteo físico, recetas BOM, mermas/Food Cost y órdenes de compra.",
    },
    {
        "rol": RolEmpleado.TECNICO.value,
        "nombre": "Técnico de Proyección y Mtto",
        "alcance_sugerido": "sede",
        "descripcion": "Equipos de sala, órdenes de trabajo, horómetros/preventivo de proyectores láser y HVAC, e incidencias técnicas.",
    },
    {
        "rol": RolEmpleado.FINANZAS_BI.value,
        "nombre": "Analista de Finanzas / BI",
        "alcance_sugerido": "corporativo",
        "descripcion": "Solo consulta y exportación PDF/Excel en Facturación, Mermas/Costos, Kardex, Compras, Eventos B2B y Checklists.",
    },
    {
        "rol": RolEmpleado.COMERCIAL_B2B.value,
        "nombre": "Ejecutivo Comercial B2B",
        "alcance_sugerido": "corporativo",
        "descripcion": "Gestión completa de Eventos y Salas B2B (cotizador, disponibilidad, pagos y presupuestos PDF) y consulta de sedes.",
    },
]


def validar_permiso_en_catalogo(modulo: str, accion: str) -> bool:
    acciones = CATALOGO_PERMISOS.get(modulo)
    return acciones is not None and accion in acciones


def permisos_base_de_rol(rol: RolEmpleado) -> dict[str, list[str]]:
    """Devuelve los permisos pre-configurados ordenados según CATALOGO_PERMISOS para un perfil."""
    base = PERMISOS_POR_ROL.get(rol, {})
    return {
        modulo: [a for a in acciones_catalogo if a in base.get(modulo, set())]
        for modulo, acciones_catalogo in CATALOGO_PERMISOS.items()
    }


def permisos_efectivos(
    empleado: Empleado,
    overrides: Sequence[UsuarioPermiso] | None = None,
) -> dict[str, list[str]]:
    """Calcula permisos efectivos agrupados por módulo: rol base + overrides (permitido=True/False)."""
    base = PERMISOS_POR_ROL.get(empleado.rol, {})
    efectivos: dict[str, set[str]] = {
        modulo: set(base.get(modulo, set()))
        for modulo in CATALOGO_PERMISOS
    }

    lista_overrides = overrides if overrides is not None else empleado.permisos_overrides
    for ov in lista_overrides:
        if not validar_permiso_en_catalogo(ov.modulo, ov.accion):
            continue
        if ov.permitido:
            efectivos[ov.modulo].add(ov.accion)
        else:
            efectivos[ov.modulo].discard(ov.accion)

    return {
        modulo: [a for a in acciones_catalogo if a in efectivos[modulo]]
        for modulo, acciones_catalogo in CATALOGO_PERMISOS.items()
    }


def tiene_permiso(
    empleado: Empleado,
    modulo: str,
    accion: str,
    overrides: Sequence[UsuarioPermiso] | None = None,
) -> bool:
    efectivos = permisos_efectivos(empleado, overrides=overrides)
    return accion in efectivos.get(modulo, [])
