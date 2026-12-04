#!/usr/bin/env python3
"""Compare the site BOM with the Excel sectioning workbook.

Usage:
  python3 automation/optibox/compare_xlsx.py --write
  python3 automation/optibox/compare_xlsx.py --limit 100

Requires: pycel, openpyxl (dev-only).
"""
from __future__ import annotations

import argparse
import ast
import csv
import json
import re
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

# pycel 1.0b30 uses ast.Str, removed in Python 3.12+.
if not hasattr(ast, "Str"):
    ast.Str = lambda s: ast.Constant(value=s)  # type: ignore[attr-defined]
if not hasattr(ast, "Num"):
    ast.Num = lambda n: ast.Constant(value=n)  # type: ignore[attr-defined]
if not hasattr(ast, "NameConstant"):
    ast.NameConstant = lambda v: ast.Constant(value=v)  # type: ignore[attr-defined]

from pycel import ExcelCompiler  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent / "source" / "optibox-m-2026-11-27.xlsx"
DATA = Path(__file__).resolve().parents[2] / "web" / "OptiBoxM" / "data.json"
NODE = Path(__file__).resolve().parent / "compare_bom_node.mjs"
REPORT_DIR = Path(__file__).resolve().parent / "reports"

S = "'Автоподбор (секц.)'"
OUT = "'ххх'"
HEIGHT_ROW = {150: 9, 200: 10, 250: 11, 300: 12, 350: 13, 400: 14, 450: 15, 500: 16, 550: 17, 600: 18}


def norm_qty(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    return None


def art_str(value):
    text = str(value or "").strip()
    return text if re.fullmatch(r"\d{5,6}", text) else ""


class ExcelSectioning:
    def __init__(self, path: Path):
        self.xl = ExcelCompiler(str(path))
        self.inputs = [f"{S}!{col}{row}" for row in range(9, 23) for col in ("C", "D")]
        self.inputs += [f"{OUT}!D{row}" for row in range(2, 9)]
        self.inputs += [f"{S}!{c}{r}" for c, r in (
            ("B", 3), ("C", 3), ("D", 3), ("E", 3),
            ("B", 5), ("C", 5), ("D", 5), ("E", 5),
            ("B", 7), ("C", 7), ("D", 7), ("E", 7)
        )]
        self._warm()

    def _eval(self, address):
        try:
            return self.xl.evaluate(address)
        except Exception:
            return None

    def _warm(self):
        for address in self.inputs:
            self._eval(address)
        for row in range(23, 199):
            for col in ("H", "I", "K"):
                self._eval(f"{OUT}!{col}{row}")

    def set(self, address, value):
        self._eval(address)
        self.xl.set_value(address, value)

    def evaluate(self, inputs: dict[str, object]) -> dict[str, float]:
        for address in self.inputs:
            self.set(address, 0)
        for address, value in inputs.items():
            self.set(address, value)
        self.xl.recalculate()
        items: dict[str, float] = {}
        for row in range(23, 199):
            qty = norm_qty(self._eval(f"{OUT}!I{row}"))
            art = art_str(self._eval(f"{OUT}!K{row}"))
            if qty is None or qty == 0 or not art:
                continue
            items[art] = items.get(art, 0.0) + qty
        return items


def tier_counts(tiers, acb=False, acb_height=600):
    counts: dict[tuple[str, int], float] = defaultdict(float)
    for tier in tiers:
        typ = tier.get("type")
        height = int(tier.get("height") or 0)
        if typ in ("blind", "perf", "sectional_door") and height in HEIGHT_ROW:
            counts[("C", HEIGHT_ROW[height])] += 1
            counts[("D", HEIGHT_ROW[height])] += 1
        elif typ == "partial_mp" and height in HEIGHT_ROW:
            counts[("D", HEIGHT_ROW[height])] += 1
        elif typ == "din150":
            counts[("C", 19)] += 1
            counts[("D", 19)] += 1
        elif typ == "din200":
            counts[("C", 20)] += 1
            counts[("D", 20)] += 1
        elif typ == "acb":
            counts[("C", 21 if int(tier.get("height") or 0) == 450 else 22)] += 1
    if acb:
        counts[("C", 21 if acb_height == 450 else 22)] += 1
    return counts


def make_case(case_id, frame, degree, service, system, tiers, cable_width=0,
              second_depth=0, bus_width=0, cable_cabinet_width=0, acb=False, acb_height=600, fb_depth=None):
    h, w, d = frame
    fb_depth = fb_depth or (400 if d <= 500 else 600)
    door_type = "sectional" if system == "external" else "solid"
    has_acb = acb or any((tier.get("type") == "acb") for tier in tiers)
    site_tiers = list(tiers)
    if system == "external":
        site_tiers = [
            {**tier, "type": "sectional_door"} if tier.get("type") in ("blind", "perf") else tier
            for tier in site_tiers
        ]
    config = {
        "mode": "pro",
        "h": h, "w": w, "d": d, "plinth": "100",
        "fbDepth": fb_depth,
        "mountingType": "modular",
        "doorType": door_type,
        "sectioningForm": degree,
        "sectioningService": "both" if service == "both" else "front",
        "cableWidth": cable_width,
        "secondCabinetDepth": second_depth if service == "both" else 0,
        "busCabinetWidth": bus_width if service == "front" else 0,
        "cableCabinetWidth": cable_cabinet_width if service == "front" else 0,
        "acb": has_acb,
        "acbHeight": acb_height,
        "tiers": site_tiers,
    }
    inputs = {
        f"{S}!B3": h, f"{S}!C3": w, f"{S}!D3": d, f"{S}!E3": 100,
        f"{S}!B5": "2x" if service == "both" else "1x",
        f"{S}!C5": degree,
        f"{S}!D5": fb_depth,
        f"{S}!E5": cable_width if cable_width else "Нет",
        f"{S}!B7": "Внешняя" if system == "external" else "Внутренняя",
        f"{S}!C7": second_depth if second_depth and service == "both" else "Нет",
        f"{S}!D7": bus_width if bus_width and service == "front" else "Нет",
        f"{S}!E7": cable_cabinet_width if cable_cabinet_width and service == "front" else "Нет",
        f"{OUT}!D8": 1,
    }
    for (col, row), qty in tier_counts(tiers, False, acb_height).items():
        inputs[f"{S}!{col}{row}"] = qty
    return {"id": case_id, "config": config, "excel": inputs}


def valid_cable(width, cable):
    if not cable:
        return True
    rest = width - cable
    return rest >= 400 and rest in (400, 600, 800, 1000, 1200)


def block_sets():
    return {
        "empty": [],
        "mix_200_300": [
            {"type": "blind", "height": 200}, {"type": "blind", "height": 200},
            {"type": "blind", "height": 200}, {"type": "blind", "height": 200},
            {"type": "blind", "height": 300}, {"type": "blind", "height": 300},
        ],
        "mix_300_400": [
            {"type": "blind", "height": 300}, {"type": "blind", "height": 300},
            {"type": "blind", "height": 400}, {"type": "blind", "height": 400},
        ],
        "single_600": [{"type": "blind", "height": 600}],
        "din": [
            {"type": "din150", "height": 150}, {"type": "din150", "height": 150},
            {"type": "din200", "height": 200}, {"type": "din200", "height": 200},
        ],
        "acb": [{"type": "acb", "height": 600}, {"type": "blind", "height": 300}],
        "partial": [{"type": "partial_mp", "height": 300}, {"type": "blind", "height": 300}],
    }


def build_cases(limit=None):
    frames = [
        (1800, 600, 600), (2000, 600, 400), (2000, 600, 600),
        (2000, 800, 600), (2000, 1000, 600), (2200, 1200, 800),
    ]
    degrees = ["2a", "3a", "3b", "4a", "4b"]
    services = ["front", "both"]
    systems = ["internal", "external"]
    cases = []

    # Core: one mixed block set, different frames, depths and sectioning.
    blocks = block_sets()["mix_200_300"]
    for frame in frames:
        depths = [400, 600] if frame[2] >= 600 else [400]
        for fb in depths:
            for degree in degrees:
                for service in services:
                    for system in systems:
                        cases.append(make_case(
                            f"core|{frame[0]}x{frame[1]}x{frame[2]}|fb{fb}|{degree}|{service}|{system}",
                            frame, degree, service, system, blocks,
                            second_depth=600 if service == "both" else 0,
                            fb_depth=fb))

    # Feature: all block sets, cable compartment and added cabinets.
    frame = (2000, 800, 600)
    extra_variants = [("none", 0, 0), ("bus400", 400, 0), ("cable400", 0, 400)]
    for degree in ["3a", "3b", "4b"]:
        for service in services:
            for system in systems:
                for name, tiers in block_sets().items():
                    for cable in [0, 200, 400]:
                        if not valid_cable(frame[1], cable):
                            continue
                        for extra_name, bus, cable_cabinet in extra_variants:
                            extra = {}
                            if service == "both":
                                extra["second_depth"] = 600
                            else:
                                extra["bus_width"] = bus
                                extra["cable_cabinet_width"] = cable_cabinet
                            cases.append(make_case(
                                f"feature|{name}|{degree}|{service}|{system}|cable{cable}|{extra_name}",
                                frame, degree, service, system, tiers,
                                cable_width=cable, fb_depth=400, **extra))
    # Deduplicate by id.
    unique = {}
    for case in cases:
        unique[case["id"]] = case
    cases = list(unique.values())
    if limit:
        cases = cases[:limit]
    return cases


def run_site(cases):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
        json.dump([{"id": c["id"], "config": c["config"]} for c in cases], handle)
        path = handle.name
    try:
        out = subprocess.check_output(["node", str(NODE), path], cwd=str(ROOT), text=True)
        return {item["id"]: item for item in json.loads(out)}
    finally:
        Path(path).unlink(missing_ok=True)


_DB = None


def _db():
    global _DB
    if _DB is None:
        _DB = json.loads(DATA.read_text(encoding="utf-8"))
    return _DB


def _subtract(items, art):
    if art and items.get(art):
        items[art] -= 1
        if items[art] <= 0:
            items.pop(art, None)


def normalize_expected(case, items):
    """Apply engineering decisions that intentionally differ from the workbook."""
    config = case["config"]
    if config.get("sectioningService") == "both" and config.get("secondCabinetDepth"):
        # The second cabinet shares side panels and side plinth panels with the first.
        # Excel adds separate sets to the added cabinet; the site assigns one set to the first.
        db = _db()
        h, w, d = config["h"], config["w"], config["d"]
        second_d = config["secondCabinetDepth"]
        main_frame = db.get("frames", {}).get(f"{h}x{w}x{d}", {})
        second_frame = db.get("frames", {}).get(f"{h}x{w}x{second_d}", {})
        _subtract(items, second_frame.get("side_panels") or main_frame.get("side_panels"))
        plinth = db.get("plinth", {}).get("panels_" + str(config.get("plinth", "100")), {})
        _subtract(items, plinth.get(str(second_d)) or plinth.get(str(d)))
    return items


def fmt(value):
    return f"{value:.2f}".rstrip("0").rstrip(".") if isinstance(value, float) else str(value)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--filter", default=None, help="only cases whose id contains this text")
    parser.add_argument("--write", action="store_true", help="write Markdown/CSV report")
    args = parser.parse_args()

    cases = build_cases(args.limit)
    if args.filter:
        cases = [case for case in cases if args.filter in case["id"]]
    site = run_site(cases)
    excel = ExcelSectioning(SOURCE)
    rows = []
    aggregates = defaultdict(lambda: {"missing": 0, "extra": 0, "diff": 0, "cases": 0})
    for case in cases:
        ex_items = normalize_expected(case, excel.evaluate(case["excel"]))
        site_items = site[case["id"]]["items"]
        arts = sorted(set(ex_items) | set(site_items))
        for art in arts:
            ex_qty = ex_items.get(art, 0)
            site_qty = site_items.get(art, 0)
            if ex_qty == site_qty:
                continue
            kind = "missing" if site_qty == 0 else "extra" if ex_qty == 0 else "diff"
            rows.append({
                "case": case["id"], "art": art, "excel": ex_qty, "site": site_qty, "kind": kind
            })
            agg = aggregates[art]
            agg[kind] += 1
            agg["cases"] += 1

    print(f"Cases: {len(cases)}")
    print(f"Cases with diffs: {len(set(r['case'] for r in rows))}")
    print(f"Diff rows: {len(rows)}")
    print("Top articles by case count:")
    for art, agg in sorted(aggregates.items(), key=lambda item: (-item[1]["cases"], item[0]))[:30]:
        print(f"  {art}: cases={agg['cases']} missing={agg['missing']} extra={agg['extra']} qty={agg['diff']}")

    if args.write:
        REPORT_DIR.mkdir(parents=True, exist_ok=True)
        csv_path = REPORT_DIR / "sectioning-diff.csv"
        with csv_path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=["case", "art", "excel", "site", "kind"])
            writer.writeheader()
            writer.writerows(rows)
        md = ["# OptiBox M: сравнение Excel ↔ сайт", ""]
        md.append(f"- Кейсов: {len(cases)}")
        md.append(f"- Кейсов с расхождениями: {len(set(r['case'] for r in rows))}")
        md.append(f"- Строк расхождений: {len(rows)}")
        md.append("")
        md.append("## Сводка по артикулам")
        md.append("")
        md.append("| Артикул | Кейсов | Нет на сайте | Лишнее на сайте | Разное кол-во |")
        md.append("|---|---:|---:|---:|---:|")
        for art, agg in sorted(aggregates.items(), key=lambda item: (-item[1]["cases"], item[0])):
            md.append(f"| {art} | {agg['cases']} | {agg['missing']} | {agg['extra']} | {agg['diff']} |")
        md.append("")
        md.append("## Первые 300 расхождений")
        md.append("")
        md.append("| Кейс | Артикул | Excel | Сайт | Тип |")
        md.append("|---|---|---:|---:|---|")
        for row in rows[:300]:
            md.append(f"| {row['case']} | {row['art']} | {fmt(row['excel'])} | {fmt(row['site'])} | {row['kind']} |")
        (REPORT_DIR / "sectioning-diff.md").write_text("\n".join(md) + "\n", encoding="utf-8")
        print("Reports:", csv_path, REPORT_DIR / "sectioning-diff.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
