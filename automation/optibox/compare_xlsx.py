#!/usr/bin/env python3
"""Compare the site BOM with the Excel sectioning workbook.

The workbook `Автоподбор (секц.)` is the reference for Standard/PRO.
Basic (`Автоподбор (станд.)`) and the hidden FB calculator are out of scope.

Usage:
  python3 automation/optibox/compare_xlsx.py --write
  python3 automation/optibox/compare_xlsx.py --check
  python3 automation/optibox/compare_xlsx.py --filter 2000x800x600
  python3 automation/optibox/compare_xlsx.py --jobs 8

Requires: pycel, openpyxl (dev-only).
"""
from __future__ import annotations

import argparse
import ast
import csv
import gzip
import hashlib
import json
import math
import os
import re
import subprocess
import tempfile
from collections import Counter, defaultdict
from multiprocessing import Pool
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
GOLDEN = REPORT_DIR / "sectioning-expected.json.gz"

S = "'Автоподбор (секц.)'"
OUT = "'ххх'"
HEIGHT_ROW = {150: 9, 200: 10, 250: 11, 300: 12, 350: 13, 400: 14, 450: 15, 500: 16, 550: 17, 600: 18}
ALL_DEGREES = ["1", "2a", "2b", "3a", "3b", "4a", "4b"]
SECTION_WIDTHS = [400, 600, 800, 1000, 1200]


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


def tier_counts(tiers, acb_height=600):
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
    return counts


def make_case(case_id, frame, degree, service, system, tiers, cable_width=0,
              second_depth=0, bus_width=0, cable_cabinet_width=0,
              acb=False, acb_height=None, fb_depth=None, plinth="100"):
    h, w, d = frame
    fb_depth = fb_depth or (400 if d <= 500 else 600)
    door_type = "sectional" if system == "external" else "solid"
    has_acb = acb or any((tier.get("type") == "acb") for tier in tiers)
    if acb_height is None:
        acb_height = next((int(t.get("height") or 600) for t in tiers if t.get("type") == "acb"), 600)
    site_tiers = list(tiers)
    if system == "external":
        site_tiers = [
            {**tier, "type": "sectional_door"} if tier.get("type") in ("blind", "perf") else tier
            for tier in site_tiers
        ]
    config = {
        "mode": "pro",
        "h": h, "w": w, "d": d, "plinth": str(plinth),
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
        "acbHeight": acb_height if acb_height in (450, 600) else 600,
        "tiers": site_tiers,
    }
    inputs = {
        f"{S}!B3": h, f"{S}!C3": w, f"{S}!D3": d, f"{S}!E3": int(plinth),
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
    for (col, row), qty in tier_counts(tiers, config["acbHeight"]).items():
        inputs[f"{S}!{col}{row}"] = qty
    return {"id": case_id, "config": config, "excel": inputs}


def valid_cable(width, cable):
    if not cable:
        return True
    rest = width - cable
    return rest >= 400 and rest in SECTION_WIDTHS


def block_sum(tiers):
    return sum(int(t.get("height") or 0) for t in tiers)


def valid_blocks(tiers, h):
    return block_sum(tiers) <= max(h - 400, 0)


def bs(*specs):
    return [{"type": typ, "height": height} for typ, height in specs]


def block_sets():
    sets = {"empty": []}
    for height in range(150, 601, 50):
        sets[f"single_{height}"] = bs(("blind", height))
    sets.update({
        "four_200": bs(("blind", 200), ("blind", 200), ("blind", 200), ("blind", 200)),
        "five_200": bs(*[("blind", 200)] * 5),
        "six_200": bs(*[("blind", 200)] * 6),
        "mix_200_300": bs(
            ("blind", 200), ("blind", 200), ("blind", 200), ("blind", 200),
            ("blind", 300), ("blind", 300),
        ),
        "mix_300_400": bs(("blind", 300), ("blind", 300), ("blind", 400), ("blind", 400)),
        "mixed_5": bs(("blind", 150), ("blind", 200), ("blind", 250), ("blind", 300), ("blind", 350)),
        "mixed_6": bs(
            ("blind", 150), ("blind", 200), ("blind", 250),
            ("blind", 300), ("blind", 350), ("blind", 400),
        ),
        "max_fill": bs(("blind", 400), ("blind", 400), ("blind", 400), ("blind", 400)),
        "perf_300": bs(("perf", 300), ("blind", 300)),
        "din150": bs(("din150", 150), ("din150", 150)),
        "din200": bs(("din200", 200), ("din200", 200)),
        "din_mix": bs(("din150", 150), ("din150", 150), ("din200", 200), ("din200", 200)),
        "acb450": bs(("acb", 450), ("blind", 300)),
        "acb600": bs(("acb", 600), ("blind", 300)),
        "acb450_only": bs(("acb", 450)),
        "acb600_only": bs(("acb", 600)),
        "partial": bs(("partial_mp", 300), ("blind", 300)),
        "sectional_1": bs(("sectional_door", 300)),
        "sectional_2": bs(("sectional_door", 300), ("sectional_door", 300)),
        "sectional_6": bs(*[("sectional_door", 200)] * 6),
    })
    return sets


def _frames():
    db = _db()
    result = []
    for key in db.get("frames", {}):
        h, w, d = map(int, key.split("x"))
        if h >= 1800 and w >= 400 and d not in (500, 1200):
            result.append((h, w, d))
    return sorted(result)


def _frame_keys():
    return set(_db().get("frames", {}))


def _second_depth(h, w, d):
    keys = _frame_keys()
    for candidate in (600, 400, 800):
        if f"{h}x{w}x{candidate}" in keys:
            return candidate
    return 0


def build_cases(limit=None):
    frames = _frames()
    cases = []
    blocks = block_sets()["mix_200_300"]

    # 1. Structural core: every frame, FB depth, degree, service and system.
    for frame in frames:
        h, w, d = frame
        for fb in [400, 600]:
            if fb > d:
                continue
            for degree in ALL_DEGREES:
                for service in ("front", "both"):
                    second = _second_depth(h, w, d) if service == "both" else 0
                    if service == "both" and not second:
                        continue
                    for system in ("internal", "external"):
                        cases.append(make_case(
                            f"core|{h}x{w}x{d}|fb{fb}|{degree}|{service}|{system}",
                            frame, degree, service, system, blocks,
                            second_depth=second, fb_depth=fb))

    # 2. Every block equivalence class on representative frames.
    block_frames = [(1800, 600, 600), (2000, 800, 600), (2000, 1200, 800)]
    for frame in block_frames:
        h, w, d = frame
        for name, tiers in block_sets().items():
            if name == "perf_300":
                continue
            if not valid_blocks(tiers, h):
                continue
            for degree in ("3a", "3b", "4b"):
                for system in ("internal", "external"):
                    if system == "internal" and name.startswith("sectional_"):
                        continue
                    cases.append(make_case(
                        f"blocks|{h}x{w}x{d}|{name}|{degree}|{system}",
                        frame, degree, "front", system, tiers,
                        fb_depth=400 if d >= 400 else 600))

    # 3. Cable compartment and added bus/cable cabinets.
    extras = [
        ("none", 0, 0),
        ("bus300", 300, 0), ("bus400", 400, 0), ("bus600", 600, 0),
        ("cab300", 0, 300), ("cab400", 0, 400), ("cab600", 0, 600),
    ]
    for frame in ((2000, 800, 600), (2000, 1000, 600)):
        for degree in ("3a", "3b", "4b"):
            for system in ("internal", "external"):
                for cable in (0, 200, 400):
                    if not valid_cable(frame[1], cable):
                        continue
                    for extra_name, bus, cable_cabinet in extras:
                        cases.append(make_case(
                            f"cable|{frame[1]}x{frame[2]}|{degree}|{system}|cable{cable}|{extra_name}",
                            frame, degree, "front", system, blocks,
                            cable_width=cable, bus_width=bus,
                            cable_cabinet_width=cable_cabinet, fb_depth=400))

    # 4. Two-sided assemblies with different second-cabinet depths.
    frame = (2000, 800, 600)
    for degree in ("3a", "3b", "4b"):
        for system in ("internal", "external"):
            for second in (400, 600, 800):
                if f"2000x800x{second}" not in _frame_keys():
                    continue
                cases.append(make_case(
                    f"twosided|{degree}|{system}|second{second}",
                    frame, degree, "both", system, blocks,
                    second_depth=second, fb_depth=400))

    # 5. ACB 450 and 600.
    frame = (2000, 800, 600)
    for acb_height in (450, 600):
        for name in (f"acb{acb_height}", f"acb{acb_height}_only"):
            tiers = block_sets()[name]
            for degree in ("3a", "3b", "4b"):
                for service in ("front", "both"):
                    second = 600 if service == "both" else 0
                    for system in ("internal", "external"):
                        cases.append(make_case(
                            f"acb|{acb_height}|{name}|{degree}|{service}|{system}",
                            frame, degree, service, system, tiers,
                            second_depth=second, acb=True,
                            acb_height=acb_height, fb_depth=400))

    # 6. Plinth heights.
    frame = (2000, 800, 600)
    for plinth in ("0", "100", "200"):
        for degree in ("3a", "3b"):
            for service in ("front", "both"):
                second = 600 if service == "both" else 0
                for system in ("internal", "external"):
                    cases.append(make_case(
                        f"plinth|{plinth}|{degree}|{service}|{system}",
                        frame, degree, service, system, blocks,
                        second_depth=second, fb_depth=400, plinth=plinth))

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
    if str(config.get("plinth", "100")) == "0":
        # Excel still emits plinth parts for E3=0; a zero plinth has no parts.
        db = _db()
        plinth = db.get("plinth", {})
        for value in plinth.values():
            if isinstance(value, dict):
                for art in value.values():
                    items.pop(art, None)
    if config.get("sectioningService") == "both" and config.get("secondCabinetDepth"):
        # The second cabinet shares side panels and side plinth panels with the first.
        # Excel rows 28/136 use one shared D2 flag and add a second set; the site assigns one set.
        db = _db()
        h, w, d = config["h"], config["w"], config["d"]
        second_d = config["secondCabinetDepth"]
        main_frame = db.get("frames", {}).get(f"{h}x{w}x{d}", {})
        second_frame = db.get("frames", {}).get(f"{h}x{w}x{second_d}", {})
        _subtract(items, second_frame.get("side_panels") or main_frame.get("side_panels"))
        plinth = db.get("plinth", {}).get("panels_" + str(config.get("plinth", "100")), {})
        _subtract(items, plinth.get(str(second_d)) or plinth.get(str(d)))
    return items


_EXCEL = None


def _init_excel():
    global _EXCEL
    _EXCEL = ExcelSectioning(SOURCE)


def _eval_chunk(chunk):
    return [(case["id"], normalize_expected(case, _EXCEL.evaluate(case["excel"]))) for case in chunk]


def run_excel(cases, jobs):
    if jobs <= 1:
        excel = ExcelSectioning(SOURCE)
        return {case["id"]: normalize_expected(case, excel.evaluate(case["excel"])) for case in cases}
    size = max(1, math.ceil(len(cases) / (jobs * 2)))
    chunks = [cases[i:i + size] for i in range(0, len(cases), size)]
    result = {}
    with Pool(jobs, initializer=_init_excel) as pool:
        for part in pool.map(_eval_chunk, chunks):
            result.update(part)
    return result


def workbook_hash():
    return hashlib.sha256(SOURCE.read_bytes()).hexdigest()


def save_golden(excel):
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    payload = {"workbook_sha256": workbook_hash(), "cases": excel}
    with gzip.open(GOLDEN, "wt", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    return GOLDEN


def load_golden():
    with gzip.open(GOLDEN, "rt", encoding="utf-8") as handle:
        payload = json.load(handle)
    if payload.get("workbook_sha256") != workbook_hash():
        raise SystemExit("Golden построен для другой версии Excel. Запустите с --write-golden.")
    return payload["cases"]


def fmt(value):
    return f"{value:.2f}".rstrip("0").rstrip(".") if isinstance(value, float) else str(value)


def coverage(cases):
    layers = Counter(case["id"].split("|", 1)[0] for case in cases)
    degrees = Counter(case["config"]["sectioningForm"] for case in cases)
    services = Counter(case["config"]["sectioningService"] for case in cases)
    systems = Counter("external" if case["config"]["doorType"] != "solid" else "internal" for case in cases)
    frames = Counter(
        f'{case["config"]["h"]}x{case["config"]["w"]}x{case["config"]["d"]}'
        for case in cases
    )
    return layers, degrees, services, systems, frames


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--filter", default=None, help="only cases whose id contains this text")
    parser.add_argument("--jobs", type=int, default=min(8, os.cpu_count() or 1))
    parser.add_argument("--write", action="store_true", help="write Markdown/CSV report")
    parser.add_argument("--check", action="store_true", help="exit non-zero if diffs are found")
    parser.add_argument("--excel", action="store_true", help="recalculate Excel instead of using golden")
    parser.add_argument("--write-golden", action="store_true", help="recalculate Excel and refresh golden")
    args = parser.parse_args()

    cases = build_cases(args.limit)
    if args.filter:
        cases = [case for case in cases if args.filter in case["id"]]
    site = run_site(cases)
    use_golden = GOLDEN.exists() and not args.excel and not args.write_golden
    if use_golden:
        excel = load_golden()
        missing = [case["id"] for case in cases if case["id"] not in excel]
        if missing:
            raise SystemExit(f"В golden нет {len(missing)} кейсов. Запустите с --write-golden.")
        print("Excel source: golden")
    else:
        excel = run_excel(cases, max(1, args.jobs))
        print("Excel source: pycel")
        if args.write_golden:
            print("Golden:", save_golden(excel))
    rows = []
    aggregates = defaultdict(lambda: {"missing": 0, "extra": 0, "diff": 0, "cases": 0})
    for case in cases:
        ex_items = excel[case["id"]]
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

    layers, degrees, services, systems, frames = coverage(cases)
    print(f"Cases: {len(cases)}")
    print(f"Frames: {len(frames)}")
    print(f"Cases with diffs: {len(set(r['case'] for r in rows))}")
    print(f"Diff rows: {len(rows)}")
    print("Layers:", dict(layers))
    print("Degrees:", dict(degrees))
    print("Services:", dict(services))
    print("Systems:", dict(systems))
    print("Top articles by case count:")
    for art, agg in sorted(aggregates.items(), key=lambda item: (-item[1]["cases"], item[0]))[:30]:
        print(f"  {art}: cases={agg['cases']} missing={agg['missing']} extra={agg['extra']} qty={agg['diff']}")

    if args.write:
        REPORT_DIR.mkdir(parents=True, exist_ok=True)
        csv_path = REPORT_DIR / "sectioning-diff.csv"
        with csv_path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=["case", "art", "excel", "site", "kind"], lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        md = ["# OptiBox M: сравнение Excel ↔ сайт", ""]
        md.append("Эталон: `Автоподбор (секц.)` (канонический `optibox-m-2026-11-27.xlsx`).")
        md.append("")
        md.append(f"- Кейсов: {len(cases)}")
        md.append(f"- Каркасов: {len(frames)}")
        md.append(f"- Кейсов с расхождениями: {len(set(r['case'] for r in rows))}")
        md.append(f"- Строк расхождений: {len(rows)}")
        md.append(f"- Слои: {dict(layers)}")
        md.append(f"- Степени: {dict(degrees)}")
        md.append(f"- Обслуживание: {dict(services)}")
        md.append(f"- Системы: {dict(systems)}")
        md.append("")
        md.append("## Известные отклонения Excel")
        md.append("")
        md.append("- `ххх!I28` и `ххх!I136` используют общий флаг `D2`: для `2x` Excel добавляет второй комплект боковых панелей и боковых панелей цоколя. Сайт даёт один комплект на сборку.")
        md.append("- При цоколе `0` Excel всё равно выбирает элементы цоколя 200 мм; сайт не добавляет цоколь.")
        md.append("")
        md.append("## Границы покрытия")
        md.append("")
        md.append("- Не включены ширины 300 мм: в интерфейсе модульная система для них отключена.")
        md.append("- Не включены глубины 500 и 1200 мм: в таблицах Excel нет нужных строк для ФБ/секционирования.")
        md.append("- Не включён перфорированный блок `perf_300`: его нет в листе `Автоподбор (секц.)`.")
        md.append("- Не включены секционные двери во внутренней системе: это недопустимая комбинация.")
        md.append("")
        md.append("## Вне Excel")
        md.append("")
        md.append("Карманы, ручки, ограничители, ввод кабеля и прочие аксессуары проверяются по каталогу `katalog-optibox-m.pdf` и инструкции `instrukciya-po-sborke-nku-optibox-m.pdf`, а не по этому листу.")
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
    if args.check and rows:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
