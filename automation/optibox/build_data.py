#!/usr/bin/env python3
"""Проверка и синхронизация данных OptiBox M с XLSX подбора.

Источник: automation/optibox/source/optibox-m-2026-11-27.xlsx
Приёмник: web/OptiBoxM/data.json

Использование:
  python3 automation/optibox/build_data.py --check
  python3 automation/optibox/build_data.py --write
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA = ROOT / "web" / "OptiBoxM" / "data.json"
DEFAULT_SOURCE = Path(__file__).resolve().parent / "source" / "optibox-m-2026-11-27.xlsx"

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

# XLSX «Таблица подбора» содержит три известные ошибки: для 1600×800/1000/1200
# при глубине 600 указана боковая панель 1600×800 (419647) вместо 1600×600
# (419646). Каталог и лист «Артикулы» подтверждают 419646.
LOOKUP_OVERRIDES = {
    "1600800600": {"side_panels": "419646"},
    "16001000600": {"side_panels": "419646"},
    "16001200600": {"side_panels": "419646"},
}

# Артикул из наличия, которого нет в листе «Артикулы» XLSX.
EXTRA_CATALOG = {"234389"}

FRAME_FIELDS = {
    "roof_base": "Дно+крыша",
    "posts": "Стойки",
    "door": "Дверь",
    "rear_panel": "Задняя панель",
    "side_panels": "Боковые панели",
}


def norm(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").replace("\ufeff", "")).strip()


def col_to_num(ref: str) -> int:
    letters = re.match(r"([A-Z]+)", ref).group(1)
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n


def read_sheet(zf: zipfile.ZipFile, path: str, shared: list[str]) -> dict[int, dict[int, str]]:
    root = ET.fromstring(zf.read(path))
    rows: dict[int, dict[int, str]] = {}
    for row in root.iter(f"{{{NS['m']}}}row"):
        row_num = int(row.get("r"))
        cells: dict[int, str] = {}
        for c in row.findall("m:c", NS):
            ref = c.get("r") or ""
            col = col_to_num(ref) if ref else 0
            ctype = c.get("t")
            v = c.find("m:v", NS)
            is_el = c.find("m:is", NS)
            if ctype == "s" and v is not None:
                value = shared[int(v.text)]
            elif ctype == "inlineStr" and is_el is not None:
                value = "".join(t.text or "" for t in is_el.iter(f"{{{NS['m']}}}t"))
            elif v is not None:
                value = v.text or ""
            else:
                value = ""
            cells[col] = value
        rows[row_num] = cells
    return rows


def load_workbook(path: Path) -> dict[str, dict[int, dict[int, str]]]:
    zf = zipfile.ZipFile(path)
    shared: list[str] = []
    if "xl/sharedStrings.xml" in zf.namelist():
        root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
        for si in root.findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter(f"{{{NS['m']}}}t")))
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    rel_map = {r.get("Id"): r.get("Target") for r in rels}
    sheets: dict[str, dict[int, dict[int, str]]] = {}
    for sh in wb.find("m:sheets", NS):
        name = sh.get("name")
        rid = sh.get(f"{{{NS['r']}}}id")
        target = rel_map[rid]
        sheet_path = target.lstrip("/")
        if not sheet_path.startswith("xl/"):
            sheet_path = "xl/" + sheet_path
        sheets[name] = read_sheet(zf, sheet_path, shared)
    return sheets


def find_header(rows: dict[int, dict[int, str]], required: set[str]) -> tuple[int, dict[str, int]]:
    for row_num in sorted(rows):
        values = {norm(v): col for col, v in rows[row_num].items()}
        if required.issubset(values):
            return row_num, values
    raise RuntimeError(f"Не найдена строка заголовков: {sorted(required)}")


def read_articles(sheets: dict[str, dict[int, dict[int, str]]]) -> dict[str, str]:
    rows = sheets["Артикулы"]
    header_num, header = find_header(rows, {"Код КЭАЗ", "Краткое наименование КЭАЗ"})
    articles: dict[str, str] = {}
    for row_num in sorted(rows):
        if row_num <= header_num:
            continue
        art = norm(rows[row_num].get(header["Код КЭАЗ"], ""))
        name = norm(rows[row_num].get(header["Краткое наименование КЭАЗ"], ""))
        if re.fullmatch(r"\d{5,6}", art) and name:
            articles[art] = name
    return articles


def read_frames(sheets: dict[str, dict[int, dict[int, str]]]) -> dict[str, dict[str, object]]:
    rows = sheets["Таблица подбора"]
    header_num, header = find_header(rows, {"Код", "высота", "ширина", "глубина", *FRAME_FIELDS.values()})
    frames: dict[str, dict[str, object]] = {}
    for row_num in sorted(rows):
        if row_num <= header_num:
            continue
        cells = rows[row_num]
        code = norm(cells.get(header["Код"], ""))
        if not re.fullmatch(r"\d{9,12}", code):
            continue
        h = int(float(norm(cells.get(header["высота"], "0")) or 0))
        w = int(float(norm(cells.get(header["ширина"], "0")) or 0))
        d = int(float(norm(cells.get(header["глубина"], "0")) or 0))
        if not (h and w and d):
            continue
        frame: dict[str, object] = {"height": h, "width": w, "depth": d}
        for field, column in FRAME_FIELDS.items():
            value = norm(cells.get(header[column], ""))
            if code in LOOKUP_OVERRIDES and field in LOOKUP_OVERRIDES[code]:
                value = LOOKUP_OVERRIDES[code][field]
            frame[field] = value
        frames[f"{h}x{w}x{d}"] = frame
    return frames


def read_external_front_panels_perf(articles: dict[str, str]) -> dict[str, dict[str, str]]:
    result: dict[str, dict[str, str]] = {}
    for art, name in articles.items():
        if not name.startswith("Панель лицевая перфорированная"):
            continue
        match = re.search(r"(\d+)\s*[хx]\s*(\d+)", name)
        if not match:
            continue
        h, w = str(int(match.group(1))), str(int(match.group(2)))
        result.setdefault(w, {})[h] = art
    return result


def walk_arts(value, out: set[str]) -> None:
    if isinstance(value, dict):
        for item in value.values():
            walk_arts(item, out)
    elif isinstance(value, list):
        for item in value:
            walk_arts(item, out)
    elif isinstance(value, str) and re.fullmatch(r"\d{5,6}", value):
        out.add(value)


def check(data: dict, articles: dict[str, str], frames: dict[str, dict], perf: dict) -> list[str]:
    errors: list[str] = []
    catalog = data.get("catalog", {})
    data_frames = data.get("frames", {})

    for art, name in catalog.items():
        if art in EXTRA_CATALOG:
            continue
        if art not in articles:
            errors.append(f"каталог: артикул {art} отсутствует в XLSX")
        elif norm(name) != norm(articles[art]):
            errors.append(f"каталог {art}: «{name}» ≠ «{articles[art]}»")
    for art, name in articles.items():
        if art not in catalog:
            errors.append(f"XLSX: артикул {art} отсутствует в data.json")

    missing_frames = sorted(set(frames) - set(data_frames))
    extra_frames = sorted(set(data_frames) - set(frames))
    for key in missing_frames:
        errors.append(f"нет каркаса {key}")
    for key in extra_frames:
        errors.append(f"лишний каркас {key}")
    for key in sorted(set(frames) & set(data_frames)):
        expected = frames[key]
        actual = data_frames[key]
        for field, value in expected.items():
            if actual.get(field) != value:
                errors.append(f"каркас {key}: {field} = {actual.get(field)}, ожидается {value}")

    referenced: set[str] = set()
    walk_arts(data, referenced)
    for art in sorted(referenced):
        if art not in catalog:
            errors.append(f"артикул {art} используется, но отсутствует в catalog")

    actual_perf = data.get("external_front_panels_perf", {})
    if actual_perf != perf:
        errors.append("external_front_panels_perf не совпадает с XLSX")

    for h in ("1800", "2000", "2200"):
        if h not in data.get("cable_compartment", {}).get("doors", {}) or "600" not in data["cable_compartment"]["doors"][h]:
            errors.append(f"кабельный отсек: нет двери 600 для высоты {h}")

    seen: dict[str, str] = {}
    for art, name in catalog.items():
        text = norm(name)
        if not text:
            errors.append(f"каталог {art}: пустое название")
        if re.search(r"[\ufeff\u200b-\u200d\x00-\x1f]", name):
            errors.append(f"каталог {art}: недопустимый символ")
        if text in seen:
            errors.append(f"каталог: одинаковое название у {seen[text]} и {art}")
        seen[text] = art

    return errors


def write_data(data: dict, articles: dict[str, str], frames: dict[str, dict], perf: dict) -> None:
    catalog = data.setdefault("catalog", {})
    for art, name in articles.items():
        if art not in EXTRA_CATALOG:
            catalog[art] = name
    for key, frame in frames.items():
        data.setdefault("frames", {})[key] = frame
    data["external_front_panels_perf"] = perf


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="только проверить data.json")
    parser.add_argument("--write", action="store_true", help="синхронизировать data.json с XLSX")
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA)
    args = parser.parse_args()

    if not args.check and not args.write:
        parser.error("укажите --check или --write")
    if not args.source.exists():
        raise SystemExit(f"Нет источника: {args.source}")

    sheets = load_workbook(args.source)
    articles = read_articles(sheets)
    frames = read_frames(sheets)
    perf = read_external_front_panels_perf(articles)
    data = json.loads(args.data.read_text(encoding="utf-8"))

    errors = check(data, articles, frames, perf)
    if args.check:
        if errors:
            print("OptiBox data check: ошибки")
            for error in errors:
                print(" -", error)
            return 1
        print(f"OptiBox data check: OK ({len(articles)} артикулов, {len(frames)} каркасов)")
        return 0

    write_data(data, articles, frames, perf)
    args.data.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"OptiBox data: записано ({len(articles)} артикулов, {len(frames)} каркасов)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
