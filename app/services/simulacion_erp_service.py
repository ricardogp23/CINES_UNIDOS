"""
Servicio de Simulación Operativa ERP Nocturna (11:00 PM VET) — Cines Unidos.
Genera de forma aleatoria y 100 % consistente sobre varias sucursales reales:
  - Recepciones de proveedor (101) hacia Depósito Principal (DEP-*)
  - Surtidos internos (311) desde Depósito hacia Barra Caramelería (CAR-*) y Cuarto Frío (FRI-*)
  - Salidas POS (261) desde Barra / Cuarto Frío (siempre respetando stock disponible)
  - Mermas operativas menores (551)
  - Cierre/recepción parcial o total de tránsitos previos (305)
  - Nuevas transferencias entre sedes (303) dejando mercancía en TRN-CIRCUITO

Utiliza exclusivamente InventarioERPService para garantizar doble partida, Kardex inmutable
y cuadre exacto 100 % de TRN-CIRCUITO.
"""

from __future__ import annotations

import logging
import random
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.enums import (
    CategoriaProducto,
    EstadoDocumentoInventario,
    RolEmpleado,
    TipoAlmacen,
    TipoOperacionInventario,
)
from app.models.inventario import Almacen, DocumentoInventario, Producto, StockAlmacen
from app.models.operaciones import Cine
from app.models.personal import Empleado
from app.schemas.inventario_erp import (
    DocumentoInventarioCreate,
    DocumentoLineaCreate,
    RecepcionLineaInput,
    RecepcionTransitoRequest,
)
from app.services.facturacion_seeder import asegurar_facturacion_dia
from app.services.inventario_erp_service import InventarioERPService

logger = logging.getLogger("cines_unidos.simulacion_erp")
TZ_VE = timezone(timedelta(hours=-4))

PROVEEDORES_DEMO = [
    "Distribuidora Maíz & Golosinas C.A.",
    "Bebidas del Circuito Venezuela S.A.",
    "Alimentos Caramelería Nacional C.A.",
    "Insumos y Empaques Multiplex S.R.L.",
]


def _pick_actor(db: Session) -> Empleado:
    actor = (
        db.execute(
            select(Empleado)
            .where(Empleado.activo.is_(True), Empleado.rol.in_([RolEmpleado.SISTEMA, RolEmpleado.GERENTE]))
            .order_by(Empleado.id.asc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    if actor is None:
        raise RuntimeError("No existe un usuario administrador activo (sistema/gerente) para registrar movimientos.")
    return actor


def _almacenes_por_cine(db: Session) -> dict[int, dict[TipoAlmacen, Almacen]]:
    rows = (
        db.execute(
            select(Almacen).where(
                Almacen.activo.is_(True),
                Almacen.es_virtual.is_(False),
                Almacen.es_transito.is_(False),
                Almacen.cine_id.is_not(None),
            )
        )
        .scalars()
        .all()
    )
    mapa: dict[int, dict[TipoAlmacen, Almacen]] = {}
    for a in rows:
        if a.cine_id is None:
            continue
        mapa.setdefault(a.cine_id, {})[a.tipo] = a
    return mapa


def _stocks_con_disponible(db: Session, almacen_id: int, min_qty: int = 1) -> list[tuple[StockAlmacen, Producto]]:
    rows = db.execute(
        select(StockAlmacen, Producto)
        .join(Producto, Producto.id == StockAlmacen.producto_id)
        .where(
            StockAlmacen.almacen_id == almacen_id,
            StockAlmacen.cantidad_disponible >= min_qty,
        )
    ).all()
    return [(s, p) for s, p in rows]


def ejecutar_simulacion_operativa_diaria(db: Session) -> dict[str, Any]:
    """Ejecuta una jornada operativa realista aleatoria en múltiples sucursales."""
    now_ve = datetime.now(TZ_VE)
    tag_fecha = now_ve.strftime("%Y%m%d")
    actor = _pick_actor(db)
    erp = InventarioERPService(db)

    sedes = list(db.execute(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).scalars().all())
    alm_map = _almacenes_por_cine(db)
    sedes_validas = [
        s
        for s in sedes
        if s.id in alm_map
        and TipoAlmacen.DEPOSITO in alm_map[s.id]
        and TipoAlmacen.CARAMELERIA in alm_map[s.id]
        and TipoAlmacen.CUARTO_FRIO in alm_map[s.id]
    ]
    if len(sedes_validas) < 2:
        raise RuntimeError("Se requieren al menos 2 sedes activas con Depósito, Caramelería y Cuarto Frío.")

    sedes_jornada = random.sample(sedes_validas, k=min(len(sedes_validas), random.randint(5, 8)))
    resumen: dict[str, Any] = {
        "fecha_ve": now_ve.strftime("%Y-%m-%d"),
        "sedes_participantes": [s.nombre for s in sedes_jornada],
        "recepciones_101": [],
        "surtidos_311": [],
        "salidas_pos_261": [],
        "mermas_551": [],
        "transitos_recibidos_305": [],
        "transitos_despachados_303": [],
        "errores_menores": [],
    }

    # ------------------------------------------------------------------
    # 1. CERRAR / RECIBIR 1 a 2 TRÁNSITOS PREVIOS ABIERTOS (305)
    #    (Mantiene flujo dinámico sin acumular tránsitos viejos infinitamente)
    # ------------------------------------------------------------------
    docs_transito_abiertos = list(
        db.execute(
            select(DocumentoInventario)
            .where(DocumentoInventario.estado == EstadoDocumentoInventario.EN_TRANSITO)
            .order_by(DocumentoInventario.created_at.asc())
        )
        .scalars()
        .all()
    )
    if docs_transito_abiertos:
        a_recibir = docs_transito_abiertos[: random.randint(1, min(2, len(docs_transito_abiertos)))]
        for doc_t in a_recibir:
            try:
                doc_full = erp.obtener_documento(doc_t.id)
                lineas_in: list[RecepcionLineaInput] = []
                for l in doc_full.lineas:
                    pend = l.cantidad_enviada - l.cantidad_recibida - l.cantidad_merma_transito
                    if pend <= 0:
                        continue
                    # 20 % probabilidad de 1 unidad de merma en ruta si pend >= 5
                    merma = 1 if (pend >= 5 and random.random() < 0.20) else 0
                    recib = pend - merma
                    lineas_in.append(
                        RecepcionLineaInput(
                            linea_id=l.id,
                            cantidad_recibida=recib,
                            cantidad_merma=merma,
                            notas="Recepción verificada en cierre de jornada 11:00 PM",
                        )
                    )
                if lineas_in:
                    updated = erp.recibir_transito(
                        doc_t.id,
                        RecepcionTransitoRequest(
                            motivo_diferencia="Merma menor en transporte" if any(x.cantidad_merma > 0 for x in lineas_in) else None,
                            lineas=lineas_in,
                        ),
                        actor=actor,
                    )
                    resumen["transitos_recibidos_305"].append(
                        {"correlativo": updated.correlativo, "estado": updated.estado.value}
                    )
            except Exception as exc:
                db.rollback()
                resumen["errores_menores"].append(f"recibir_305:{doc_t.correlativo}:{exc}")

    # ------------------------------------------------------------------
    # 2. RECEPCIONES DE PROVEEDOR (101) -> DEPÓSITO PRINCIPAL (2 a 3 sedes)
    # ------------------------------------------------------------------
    for idx, sede in enumerate(random.sample(sedes_jornada, k=min(len(sedes_jornada), random.randint(2, 3))), start=1):
        try:
            dep = alm_map[sede.id][TipoAlmacen.DEPOSITO]
            prods = list(
                db.execute(select(Producto).where(Producto.cine_id == sede.id)).scalars().all()
            )
            if not prods:
                continue
            elegidos = random.sample(prods, k=min(len(prods), random.randint(2, 4)))
            venc = date.today() + timedelta(days=random.randint(90, 240))
            lineas = [
                DocumentoLineaCreate(
                    producto_id=p.id,
                    cantidad=random.randint(12, 45),
                    lote=f"LOTE-{tag_fecha}-{idx:02d}",
                    fecha_vencimiento=venc,
                    costo_unitario_usd=Decimal(str(p.precio)) if p.precio else Decimal("2.50"),
                )
                for p in elegidos
            ]
            doc = erp.crear_documento(
                DocumentoInventarioCreate(
                    tipo_operacion=TipoOperacionInventario.RECEPCION,
                    almacen_destino_id=dep.id,
                    referencia_externa=f"FAC-PROV-{tag_fecha}-{sede.id:02d}{idx}",
                    motivo=f"Recepción diaria de proveedor ({random.choice(PROVEEDORES_DEMO)}) en {sede.nombre}",
                    validar_inmediatamente=True,
                    lineas=lineas,
                ),
                actor=actor,
            )
            resumen["recepciones_101"].append(
                {
                    "correlativo": doc.correlativo,
                    "sede": sede.nombre,
                    "unidades": doc.total_unidades,
                    "valor_usd": float(doc.valor_total_usd),
                }
            )
        except Exception as exc:
            db.rollback()
            resumen["errores_menores"].append(f"recepcion_101:{sede.nombre}:{exc}")

    # ------------------------------------------------------------------
    # 3. SURTIDOS INTERNOS (311): DEP -> BARRA CARAMELERÍA y DEP -> CUARTO FRÍO
    # ------------------------------------------------------------------
    for sede in random.sample(sedes_jornada, k=min(len(sedes_jornada), random.randint(3, 5))):
        dep = alm_map[sede.id][TipoAlmacen.DEPOSITO]
        car = alm_map[sede.id][TipoAlmacen.CARAMELERIA]
        fri = alm_map[sede.id][TipoAlmacen.CUARTO_FRIO]
        stock_dep = _stocks_con_disponible(db, dep.id, min_qty=6)
        if not stock_dep:
            continue

        # A Barra Caramelería (secos/cotufas/golosinas/combos)
        secos = [
            (s, p)
            for s, p in stock_dep
            if p.categoria not in (CategoriaProducto.BEBIDA, CategoriaProducto.COMIDA)
        ] or stock_dep
        try:
            pick_car = random.sample(secos, k=min(len(secos), random.randint(1, 3)))
            lineas_car = [
                DocumentoLineaCreate(
                    producto_id=p.id,
                    cantidad=random.randint(3, min(18, max(3, s.cantidad_disponible // 3))),
                    lote=s.lote,
                )
                for s, p in pick_car
            ]
            doc_car = erp.crear_documento(
                DocumentoInventarioCreate(
                    tipo_operacion=TipoOperacionInventario.TRASLADO_INTERNO,
                    almacen_origen_id=dep.id,
                    almacen_destino_id=car.id,
                    usar_transito=False,
                    referencia_externa=f"SURT-CAR-{tag_fecha}-{sede.id:02d}",
                    motivo=f"Reposición operativa de Barra Caramelería — {sede.nombre}",
                    validar_inmediatamente=True,
                    lineas=lineas_car,
                ),
                actor=actor,
            )
            resumen["surtidos_311"].append(
                {
                    "correlativo": doc_car.correlativo,
                    "sede": sede.nombre,
                    "destino": "Barra Caramelería",
                    "unidades": doc_car.total_unidades,
                }
            )
        except Exception as exc:
            db.rollback()
            resumen["errores_menores"].append(f"surtido_car:{sede.nombre}:{exc}")

        # A Cuarto Frío (bebidas/comida)
        frios = [
            (s, p)
            for s, p in _stocks_con_disponible(db, dep.id, min_qty=6)
            if p.categoria in (CategoriaProducto.BEBIDA, CategoriaProducto.COMIDA)
        ]
        if frios:
            try:
                pick_fri = random.sample(frios, k=min(len(frios), random.randint(1, 2)))
                lineas_fri = [
                    DocumentoLineaCreate(
                        producto_id=p.id,
                        cantidad=random.randint(3, min(15, max(3, s.cantidad_disponible // 3))),
                        lote=s.lote,
                    )
                    for s, p in pick_fri
                ]
                doc_fri = erp.crear_documento(
                    DocumentoInventarioCreate(
                        tipo_operacion=TipoOperacionInventario.TRASLADO_INTERNO,
                        almacen_origen_id=dep.id,
                        almacen_destino_id=fri.id,
                        usar_transito=False,
                        referencia_externa=f"SURT-FRI-{tag_fecha}-{sede.id:02d}",
                        motivo=f"Abastecimiento de Cuarto Frío — {sede.nombre}",
                        validar_inmediatamente=True,
                        lineas=lineas_fri,
                    ),
                    actor=actor,
                )
                resumen["surtidos_311"].append(
                    {
                        "correlativo": doc_fri.correlativo,
                        "sede": sede.nombre,
                        "destino": "Cuarto Frío",
                        "unidades": doc_fri.total_unidades,
                    }
                )
            except Exception as exc:
                db.rollback()
                resumen["errores_menores"].append(f"surtido_fri:{sede.nombre}:{exc}")

    # ------------------------------------------------------------------
    # 4. SALIDAS POS / DESPACHO DIARIO (261) desde CAR y FRI (2 a 4 sedes)
    # ------------------------------------------------------------------
    for sede in random.sample(sedes_jornada, k=min(len(sedes_jornada), random.randint(2, 4))):
        for tipo_punto in (TipoAlmacen.CARAMELERIA, TipoAlmacen.CUARTO_FRIO):
            punto = alm_map[sede.id][tipo_punto]
            disp = _stocks_con_disponible(db, punto.id, min_qty=3)
            if not disp:
                continue
            try:
                pick = random.sample(disp, k=min(len(disp), random.randint(1, 2)))
                lineas_pos = [
                    DocumentoLineaCreate(
                        producto_id=p.id,
                        cantidad=random.randint(1, min(8, max(1, s.cantidad_disponible // 2))),
                        lote=s.lote,
                    )
                    for s, p in pick
                ]
                doc_pos = erp.crear_documento(
                    DocumentoInventarioCreate(
                        tipo_operacion=TipoOperacionInventario.SALIDA_POS,
                        almacen_origen_id=punto.id,
                        referencia_externa=f"CIERRE-POS-{tag_fecha}-{sede.id:02d}",
                        motivo=f"Cierre diario de ventas POS ({punto.nombre})",
                        validar_inmediatamente=True,
                        lineas=lineas_pos,
                    ),
                    actor=actor,
                )
                resumen["salidas_pos_261"].append(
                    {
                        "correlativo": doc_pos.correlativo,
                        "sede": sede.nombre,
                        "unidades": doc_pos.total_unidades,
                        "valor_usd": float(doc_pos.valor_total_usd),
                    }
                )
            except Exception as exc:
                db.rollback()
                resumen["errores_menores"].append(f"pos_261:{sede.nombre}:{exc}")

    # ------------------------------------------------------------------
    # 5. MERMA OPERATIVA MENOR (551) — 1 a 2 registros realistas
    # ------------------------------------------------------------------
    for sede in random.sample(sedes_jornada, k=min(len(sedes_jornada), random.randint(1, 2))):
        car = alm_map[sede.id][TipoAlmacen.CARAMELERIA]
        disp = _stocks_con_disponible(db, car.id, min_qty=3)
        if not disp:
            dep = alm_map[sede.id][TipoAlmacen.DEPOSITO]
            disp = _stocks_con_disponible(db, dep.id, min_qty=5)
            origen_merma = dep
        else:
            origen_merma = car
        if not disp:
            continue
        try:
            s_pick, p_pick = random.choice(disp)
            qty_m = random.randint(1, min(3, max(1, s_pick.cantidad_disponible // 4)))
            doc_m = erp.crear_documento(
                DocumentoInventarioCreate(
                    tipo_operacion=TipoOperacionInventario.MERMA,
                    almacen_origen_id=origen_merma.id,
                    referencia_externa=f"MER-{tag_fecha}-{sede.id:02d}",
                    motivo=f"Merma operativa de cierre (empaque dañado / vencimiento próximo) — {sede.nombre}",
                    validar_inmediatamente=True,
                    lineas=[DocumentoLineaCreate(producto_id=p_pick.id, cantidad=qty_m, lote=s_pick.lote)],
                ),
                actor=actor,
            )
            resumen["mermas_551"].append(
                {"correlativo": doc_m.correlativo, "sede": sede.nombre, "unidades": doc_m.total_unidades}
            )
        except Exception as exc:
            db.rollback()
            resumen["errores_menores"].append(f"merma_551:{sede.nombre}:{exc}")

    # ------------------------------------------------------------------
    # 6. TRANSFERENCIAS ENTRE SEDES EN TRÁNSITO (303) — 2 a 3 despachos nuevos
    #    (Quedan en TRN-CIRCUITO para visibilidad en el reporte PDF de las 6:00 AM)
    # ------------------------------------------------------------------
    num_trf = random.randint(2, 3)
    for t_idx in range(1, num_trf + 1):
        sede_orig, sede_dest = random.sample(sedes_validas, k=2)
        dep_orig = alm_map[sede_orig.id][TipoAlmacen.DEPOSITO]
        dep_dest = alm_map[sede_dest.id][TipoAlmacen.DEPOSITO]
        disp = _stocks_con_disponible(db, dep_orig.id, min_qty=10)
        if not disp:
            continue
        try:
            picks = random.sample(disp, k=min(len(disp), random.randint(1, 2)))
            lineas_trf = [
                DocumentoLineaCreate(
                    producto_id=p.id,
                    cantidad=random.randint(5, min(20, max(5, s.cantidad_disponible // 4))),
                    lote=s.lote,
                )
                for s, p in picks
            ]
            doc_trf = erp.crear_documento(
                DocumentoInventarioCreate(
                    tipo_operacion=TipoOperacionInventario.TRANSFERENCIA_SEDE,
                    almacen_origen_id=dep_orig.id,
                    almacen_destino_id=dep_dest.id,
                    usar_transito=True,
                    referencia_externa=f"GUIA-TRF-{tag_fecha}-{t_idx:02d}",
                    motivo=f"Despacho inter-sede nocturno ({sede_orig.nombre} -> {sede_dest.nombre})",
                    validar_inmediatamente=True,
                    lineas=lineas_trf,
                ),
                actor=actor,
            )
            resumen["transitos_despachados_303"].append(
                {
                    "correlativo": doc_trf.correlativo,
                    "origen": sede_orig.nombre,
                    "destino": sede_dest.nombre,
                    "unidades": doc_trf.total_unidades,
                    "valor_usd": float(doc_trf.valor_total_usd),
                }
            )
        except Exception as exc:
            db.rollback()
            resumen["errores_menores"].append(f"trf_303:{sede_orig.nombre}->{sede_dest.nombre}:{exc}")

    # ------------------------------------------------------------------
    # 7. ASEGURAR FACTURACIÓN DEL DÍA (TAQUILLA + CARAMELERÍA)
    #    Evita que el reporte ejecutivo de las 06:00 AM llegue en $0.00 en fechas sin carga VISTA
    # ------------------------------------------------------------------
    try:
        fac_res = asegurar_facturacion_dia(db, now_ve.date())
        resumen["facturacion_diaria"] = fac_res
    except Exception as exc:
        db.rollback()
        resumen["errores_menores"].append(f"facturacion_diaria:{exc}")

    resumen["total_documentos_creados"] = (
        len(resumen["recepciones_101"])
        + len(resumen["surtidos_311"])
        + len(resumen["salidas_pos_261"])
        + len(resumen["mermas_551"])
        + len(resumen["transitos_despachados_303"])
    )
    resumen["total_transitos_recibidos"] = len(resumen["transitos_recibidos_305"])
    return resumen
