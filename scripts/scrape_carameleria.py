"""Web scraper oficial de Caramelería de Cines Unidos por sede.

Extrae desde https://www.cinesunidos.com/carameleria?city=<ciudad>&theaterId=<codigo_externo>
todos los productos de cada sede con:
- nombre (itemDescription)
- descripción (itemDetails)
- categoría real (COMBOS, COTUFAS, BEBIDAS FRIAS, DULCES Y GOLOSINAS, SALADOS, COMIDAS CALIENTES)
- precio oficial en Bolívares (itemPriceVE -> precio_bs)
- precio equivalente en USD calculado con la tasa BCV oficial del día (-> precio)
- stock disponible en la sede (itemStock)
- foto local descargada en frontend/public/carameleria/<itemId>.jpg
"""

from __future__ import annotations

import json
import logging
import ssl
import sys
import unicodedata
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from sqlalchemy import exists, select

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.session import SessionLocal  # noqa: E402
from app.models.enums import CategoriaProducto  # noqa: E402
from app.models.inventario import MovimientoInventario, Producto  # noqa: E402
from app.models.operaciones import Cine  # noqa: E402
from app.services.bcv_service import get_tasa_bcv_from_db  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("cines_unidos.scrape_carameleria")

IMG_DIR = ROOT_DIR / "frontend" / "public" / "carameleria"
IMG_DIR.mkdir(parents=True, exist_ok=True)

SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE

HEADERS_RSC = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
    ),
    "RSC": "1",
    "Accept": "*/*",
}


def slug_ciudad(ciudad: str) -> str:
    norm = unicodedata.normalize("NFKD", ciudad.strip().lower())
    sin_acentos = "".join(ch for ch in norm if not unicodedata.combining(ch))
    return urllib.parse.quote(sin_acentos)


def map_categoria(item_class: str) -> CategoriaProducto:
    cls = item_class.strip().upper()
    if "COMBO" in cls:
        return CategoriaProducto.COMBO
    if "COTUFA" in cls:
        return CategoriaProducto.COTUFAS
    if "BEBIDA" in cls:
        return CategoriaProducto.BEBIDA
    if "DULCE" in cls or "GOLOSINA" in cls:
        return CategoriaProducto.GOLOSINA
    if "SALADO" in cls:
        return CategoriaProducto.SALADO
    if "COMIDA" in cls or "CALIENTE" in cls:
        return CategoriaProducto.COMIDA
    return CategoriaProducto.COMBO


def fetch_products_for_theater(ciudad: str, codigo_externo: str) -> list[dict[str, Any]]:
    url = (
        f"https://www.cinesunidos.com/carameleria"
        f"?city={slug_ciudad(ciudad)}&theaterId={urllib.parse.quote(codigo_externo)}"
    )
    req = urllib.request.Request(url, headers=HEADERS_RSC)
    with urllib.request.urlopen(req, context=SSL_CTX, timeout=25) as resp:
        raw = resp.read().decode("utf-8", errors="ignore")

    marker = '"products":'
    idx = raw.find(marker)
    if idx == -1:
        alt_url = f"https://www.cinesunidos.com/carameleria?city=caracas&theaterId={urllib.parse.quote(codigo_externo)}"
        req2 = urllib.request.Request(alt_url, headers=HEADERS_RSC)
        with urllib.request.urlopen(req2, context=SSL_CTX, timeout=25) as resp2:
            raw = resp2.read().decode("utf-8", errors="ignore")
        idx = raw.find(marker)
        if idx == -1:
            return []

    decoder = json.JSONDecoder()
    products, _ = decoder.raw_decode(raw, idx + len(marker))
    if not isinstance(products, list):
        return []
    return [p for p in products if isinstance(p, dict)]


def download_image(item_id: str, image_url: str) -> str | None:
    if not image_url or not image_url.startswith("http"):
        return None
    ext = Path(urllib.parse.urlparse(image_url).path).suffix.lower()
    if ext not in {".jpg", ".jpeg", ".png", ".webp"}:
        ext = ".jpg"
    dest = IMG_DIR / f"{item_id}{ext}"
    if dest.exists() and dest.stat().st_size > 200:
        return f"/carameleria/{dest.name}"

    try:
        req = urllib.request.Request(image_url, headers={"User-Agent": HEADERS_RSC["User-Agent"]})
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=15) as resp:
            data = resp.read()
        if len(data) > 200:
            dest.write_bytes(data)
            return f"/carameleria/{dest.name}"
    except Exception as exc:
        logger.debug("No se pudo descargar foto %s (%s): %s", item_id, image_url, exc)
    return image_url


def main() -> int:
    db = SessionLocal()
    try:
        tasa_snap = get_tasa_bcv_from_db(db)
        tasa_bcv = Decimal(str(tasa_snap.tasa_usd)) if tasa_snap.tasa_usd > 0 else Decimal("1.00")
        logger.info("Tasa BCV activa para conversión: %s Bs/USD (%s)", tasa_bcv, tasa_snap.fecha)

        cines = list(
            db.scalars(
                select(Cine)
                .where(Cine.codigo_externo.is_not(None))
                .order_by(Cine.ciudad.asc(), Cine.nombre.asc())
            ).all()
        )
        logger.info("Iniciando scraping de caramelería para %d sedes...", len(cines))

        productos_por_cine: dict[int, list[dict[str, Any]]] = {}
        imagenes_a_descargar: dict[str, str] = {}

        with ThreadPoolExecutor(max_workers=6) as pool:
            futuros = {
                pool.submit(fetch_products_for_theater, c.ciudad, str(c.codigo_externo)): c
                for c in cines
            }
            for fut in as_completed(futuros):
                cine = futuros[fut]
                try:
                    items = fut.result()
                    productos_por_cine[cine.id] = items
                    for it in items:
                        iid = str(it.get("itemId") or "").strip()
                        iurl = str(it.get("itemImageUrl") or "").strip()
                        if iid and iurl:
                            imagenes_a_descargar[iid] = iurl
                    logger.info(
                        "  [%s] %s (%s): %d productos",
                        cine.codigo_externo,
                        cine.nombre,
                        cine.ciudad,
                        len(items),
                    )
                except Exception as exc:
                    logger.warning("  [%s] %s error: %s", cine.codigo_externo, cine.nombre, exc)

        logger.info("Descargando %d imágenes únicas de caramelería...", len(imagenes_a_descargar))
        fotos_locales: dict[str, str] = {}
        with ThreadPoolExecutor(max_workers=10) as pool:
            fut_imgs = {
                pool.submit(download_image, iid, iurl): iid
                for iid, iurl in imagenes_a_descargar.items()
            }
            for fut in as_completed(fut_imgs):
                iid = fut_imgs[fut]
                res = fut.result()
                if res:
                    fotos_locales[iid] = res
        logger.info("Imágenes disponibles localmente: %d", len(fotos_locales))

        total_insertados = 0
        total_actualizados = 0
        total_limpiados = 0

        for cine in cines:
            items = productos_por_cine.get(cine.id) or []
            if not items:
                continue

            existentes = list(
                db.scalars(select(Producto).where(Producto.cine_id == cine.id)).all()
            )
            por_nombre = {p.nombre.strip().lower(): p for p in existentes}
            nombres_vigentes: set[str] = set()

            for it in items:
                nombre = str(it.get("itemDescription") or "").strip()[:120]
                if not nombre:
                    continue
                clave = nombre.lower()
                if clave in nombres_vigentes:
                    continue
                nombres_vigentes.add(clave)

                detalles = str(it.get("itemDetails") or "").strip()
                clase = str(it.get("itemClassDescription") or "").strip()
                descripcion = detalles or clase or None
                if descripcion is not None:
                    descripcion = descripcion[:255]

                raw_bs = it.get("itemPriceVE")
                raw_usd = it.get("itemPriceUSD") or it.get("itemPrice")

                precio_bs: Decimal | None = None
                if raw_bs is not None and float(raw_bs) > 0:
                    precio_bs = Decimal(str(raw_bs)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                if precio_bs is not None and tasa_bcv > 0:
                    precio_usd = (precio_bs / tasa_bcv).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                elif raw_usd is not None and float(raw_usd) > 0:
                    precio_usd = Decimal(str(raw_usd)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                    if precio_bs is None:
                        precio_bs = (precio_usd * tasa_bcv).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                else:
                    continue

                if precio_usd <= Decimal("0.00"):
                    precio_usd = Decimal("0.01")

                stock_raw = it.get("itemStock")
                stock_actual = max(int(stock_raw), 0) if stock_raw is not None else 15
                iid = str(it.get("itemId") or "").strip()
                foto_url = fotos_locales.get(iid) or (str(it.get("itemImageUrl") or "").strip() or None)
                categoria = map_categoria(clase)

                existente = por_nombre.get(clave)
                if existente is not None:
                    existente.descripcion = descripcion
                    existente.categoria = categoria
                    existente.precio_bs = precio_bs
                    existente.precio = precio_usd
                    existente.foto_url = foto_url
                    existente.stock_actual = stock_actual
                    db.add(existente)
                    total_actualizados += 1
                else:
                    db.add(
                        Producto(
                            cine_id=cine.id,
                            nombre=nombre,
                            descripcion=descripcion,
                            foto_url=foto_url,
                            categoria=categoria,
                            precio=precio_usd,
                            precio_bs=precio_bs,
                            stock_actual=stock_actual,
                            stock_minimo=5,
                        )
                    )
                    total_insertados += 1

            for prod in existentes:
                if prod.nombre.strip().lower() not in nombres_vigentes:
                    tiene_movs = db.scalar(
                        select(exists().where(MovimientoInventario.producto_id == prod.id))
                    )
                    if not tiene_movs:
                        db.delete(prod)
                        total_limpiados += 1

        db.commit()
        logger.info(
            "SCRAPING COMPLETADO: insertados=%d | actualizados=%d | semilla_limpiada=%d",
            total_insertados,
            total_actualizados,
            total_limpiados,
        )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
