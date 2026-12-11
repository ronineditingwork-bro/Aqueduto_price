"""Пересобирает www/price.js, www/catalog.js и фото www/img/ из прайса Aqueduto.

Запуск: python scripts/import_price.py "путь\\к\\Aqueduto_Прайс-лист_2026.xlsx"
Нужны openpyxl и Pillow: pip install openpyxl pillow

Лист прайса → раздел приложения (лист «Цветовая палитра» — справочник цветов, не раздел).
Группа — «Категория», подгруппа — «Коллекция». Колонки ищутся по названию: на листах их набор разный.
Фото встроены в xlsx (xl/drawings) и привязаны к ячейке: колонка «Изображение» — фото товара,
«Чертеж» — второе фото в карточке, колонка «Цвет» на листе палитры — образец цвета.
Цвета одной модели (артикул без 2 последних цифр) приложение показывает одной карточкой.
Цена берётся из «РРЦ, руб. с НДС» как есть. Повтор артикула пропускается.
"""
import io
import json
import posixpath
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path

import openpyxl
from PIL import Image, ImageChops, ImageDraw, ImageStat

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "www"
IMG = WWW / "img"
PALETTE = "Цветовая палитра"
TYPOS = {"Черный глянцеый": "Черный глянцевый", "Оружейня сталь": "Оружейная сталь"}
PANEL = (229, 229, 229)  # = --panel в www/styles.css и brightness(255/229) в www/docs.js; 230 после WebP становится 231 и вокруг фото виден квадрат
NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def clean(v):
    return re.sub(r"\s+", " ", str(v)).strip() if v is not None else ""


def file_name(sku, suffix=""):
    # имена ресурсов Android — только латиница, цифры, точка, дефис, подчёркивание
    return "img/" + re.sub(r"[^a-z0-9]+", "-", sku.lower()).strip("-") + suffix + ".webp"


def anchors(z):
    """{имя листа: {(строка, колонка) от 0: [(площадь, путь к картинке)]}} из xl/drawings."""
    wb = z.read("xl/workbook.xml").decode()
    wb_rels = dict(re.findall(r'Id="(rId\d+)"[^>]*Target="([^"]+)"', z.read("xl/_rels/workbook.xml.rels").decode()))
    out = {}
    for name, rid in re.findall(r'<sheet name="([^"]+)"[^>]*r:id="(rId\d+)"', wb):
        sheet = posixpath.normpath(posixpath.join("xl", wb_rels[rid]))
        rels_path = posixpath.join(posixpath.dirname(sheet), "_rels", posixpath.basename(sheet) + ".rels")
        if rels_path not in z.namelist():
            continue
        drawing = re.search(r'Target="([^"]*drawings/[^"]+)"', z.read(rels_path).decode())
        if not drawing:
            continue
        dpath = posixpath.normpath(posixpath.join(posixpath.dirname(sheet), drawing.group(1)))
        drels = posixpath.join(posixpath.dirname(dpath), "_rels", posixpath.basename(dpath) + ".rels")
        media = {k: posixpath.normpath(posixpath.join(posixpath.dirname(dpath), v))
                 for k, v in re.findall(r'Id="(rId\d+)"[^>]*Target="([^"]+)"', z.read(drels).decode())}
        cells = {}
        for a in re.findall(r"<xdr:(?:twoCellAnchor|oneCellAnchor)\b.*?</xdr:(?:twoCellAnchor|oneCellAnchor)>", z.read(dpath).decode(), re.S):
            emb = re.search(r'r:embed="(rId\d+)"', a)
            fr = re.search(r"<xdr:from><xdr:col>(\d+)</xdr:col>.*?<xdr:row>(\d+)</xdr:row>", a, re.S)
            if not emb or not fr or emb.group(1) not in media:
                continue  # фигуры без картинки (метки в колонке «Статус»)
            ext = re.search(r'<a:ext cx="(\d+)" cy="(\d+)"', a)
            area = int(ext.group(1)) * int(ext.group(2)) if ext else 0
            cells.setdefault((int(fr.group(2)), int(fr.group(1))), []).append((area, media[emb.group(1)]))
        out[name] = cells
    return out


def open_image(z, path):
    try:
        im = Image.open(io.BytesIO(z.read(path)))
        im.load()
    except Exception:
        return None  # .wdp (HD Photo) Pillow не читает
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, "white")
        bg.alpha_composite(im)
        im = bg
    return im.convert("RGB")


def bake(im):
    """Белый фон → цвет панели приложения (как multiply в CSS, но заранее): без mix-blend-mode прокрутка плавнее.
    В PDF на белом листе docs.js возвращает белый фильтром brightness(255/229)."""
    return ImageChops.multiply(im.convert("RGB"), Image.new("RGB", im.size, PANEL))


def whiten(im):
    """Фон снимка часто не чисто белый (240–254): дотягиваем до белого по медиане рамки в 1 px,
    иначе после заливки цветом панели вокруг товара виден квадрат."""
    im = im.convert("RGB")
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rectangle((0, 0, im.width - 1, im.height - 1), outline=255)
    bg = ImageStat.Stat(im, mask).median
    if min(bg) < 200 or min(bg) == 255:  # фон не белый (снимок в интерьере) или уже белый
        return im
    return im.point([min(255, round(v * 255 / bg[c])) for c in range(3) for v in range(256)])


def product_photo(im, size=800, pad=0.07):
    """Обрезать белые поля и поставить товар по центру белого квадрата с одинаковым отступом."""
    im = whiten(im)
    diff = ImageChops.difference(im, Image.new("RGB", im.size, "white")).convert("L").point(lambda v: 255 if v > 14 else 0)
    box = diff.getbbox()
    if box:
        im = im.crop(box)
    inner = round(size * (1 - 2 * pad))
    k = inner / max(im.size)  # мелкие фото из прайса (от 80 px) растягиваем до плитки, крупные уменьшаем
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    sq = Image.new("RGB", (size, size), "white")
    sq.paste(im, ((size - im.width) // 2, (size - im.height) // 2))
    return bake(sq)


def best(cells, key, icons):
    # в ячейке бывает несколько картинок: поверх фото унитазов лежит значок смыва «Торнадо»; берём самую крупную, значки не считаем
    pics = [p for p in cells.get(key, []) if p[1] not in icons]
    return max(pics)[1] if pics else None


def main(path):
    z = zipfile.ZipFile(path)
    pics = anchors(z)
    wb = openpyxl.load_workbook(path, data_only=True)
    IMG.mkdir(parents=True, exist_ok=True)
    for f in IMG.glob("*.webp"):
        f.unlink()

    # ---- палитра: код = 2 последние цифры артикула ----
    pal_ws = next(ws for ws in wb.worksheets if clean(ws.title) == PALETTE)
    colors, pal_cells = {}, pics.get(pal_ws.title, {})
    for n, r in enumerate(pal_ws.iter_rows(values_only=True)):
        if len(r) > 4 and r[2] is not None and clean(r[3]) and clean(r[2]) != "Код*":
            code = clean(r[2]).zfill(2)
            name = TYPOS.get(clean(r[3]), clean(r[3]))
            swatch = ""
            src = max(pal_cells.get((n, 1), []), default=(0, None))[1]
            im = src and open_image(z, src)
            if im:
                # образец — шарик (керамика) или панель термостата (металл): берём середину без белых полей, это чистый цвет
                im = im.crop(ImageChops.difference(im, Image.new("RGB", im.size, "white")).convert("L").point(lambda v: 255 if v > 14 else 0).getbbox() or (0, 0, *im.size))
                s = min(im.size) // 2
                core = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
                # медиана цвета (гравировка «40°» на панели не мешает) и лёгкий блик, как у металла и глазури
                px = sorted(core.getdata(), key=sum)
                base = px[len(px) // 2]
                g = Image.linear_gradient("L")
                im = ImageChops.add(g, g.transpose(Image.Transpose.ROTATE_90).transpose(Image.Transpose.FLIP_LEFT_RIGHT), scale=2.0).resize((96, 96))  # диагональ: светлее слева сверху
                im = Image.merge("RGB", [im.point(lambda v, c=c: max(0, min(255, round(c * (1.12 - v / 255 * 0.24))))) for c in base])
                swatch = f"img/color-{code}.webp"
                im.save(WWW / swatch, "WEBP", quality=85)
            colors[code] = {"code": code, "name": name, "type": clean(r[4]), "swatch": swatch}

    # значки, а не фото: «Торнадо» (меньше 200 px, повторяется) и круг «14 цветов» (стоит в десятках ячеек)
    uses = Counter(p for cells in pics.values() for lst in cells.values() for _, p in lst)
    icons = set()
    for p, n in uses.items():
        try:
            small = max(Image.open(io.BytesIO(z.read(p))).size) < 200
        except Exception:
            small = False
        if n >= 20 or (small and n >= 3):
            icons.add(p)
    sheets, catalog, seen, report = [], {}, {}, []
    for ws in wb.worksheets:
        if clean(ws.title) == PALETTE:
            continue
        rows = list(ws.iter_rows(values_only=True))
        head = next(i for i, r in enumerate(rows) if "Артикул" in [clean(v) for v in r])
        cols = [clean(v) for v in rows[head]]
        col = lambda *names: next((i for i, c in enumerate(cols) if any(c.startswith(n) for n in names)), None)
        c_cat, c_coll, c_sku = col("Категория"), col("Коллекция"), col("Артикул")
        c_img, c_draw, c_stat = col("Изображение"), col("Чертеж"), col("Статус")
        c_name, c_desc, c_price = col("Изделие", "Кух"), col("Описание"), col("РРЦ")
        assert None not in (c_cat, c_sku, c_name, c_price), f"{ws.title}: не нашлись колонки в {cols}"
        cells = pics.get(ws.title, {})
        groups, count, no_photo, no_price = {}, 0, [], []
        for n, r in enumerate(rows[head + 1:], start=head + 1):
            sku = clean(r[c_sku]) if c_sku < len(r) else ""
            if not sku:
                continue
            if sku in seen:
                report.append(f"  повтор {sku} на листе «{ws.title}» (уже есть на «{seen[sku]}») — пропущен")
                continue
            seen[sku] = ws.title
            price = r[c_price]
            rub = round(float(price), 2) if isinstance(price, (int, float)) else None
            desc = str(r[c_desc]).strip() if c_desc is not None and r[c_desc] else ""
            item = {"sku": sku, "name": clean(r[c_name]), "unit": "шт", "rub": rub,
                    "sub": clean(r[c_coll]) if c_coll is not None else ""}
            if c_stat is not None and clean(r[c_stat]):
                item["status"] = clean(r[c_stat])
            code = sku[-2:]
            if code.isdigit() and code in colors and clean(r[c_cat]) != "Комплект":  # у комплектов номера, а не цвета
                # цвета одной модели — одна карточка: модель = артикул без кода цвета
                item["color"] = colors[code]["name"]
                item["model"] = sku[:-2]
            groups.setdefault(clean(r[c_cat]), []).append(item)
            count += 1
            if rub is None:
                no_price.append(sku)

            entry = {"title": item["name"], "text": "", "images": [], "docs": [], "specs": []}
            lines = [clean(x) for x in desc.split("\n") if clean(x)]
            if lines and lines[0].startswith("Включает"):
                entry["kit"] = [x for x in re.split(r"[\s,;]+", " ".join(lines)[len("Включает:"):]) if x]
            else:
                feats = []
                for x in lines:
                    k, sep, v = x.partition(":")
                    if sep and v.strip() and len(k) < 60:
                        entry["specs"].append([k.strip(), v.strip()])
                    else:
                        feats.append(x)
                entry["text"] = "\n".join(feats)
            for c, suffix in ((c_img, ""), (c_draw, "-d")):
                src = c is not None and best(cells, (n, c), icons)
                im = src and open_image(z, src)
                if im:
                    out = file_name(sku, suffix)
                    product_photo(im).save(WWW / out, "WEBP", quality=80, method=6)
                    entry["images"].append(out)
            if not entry["images"]:
                no_photo.append(sku)
            catalog[sku] = entry
        # подгруппы — одним блоком, в порядке первого появления
        out_groups = []
        for g, items in groups.items():
            order = list(dict.fromkeys(i["sub"] for i in items))
            out_groups.append({"name": g, "items": sorted(items, key=lambda i: order.index(i["sub"]))})
        sheets.append({"name": clean(ws.title), "title": "Прайс-лист Aqueduto 2026, РРЦ с НДС", "groups": out_groups})
        print(f"{clean(ws.title)}: {count} позиций, без своего фото {len(no_photo)}, без цены {len(no_price)}{': ' + ', '.join(no_price) if no_price else ''}")

    # цветной вариант без своего фото — фото той же модели в другом цвете (артикул без 2 последних цифр)
    by_model = {}
    for sku, e in catalog.items():
        if e["images"] and sku[-2:].isdigit():
            by_model.setdefault(sku[:-2], e["images"])
    for sku, e in catalog.items():
        if not e["images"] and sku[:-2] in by_model:
            e["images"] = list(by_model[sku[:-2]])
            report.append(f"  {sku}: своего фото нет, взято фото модели")
        elif not e["images"]:
            report.append(f"  {sku}: нет фото")

    # название модели — название первого варианта без цвета в конце
    names = {c["name"].lower() for c in colors.values()} | {"мокка-мусс матовый", "лифованное золото", "лифованный никель"}
    for s_ in sheets:
        for g in s_["groups"]:
            first = {}
            for i in g["items"]:
                if "model" in i:
                    first.setdefault(i["model"], i["name"])
                    tail = re.compile(r"[,\s]+(" + "|".join(map(re.escape, sorted(names, key=len, reverse=True))) + r")\s*$", re.I)
                    i["base"] = tail.sub("", first[i["model"]])

    # состав комплекта: только артикулы, которые есть в прайсе
    for e in catalog.values():
        if "kit" in e:
            missing = [s for s in e["kit"] if s not in catalog]
            if missing:
                report.append(f"  в составе комплекта {e['title'][:40]}… нет в прайсе: {', '.join(missing)}")
    print("\n".join(report))

    price = {"sheets": sheets, "colors": list(colors.values())}
    (WWW / "price.js").write_text("window.PRICE = " + json.dumps(price, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
    (WWW / "catalog.js").write_text("window.CATALOG = " + json.dumps(catalog, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
    total = sum(len(g["items"]) for s in sheets for g in s["groups"])
    size = sum(f.stat().st_size for f in IMG.iterdir())
    print(f"Итого {total} позиций, {len(colors)} цветов, фото {len(list(IMG.iterdir()))} файлов, {size / 1e6:.1f} МБ")


if __name__ == "__main__":
    main(sys.argv[1])
