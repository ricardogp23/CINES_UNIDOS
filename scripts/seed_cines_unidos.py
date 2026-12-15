from __future__ import annotations

import json
import sys
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.session import SessionLocal
from app.models.enums import CategoriaProducto
from app.models.inventario import Producto
from app.models.operaciones import Cine, Sala

SEDES_JSON = ROOT_DIR / "data" / "cines_unidos_sedes.json"

CATALOGO_CARAMELERIA_BASE: list[dict[str, object]] = [
    {
        "nombre": "Combo Mediano",
        "descripcion": "Una cotufa mediana y una bebida mediana",
        "categoria": CategoriaProducto.COMBO,
        "precio": Decimal("9.50"),
        "stock_actual": 120,
        "stock_minimo": 25,
        "foto_url": "/carameleria/10001530.jpg",
    },
    {
        "nombre": "Combo Extra Grande Promocional",
        "descripcion": "Una cotufa extra grande, dos bebidas grandes y llavero promocional",
        "categoria": CategoriaProducto.COMBO,
        "precio": Decimal("18.00"),
        "stock_actual": 85,
        "stock_minimo": 20,
        "foto_url": "/carameleria/10002565.jpg",
    },
    {
        "nombre": "Combo Estreno Coleccionable",
        "descripcion": "Una cotufa extra grande, dos bebidas grandes y vaso/llavero de estreno",
        "categoria": CategoriaProducto.COMBO,
        "precio": Decimal("19.50"),
        "stock_actual": 60,
        "stock_minimo": 15,
        "foto_url": "/carameleria/10002271.jpg",
    },
    {
        "nombre": "Cotufa Grande",
        "descripcion": "Cotufa recién hecha tamaño grande con mantequilla",
        "categoria": CategoriaProducto.COTUFAS,
        "precio": Decimal("7.00"),
        "stock_actual": 150,
        "stock_minimo": 30,
        "foto_url": "/carameleria/10001530.jpg",
    },
    {
        "nombre": "Cotufa Extra Grande",
        "descripcion": "Cotufa tamaño extra grande ideal para compartir",
        "categoria": CategoriaProducto.COTUFAS,
        "precio": Decimal("8.50"),
        "stock_actual": 110,
        "stock_minimo": 25,
        "foto_url": "/carameleria/10002565.jpg",
    },
    {
        "nombre": "Refresco Grande 32oz",
        "descripcion": "Bebida gaseosa fría de fuente 32oz",
        "categoria": CategoriaProducto.BEBIDA,
        "precio": Decimal("4.50"),
        "stock_actual": 200,
        "stock_minimo": 40,
        "foto_url": "/carameleria/10001530.jpg",
    },
    {
        "nombre": "Agua Mineral 500ml",
        "descripcion": "Botella de agua mineral fría 500ml",
        "categoria": CategoriaProducto.BEBIDA,
        "precio": Decimal("2.50"),
        "stock_actual": 180,
        "stock_minimo": 35,
        "foto_url": None,
    },
]


def seed_cines_unidos() -> None:
    if not SEDES_JSON.exists():
        raise FileNotFoundError(f"No se encontró {SEDES_JSON}")

    data = json.loads(SEDES_JSON.read_text(encoding="utf-8"))
    sedes_data = data["sedes"]

    db = SessionLocal()
    try:
        sedes_creadas = 0
        sedes_actualizadas = 0
        salas_creadas = 0
        productos_creados = 0

        for idx, item in enumerate(sedes_data, start=1):
            code = str(item["codigo_externo"])
            nombre = str(item["nombre"])
            ciudad = str(item["ciudad"])
            foto_url = str(item["foto_url"])

            sede = db.scalar(select(Cine).where(Cine.codigo_externo == code))
            if sede is None:
                # Reutilizar la sede semilla #1 si corresponde a Sambil Caracas
                if code == "1005":
                    sede = db.scalar(
                        select(Cine).where(Cine.nombre.ilike("%Sambil Caracas%"))
                    )
                if sede is not None:
                    sede.codigo_externo = code
                    sede.nombre = nombre
                    sede.ciudad = ciudad
                    sede.foto_url = foto_url
                    sede.direccion = f"C.C. {nombre}, {ciudad}, Venezuela"
                    sedes_actualizadas += 1
                else:
                    sede = Cine(
                        codigo_externo=code,
                        nombre=nombre,
                        ciudad=ciudad,
                        direccion=f"C.C. {nombre}, {ciudad}, Venezuela",
                        foto_url=foto_url,
                        activo=True,
                    )
                    db.add(sede)
                    db.flush()
                    sedes_creadas += 1
            else:
                sede.nombre = nombre
                sede.ciudad = ciudad
                sede.foto_url = foto_url
                if not sede.direccion:
                    sede.direccion = f"C.C. {nombre}, {ciudad}, Venezuela"
                sedes_actualizadas += 1

            # Asegurar al menos 2 salas por sede para operación de turnos/CMMS/incidencias
            salas_existentes = db.scalars(select(Sala).where(Sala.cine_id == sede.id)).all()
            if not salas_existentes:
                for num_sala in (1, 2):
                    db.add(
                        Sala(
                            cine_id=sede.id,
                            nombre=f"Sala {num_sala}",
                            capacidad=180 if num_sala == 1 else 140,
                            activa=True,
                        )
                    )
                    salas_creadas += 1

            # Poblar catálogo y stock propio de caramelería para esta sede
            prods_sede = {
                p.nombre
                for p in db.scalars(select(Producto).where(Producto.cine_id == sede.id)).all()
            }
            for base_prod in CATALOGO_CARAMELERIA_BASE:
                prod_nombre = str(base_prod["nombre"])
                if prod_nombre in prods_sede:
                    continue
                # Variación realista de stock inicial por sede (algunas sedes con alerta bajo stock)
                stock_base = int(base_prod["stock_actual"])  # type: ignore[call-overload]
                stock_min = int(base_prod["stock_minimo"])  # type: ignore[call-overload]
                stock_sede = max(stock_min - 5, 10) if (idx % 5 == 0 and prod_nombre == "Combo Estreno Coleccionable") else max(15, stock_base - (idx * 3 % 40))

                db.add(
                    Producto(
                        cine_id=sede.id,
                        nombre=prod_nombre,
                        descripcion=str(base_prod["descripcion"]),
                        foto_url=str(base_prod["foto_url"]) if base_prod["foto_url"] else None,
                        categoria=base_prod["categoria"],  # type: ignore[arg-type]
                        precio=base_prod["precio"],  # type: ignore[arg-type]
                        stock_actual=stock_sede,
                        stock_minimo=stock_min,
                    )
                )
                productos_creados += 1

        db.commit()
        print(
            f"Seed Cines Unidos OK -> sedes_creadas={sedes_creadas}, "
            f"sedes_actualizadas={sedes_actualizadas}, salas_creadas={salas_creadas}, "
            f"productos_creados={productos_creados}"
        )
    finally:
        db.close()


if __name__ == "__main__":
    seed_cines_unidos()
