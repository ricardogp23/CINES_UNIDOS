from enum import Enum


class RolEmpleado(str, Enum):
    SISTEMA = "sistema"
    GERENTE_CORPORATIVO = "gerente_corporativo"
    GERENTE_SEDE = "gerente_sede"
    SUPERVISOR = "supervisor"
    INVENTARIO_COMPRAS = "inventario_compras"
    TECNICO = "tecnico"
    FINANZAS_BI = "finanzas_bi"
    COMERCIAL_B2B = "comercial_b2b"
    # Roles legados conservados por compatibilidad con migraciones y pruebas previas
    GERENTE = "gerente"
    ACOMODADOR = "acomodador"


class TipoActivo(str, Enum):
    PROYECTOR = "proyector"
    SONIDO = "sonido"
    REFRIGERACION = "refrigeracion"


class CategoriaProducto(str, Enum):
    COTUFAS = "cotufas"
    BEBIDA = "bebida"
    COMBO = "combo"
    GOLOSINA = "golosina"
    SALADO = "salado"
    COMIDA = "comida"


class EstadoIncidencia(str, Enum):
    ABIERTA = "abierta"
    EN_PROCESO = "en_proceso"
    CERRADA = "cerrada"


class TipoMovimiento(str, Enum):
    ENTRADA = "entrada"
    SALIDA = "salida"
    MERMA = "merma"
    CONSUMO_INTERNO = "consumo_interno"


class TipoAlmacen(str, Enum):
    DEPOSITO = "deposito"
    CARAMELERIA = "carameleria"
    CUARTO_FRIO = "cuarto_frio"
    TRANSITO = "transito"
    VIRTUAL = "virtual"


class TipoOperacionInventario(str, Enum):
    RECEPCION = "recepcion"
    TRASLADO_INTERNO = "traslado_interno"
    TRANSFERENCIA_SEDE = "transferencia_sede"
    SALIDA_POS = "salida_pos"
    CONSUMO_INTERNO = "consumo_interno"
    MERMA = "merma"
    AJUSTE_FISICO = "ajuste_fisico"
    REVERSO = "reverso"


class EstadoDocumentoInventario(str, Enum):
    BORRADOR = "borrador"
    EN_TRANSITO = "en_transito"
    VALIDADO = "validado"
    REVERSADO = "reversado"


class EstadoTurno(str, Enum):
    PROGRAMADO = "programado"
    EN_CURSO = "en_curso"
    FINALIZADO = "finalizado"
    CANCELADO = "cancelado"


class AreaTurno(str, Enum):
    ADMINISTRACION = "administracion"
    SALA = "sala"
    MANTENIMIENTO = "mantenimiento"
    CARAMELERIA = "carameleria"
    TAQUILLA = "taquilla"
    LOBBY = "lobby"
    PROYECCION = "proyeccion"
    SUPERVISION = "supervision"


class EstadoOrdenTrabajo(str, Enum):
    PENDIENTE = "pendiente"
    ASIGNADA = "asignada"
    EN_PROCESO = "en_proceso"
    COMPLETADA = "completada"
    CANCELADA = "cancelada"
