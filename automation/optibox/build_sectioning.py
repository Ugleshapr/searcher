#!/usr/bin/env python3
"""Extract OptiBox M sectioning rules from the 2.0 XLSX source.

Source: automation/optibox/source/optibox-m-2026-11-27.xlsx
Target: web/OptiBoxM/data.json -> "sectioning"

The workbook keeps the sectioning engine in hidden support sheets.  This
script only extracts stable lookup tables; the actual rules stay in bom.js.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_data import DEFAULT_DATA, col_to_num, load_workbook, norm  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SOURCE = Path(__file__).resolve().parent / "source" / "optibox-m-2026-11-27.xlsx"


def cell(rows: dict[int, dict[int, str]], row: int, col: str) -> str:
    return norm(rows.get(row, {}).get(col_to_num(col), ""))


def read_articles(rows: dict[int, dict[int, str]]) -> dict[str, str]:
    articles: dict[str, str] = {}
    for row_num in sorted(rows):
        art = norm(rows[row_num].get(col_to_num("A"), ""))
        name = norm(rows[row_num].get(col_to_num("B"), ""))
        if re.fullmatch(r"\d{5,6}", art) and name:
            articles[art] = name
    return articles


def read_maps(rows: dict[int, dict[int, str]]) -> tuple[dict, dict, dict, dict]:
    busbar: dict[str, dict[str, str]] = {}
    mounting: dict[str, dict[str, str]] = {}
    acb: dict[str, dict[str, str]] = {}
    terminal = {"side": {}, "rear": {}}

    for row in range(3, max(rows) + 1):
        h = cell(rows, row, "BA")
        depth = cell(rows, row, "BB")
        side = cell(rows, row, "BC")
        comp = cell(rows, row, "BD")
        tele = cell(rows, row, "BE")
        if h and depth and (side or comp or tele):
            busbar[f"{h}|{depth}"] = {"side": side, "comp": comp, "telescopic": tele}

        h = cell(rows, row, "BJ")
        depth = cell(rows, row, "BK")
        side = cell(rows, row, "BL")
        comp = cell(rows, row, "BM")
        if h and depth and (side or comp):
            mounting[f"{h}|{depth}"] = {"side": side, "comp": comp}

        width = cell(rows, row, "AL")
        depth = cell(rows, row, "AM")
        second = cell(rows, row, "AN")
        one450 = cell(rows, row, "AO")
        one600 = cell(rows, row, "AP")
        two450 = cell(rows, row, "AQ")
        two600 = cell(rows, row, "AR")
        if width and depth and second and (one450 or one600 or two450 or two600):
            acb[f"{width}|{depth}|{second}"] = {
                "one450": one450,
                "one600": one600,
                "two450": two450,
                "two600": two600,
            }

    return busbar, mounting, acb, terminal


def read_terminal_boxes(articles: dict[str, str]) -> dict[str, dict[str, str]]:
    result = {"side": {}, "rear": {}}
    for art, name in articles.items():
        match = re.match(r"Коробка коммутационная (боковая|задняя)\s+(\d+)\s*[хx]\s*250", name)
        if not match:
            continue
        kind = "side" if match.group(1) == "боковая" else "rear"
        result[kind][match.group(2)] = art
    return result


def validate(maps: tuple[dict, dict, dict, dict], articles: dict[str, str]) -> list[str]:
    errors: list[str] = []
    busbar, mounting, acb, terminal = maps
    if not busbar:
        errors.append("пустая карта ограждений сборной шины")
    if not mounting:
        errors.append("пустая карта монтажных ограждений шины")
    if not acb:
        errors.append("пустая карта ограждений ACB")
    if not terminal["side"] or not terminal["rear"]:
        errors.append("пустые карты коммутационных коробок")

    used: set[str] = set()
    for table in (busbar, mounting, acb):
        for value in table.values():
            used.update(v for v in value.values() if v)
    for table in terminal.values():
        used.update(table.values())
    for art in sorted(used):
        if art not in articles:
            errors.append(f"артикул {art} из секционных карт отсутствует в XLSX")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()

    if not args.source.exists():
        raise SystemExit(f"Нет источника: {args.source}")

    sheets = load_workbook(args.source)
    articles = read_articles(sheets["Артикулы"])
    maps = read_maps(sheets["Таблица подбора функц. блок."])
    busbar, mounting, acb, _ = maps
    terminal = read_terminal_boxes(articles)
    maps = (busbar, mounting, acb, terminal)
    errors = validate(maps, articles)
    if errors:
        for error in errors:
            print("ERROR:", error)
        return 1

    print(
        "Sectioning maps: "
        f"busbar={len(busbar)}, mounting={len(mounting)}, acb={len(acb)}, "
        f"terminal={len(terminal['side'])}+{len(terminal['rear'])}"
    )

    if args.check:
        data = json.loads(args.data.read_text(encoding="utf-8"))
        missing = [art for art in articles if art not in data.get("catalog", {})]
        if missing:
            print("В data.json не хватает артикулов:", ", ".join(missing))
            return 1
        if data.get("sectioning") != {
            "highDegrees": ["3b", "4a", "4b"],
            "busbarGuards": busbar,
            "mountingGuards": mounting,
            "acbGuards": acb,
            "terminalBoxes": terminal,
        }:
            print("sectioning в data.json не совпадает с XLSX")
            return 1
        print("OptiBox sectioning check: OK")
        return 0

    if not args.write:
        return 0

    data = json.loads(args.data.read_text(encoding="utf-8"))
    catalog = data.setdefault("catalog", {})
    for art, name in articles.items():
        catalog.setdefault(art, name)
    data["sectioning"] = {
        "highDegrees": ["3b", "4a", "4b"],
        "busbarGuards": busbar,
        "mountingGuards": mounting,
        "acbGuards": acb,
        "terminalBoxes": terminal,
    }
    args.data.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Записано:", args.data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
