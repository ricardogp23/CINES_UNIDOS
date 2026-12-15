from __future__ import annotations

from collections.abc import Sequence

from app.models.enums import RolEmpleado
from app.models.personal import Empleado, UsuarioPermiso

# Catálogo constante de permisos disponibles agrupados por módulo (sin tabla de catálogo en BD).
CATALOGO_PERMISOS: dict[str, list[str]] = {
    "incidencias": ["ver", "crear", "cambiar_estado"],
    "activos": ["ver", "crear", "editar"],
    "ordenes": ["ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"],
    "empleados": ["ver", "crear", "editar", "desactivar", "ver_disponibilidad"],
    "turnos": ["ver", "crear", "cancelar"],
    "productos": ["ver", "crear", "editar"],
    "movimientos": ["ver", "crear"],
    "ingesta_pos": ["ingestar", "sync"],
    "usuarios": ["ver", "admin"],
    "sedes": ["ver", "crear", "editar"],
}


def _todos_los_permisos() -> dict[str, set[str]]:
    return {modulo: set(acciones) for modulo, acciones in CATALOGO_PERMISOS.items()}


PERMISOS_POR_ROL: dict[RolEmpleado, dict[str, set[str]]] = {
    RolEmpleado.GERENTE: _todos_los_permisos(),
    RolEmpleado.SUPERVISOR: {
        "incidencias": {"ver", "crear", "cambiar_estado"},
        "activos": {"ver"},
        "ordenes": {"ver", "generar_preventivas", "asignar_tecnico", "cambiar_estado", "completar"},
        "empleados": {"ver", "ver_disponibilidad"},
        "turnos": {"ver", "crear", "cancelar"},
        "productos": {"ver"},
        "movimientos": {"ver", "crear"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "sedes": {"ver"},
    },
    RolEmpleado.TECNICO: {
        "incidencias": {"ver"},
        "activos": {"ver"},
        "ordenes": {"ver", "completar"},
        "empleados": {"ver"},
        "turnos": {"ver"},
        "productos": {"ver"},
        "movimientos": {"ver"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "sedes": {"ver"},
    },
    RolEmpleado.ACOMODADOR: {
        "incidencias": {"ver", "crear"},
        "activos": {"ver"},
        "ordenes": {"ver"},
        "empleados": {"ver"},
        "turnos": {"ver"},
        "productos": {"ver"},
        "movimientos": {"ver"},
        "ingesta_pos": set(),
        "usuarios": set(),
        "sedes": {"ver"},
    },
    RolEmpleado.SISTEMA: _todos_los_permisos(),
}


def validar_permiso_en_catalogo(modulo: str, accion: str) -> bool:
    acciones = CATALOGO_PERMISOS.get(modulo)
    return acciones is not None and accion in acciones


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
