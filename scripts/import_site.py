"""Дополняет карточки фото с сайта www.aqueduto.ru: ракурсы товара, интерьеры, схема.

Запуск (после import_price.py, он пересобирает catalog.js):
    python scripts/import_site.py [папка-кэша]
Нужен Pillow. Скачанное кладётся в кэш (по умолчанию ~/.cache/aqueduto-site), повторный запуск
берёт оттуда и скачивает только новое. Готовые фото — www/img/site/, они попадают в APK и работают без сети.

Артикул → страница товара: выгрузка сайта /export/products.xml (article, slug).
На странице /product/<slug> фото товара — ссылки data-lightbox="<slug>": <АРТИКУЛ>_1.jpg, _2… — ракурсы,
_int1… — интерьеры, _sheme — схема с размерами.
"""
import hashlib
import io
import json
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from import_price import WWW, bake, product_photo, whiten

SITE = "https://www.aqueduto.ru"
OUT = WWW / "img" / "site"
UA = {"User-Agent": "Mozilla/5.0 (aqueduto-price importer)"}


def get(url, cache, tries=3):
    path = cache / re.sub(r"[^\w.-]+", "_", url.split("://", 1)[1])[-180:]
    if path.exists():
        return path.read_bytes()
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                data = r.read()
            path.write_bytes(data)
            return data
        except OSError as e:
            if k == tries - 1:
                print(f"  не скачалось {url}: {e}")
                return None
            time.sleep(2 * (k + 1))


def kind(name):
    n = name.lower()
    return "int" if "_int" in n else "scheme" if "_sheme" in n or "_scheme" in n or "_shem" in n else "shot"


def page_images(html, slug):
    links = re.findall(r'<a href="([^"]+/uploads/([^"/]+?)__[0-9a-f-]+\.(?:jpe?g|png|webp))"\s+data-lightbox="' + re.escape(slug) + '"', html, re.I)
    return list(dict.fromkeys(links))  # url, имя без uuid; порядок как на сайте


def process(raw, k):
    im = Image.open(io.BytesIO(raw))
    im = im.convert("RGB") if im.mode != "RGBA" else Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
    if k == "int":  # интерьер — фото во всю ширину, только уменьшаем: 900 px хватает экрану телефона, а APK легче
        im.thumbnail((900, 900), Image.LANCZOS)
        return im, 55
    if k == "scheme":  # чертёж: белое поле → цвет панели, без кадрирования под квадрат
        im.thumbnail((1000, 1000), Image.LANCZOS)
        return bake(whiten(im)), 75
    return product_photo(im), 78


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    catalog = json.loads(re.search(r"=\s*(\{.*\});?\s*$", (WWW / "catalog.js").read_text(encoding="utf-8"), re.S).group(1))
    feed = ET.fromstring(get(SITE + "/export/products.xml", cache))
    slugs = {p.findtext("article", "").strip(): p.findtext("slug", "").strip() for p in feed.iter("product")}
    skus = [s for s in catalog if s in slugs]
    print(f"Сайт: {len(slugs)} товаров, из прайса найдено {len(skus)} из {len(catalog)}")

    pages = dict(zip(skus, ThreadPoolExecutor(4).map(lambda s: get(f"{SITE}/product/{slugs[s]}", cache), skus)))
    jobs = []  # (sku, kind, url, файл)
    for sku in skus:
        html = (pages[sku] or b"").decode("utf-8", "replace")
        n = {"shot": 0, "int": 0, "scheme": 0}
        for url, name in page_images(html, slugs[sku]):
            k = kind(name)
            n[k] += 1
            if k == "scheme" and n[k] > 1:
                continue
            jobs.append((sku, k, url, f"img/site/{sku.lower()}-{k}{n[k]}.webp"))

    # одинаковые снимки (у цветов одной модели часто общие) — один файл на всех
    raws = list(ThreadPoolExecutor(4).map(lambda j: get(j[2], cache), jobs))
    first, done, todo = {}, [], {}
    for (sku, k, url, out), raw in zip(jobs, raws):
        if not raw:
            continue
        h = hashlib.md5(raw).hexdigest()
        out = first.setdefault(h, out)
        done.append((sku, k, url, out))
        todo[out] = (k, raw)

    def run(out):
        k, raw = todo[out]
        if (WWW / out).exists():
            return out
        try:
            im, q = process(raw, k)
        except OSError as e:
            print(f"  не открылось {out}: {e}")
            return None
        im.save(WWW / out, "WEBP", quality=q, method=6)
        return out

    keep = {x for x in ThreadPoolExecutor(4).map(run, list(todo)) if x}
    done = [j for j in done if j[3] in keep]
    for f in OUT.glob("*.webp"):  # фото, которых больше нет на сайте
        if "img/site/" + f.name not in keep:
            f.unlink()

    got = {}
    for sku, k, url, out in done:
        got.setdefault(sku, {"shot": [], "int": [], "scheme": []})[k].append(out)
    for sku, g in got.items():
        e = catalog[sku]
        own = [x for x in e["images"] if not x.startswith("img/site/")]
        photo = [x for x in own if not x.endswith("-d.webp")]
        drawing = [x for x in own if x.endswith("-d.webp")]
        # ракурсы с сайта вместо мелкого фото из прайса; схема с сайта вместо чертежа из прайса
        e["images"] = (g["shot"] or photo) + g["int"] + (g["scheme"] or drawing)

    # фото из прайса, которые заменены снимками с сайта, в приложение не кладём (APK меньше);
    # import_price.py создаст их заново при следующем импорте
    used = {x for e in catalog.values() for x in e["images"]}
    for f in (WWW / "img").glob("*.webp"):
        if not f.name.startswith("color-") and "img/" + f.name not in used:
            f.unlink()

    (WWW / "catalog.js").write_text("window.CATALOG = " + json.dumps(catalog, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
    size = sum(f.stat().st_size for f in OUT.iterdir())
    total = sum(f.stat().st_size for f in (WWW / "img").rglob("*.webp"))
    print(f"С фото с сайта: {len(got)} артикулов, файлов {len(keep)}, {size / 1e6:.1f} МБ; все фото приложения {total / 1e6:.1f} МБ")
    missing = [s for s in catalog if s not in got]
    print(f"Без фото с сайта ({len(missing)}): {' '.join(missing)}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / ".cache" / "aqueduto-site")
