"""Обновляет остатки в www/stock.js.

Запуск:
  python scripts/import_stock.py "Керамика 11-12-2026.xlsx" "Смесители и души 11-12-2026.xlsx"
  python scripts/import_stock.py            — из папки на Яндекс Диске (ссылка в переменной YADISK_URL)

Из выгрузки берутся только «Артикул» и «Доступный остаток» (закупочные цены в приложение не попадают).
Файлов может быть несколько: «Керамика …», «Смесители и души …». Из файлов с одинаковым названием
(без даты) берётся самый свежий, остатки из разных файлов складываются в один склад.
Дата остатков — из названия файла (11-12-2026), иначе дата изменения файла.
В приложение попадают только артикулы из прайса; артикулов, которых нет в выгрузке, на складе нет.
"""
import datetime
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl

OUT = Path(__file__).resolve().parent.parent / "www" / "stock.js"
STORE = "Склад"
DATE = re.compile(r"(\d{2})[-.](\d{2})[-.](\d{4})")


def read(data):
    """{артикул: остаток} из выгрузки (bytes)."""
    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    stock = {}
    for ws in wb.worksheets:
        rows = ws.iter_rows(values_only=True)
        for head in rows:
            head = [str(v).strip() if v is not None else "" for v in head]
            if "Артикул" in head:
                break
        else:
            continue
        sku = head.index("Артикул")
        qty = next((i for i, c in enumerate(head) if c.startswith("Доступный остаток") or c == "Доступно"), None)
        if qty is None:
            continue
        for r in rows:
            if sku < len(r) and r[sku]:
                v = r[qty] if qty < len(r) else None
                n = v if isinstance(v, (int, float)) else int((re.search(r"\d+", str(v or "")) or [0])[0])
                stock.setdefault(str(r[sku]).strip(), int(n))
    assert stock, "В файле нет колонок «Артикул» и «Доступный остаток»"
    return stock


def yadisk(url):
    """Файлы Excel из папки по публичной ссылке Яндекс Диска (API для публичных ресурсов, без токена)."""
    api = "https://cloud-api.yandex.net/v1/disk/public/resources?limit=200&public_key=" + urllib.parse.quote(url, safe="")
    res = json.load(urllib.request.urlopen(api, timeout=60))
    for f in res.get("_embedded", {}).get("items", []) if res.get("type") == "dir" else [res]:
        if f.get("type") == "file" and f["name"].lower().endswith((".xlsx", ".xlsm")):
            yield f["name"], datetime.datetime.fromisoformat(f["modified"]), urllib.request.urlopen(f["file"], timeout=120).read()


def local(paths):
    for p in map(Path, paths):
        yield p.name, datetime.datetime.fromtimestamp(p.stat().st_mtime), p.read_bytes()


def when(name, modified):
    m = DATE.search(name)
    return datetime.datetime(int(m[3]), int(m[2]), int(m[1])) if m else modified.replace(tzinfo=None)


def main(paths):
    files = list(local(paths) if paths else yadisk(os.environ["YADISK_URL"]))
    newest = {}
    for name, modified, data in files:
        kind = DATE.sub("", Path(name).stem).strip(" -_")  # «AQUEDUTO - Керамика 11-12-2026» → «AQUEDUTO - Керамика»
        d = when(name, modified)
        if kind not in newest or d >= newest[kind][0]:
            newest[kind] = (d, name, data)
    stock, dates = {}, []
    for kind, (d, name, data) in sorted(newest.items()):
        try:
            part = read(data)
        except Exception as e:  # noqa: BLE001 — другой Excel в папке
            print(f"пропущен «{name}»: {e}")
            continue
        print(f"«{name}»: {len(part)} артикулов")
        stock.update(part)
        dates.append(d)
    assert stock, "Файлов с остатками не найдено"

    src = (OUT.parent / "price.js").read_text(encoding="utf-8")
    price = json.loads(src[src.index("{"): src.rindex("}") + 1])
    wanted = {i["sku"] for s in price["sheets"] for g in s["groups"] for i in g["items"]}
    found = {k: v for k, v in stock.items() if k in wanted}
    assert len(found) > 20, f"Совпало с прайсом только {len(found)} артикулов — проверьте файлы"
    extra = sorted(set(stock) - wanted)
    if extra:
        print(f"нет в прайсе ({len(extra)}): {', '.join(extra[:15])}{' …' if len(extra) > 15 else ''}")
    data = {"stores": [{"name": STORE, "date": max(dates).strftime("%d.%m.%Y"), "items": found}]}
    OUT.write_text("window.STOCK = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    print(f"{OUT.name}: {len(found)} артикулов из прайса, {sum(v > 0 for v in found.values())} в наличии, дата {data['stores'][0]['date']}")


if __name__ == "__main__":
    main(sys.argv[1:])
