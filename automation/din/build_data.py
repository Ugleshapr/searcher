#!/usr/bin/env python3
"""Извлечение данных подбора DIN-щита из Excel-книги.

Источник: automation/din/source/podbor-din.xlsx
Приёмник: web/DIN/data.json

Скрипт читает только закэшированные значения ячеек XLSX (без формульного
движка), нормализует справочники и не переносит формулы в веб.

Использование:
  python3 automation/din/build_data.py --check
  python3 automation/din/build_data.py --write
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
DEFAULT_SOURCE = Path(__file__).resolve().parent / "source" / "podbor-din.xlsx"
DEFAULT_DATA = ROOT / "web" / "DIN" / "data.json"

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

# Строки 4..29 Лист1 и строки 3..28 Лист2.
APPARATUS = [
    ("input_4p", "Вводной 4Р", "input"),
    ("input_3p", "Вводной 3Р", "input"),
    ("input_2p", "Вводной 2Р", "input"),
    ("input_1p", "Вводной 1Р", "input"),
    ("outgoing_4p", "Отходящие 4Р", "outgoing"),
    ("outgoing_3p", "Отходящие 3Р", "outgoing"),
    ("outgoing_2p", "Отходящие 2Р", "outgoing"),
    ("outgoing_1p", "Отходящие 1Р", "outgoing"),
    ("rcbo_4p", "АВДТ 4Р", "protection"),
    ("rcd_4p", "УЗО 4Р", "protection"),
    ("afdd_attachment", "Приставка УЗДП (с аппаратом)", "protection"),
    ("rcbo_rcd_2p", "АВДТ/УЗО 2Р", "protection"),
    ("vd63_ad12_2p", "VD63/АД12 2Р", "protection"),
    ("afdd_2p", "УЗДП 2Р", "protection"),
    ("vm125_va47_100_4p", "ВМ125/ВА47-100 4Р", "vm125"),
    ("vm125_va47_100_3p", "ВМ125/ВА47-100 3Р", "vm125"),
    ("vm125_va47_100_2p", "ВМ125/ВА47-100 2Р", "vm125"),
    ("vm125_va47_100_1p", "ВМ125/ВА47-100 1Р", "vm125"),
    ("mk100_20", "MK-100-20…", "mk100"),
    ("mk100_25_2p", "MK-100-25… 2P", "mk100"),
    ("mk100_25_4p", "MK-100-25… 4P", "mk100"),
    ("mk100_40_63_2p", "MK-100-40-63… 2P", "mk100"),
    ("mk100_40_63_4p", "MK-100-40-63… 4P", "mk100"),
    ("mk100_80_100_2p", "MK-100-80-100… 2P", "mk100"),
    ("mk100_80_100_4p", "MK-100-80-100… 4P", "mk100"),
    ("din_module_no_n_pe", "DIN-модуль без N и PE", "other"),
]

# В книге Лист2 строка 57 повторяет 367449 (ЩМП-ПРО-1200х600) с ёмкостью
# 150 модулей, хотя в прайсе это один корпус на 1200х600 и отдельного
# 150-модульного исполнения нет. Строку-дубль пропускаем.
SKIPPED_SOURCE_ROWS = {57}

NP_MODES = [
    {"id": "bar_with_insulators", "label": "Шина с изоляторами"},
    {"id": "insulated_busbar", "label": "Шина в изоляции"},
    {"id": "cross_module", "label": "Кросс-модуль"},
]

# Полная линейка OptiBox PRO из base.bin.br (28 стандартных корпусов).
PRO_CAPACITIES = [8, 12, 18, 24, 36, 48, 60]
PRO_FAMILIES = [
    {
        "articlePrefix": "NKR",
        "id": "optibox_pro_wall_transparent",
        "mount": "wall",
        "mountLabel": "Навесной",
        "door": "transparent_black",
        "doorLabel": "Прозрачная чёрная",
        "articles": {
            8: "379783", 12: "379788", 18: "379793", 24: "379798",
            36: "379803", 48: "379808", 60: "379813",
        },
    },
    {
        "articlePrefix": "NNR",
        "id": "optibox_pro_wall_opaque",
        "mount": "wall",
        "mountLabel": "Навесной",
        "door": "opaque_white",
        "doorLabel": "Непрозрачная белая",
        "articles": {
            8: "379782", 12: "379787", 18: "379792", 24: "379797",
            36: "379802", 48: "379807", 60: "379812",
        },
    },
    {
        "articlePrefix": "VKR",
        "id": "optibox_pro_flush_transparent",
        "mount": "flush",
        "mountLabel": "Встраиваемый",
        "door": "transparent_black",
        "doorLabel": "Прозрачная чёрная",
        "articles": {
            8: "379785", 12: "379790", 18: "379795", 24: "379800",
            36: "379805", 48: "379810", 60: "379815",
        },
    },
    {
        "articlePrefix": "VNR",
        "id": "optibox_pro_flush_opaque",
        "mount": "flush",
        "mountLabel": "Встраиваемый",
        "door": "opaque_white",
        "doorLabel": "Непрозрачная белая",
        "articles": {
            8: "379784", 12: "379789", 18: "379794", 24: "379799",
            36: "379804", 48: "379809", 60: "379814",
        },
    },
]

PRO_CONNECTOR_ARTICLE = "379844"
PRO_CONNECTOR_NAME = "Коннектор OptiBox Pro"
PRO_BUSBAR = {
    "article": "350571",
    "name": "Шина соединительная 3Р 63А 0,22м",
}
PRO_BLANK = {
    "article": "309048",
    "name": "Заглушка на соединительную шину 3Р",
}

TREE = [
    {
        "id": "shrn",
        "label": "ЩРн",
        "children": [
            {"id": "shrn_ip41", "label": "IP41"},
            {"id": "shrn_ip66", "label": "IP66 (ПРО)"},
        ],
    },
    {
        "id": "shmp",
        "label": "ЩМП",
        "children": [
            {"id": "shmp_ip41", "label": "IP41"},
            {"id": "shmp_ip66", "label": "IP66 (ПРО)"},
        ],
    },
    {
        "id": "shrv",
        "label": "ЩРв",
        "children": [
            {"id": "shrv_ip41", "label": "IP41"},
        ],
    },
    {
        "id": "optibox_pro",
        "label": "OptiBox PRO",
        "children": [
            {
                "id": "optibox_pro_wall",
                "label": "Навесной IP40",
                "children": [
                    {"id": "optibox_pro_wall_transparent", "label": "Прозрачная чёрная"},
                    {"id": "optibox_pro_wall_opaque", "label": "Непрозрачная белая"},
                ],
            },
            {
                "id": "optibox_pro_flush",
                "label": "Встраиваемый IP40",
                "children": [
                    {"id": "optibox_pro_flush_transparent", "label": "Прозрачная чёрная"},
                    {"id": "optibox_pro_flush_opaque", "label": "Непрозрачная белая"},
                ],
            },
        ],
    },
]


def norm(value: str | None) -> str:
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


def raw_cell(rows: dict[int, dict[int, str]], row: int, col: str) -> str:
    return norm(rows.get(row, {}).get(col_to_num(col), ""))


def opt_str(rows, row: int, col: str) -> str:
    value = raw_cell(rows, row, col)
    return value if value else ""


def opt_num(rows, row: int, col: str) -> float | None:
    value = raw_cell(rows, row, col).replace(",", ".")
    if not value:
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return int(number) if number.is_integer() else number


def int_str(value: str) -> str:
    text = norm(value)
    if not text:
        return ""
    try:
        number = float(text.replace(",", "."))
    except ValueError:
        return text
    return str(int(number)) if number.is_integer() else text


def parse_bundle(rows, row: int, name_col: str, qty_col: str, art_col: str) -> dict:
    return {
        "article": int_str(raw_cell(rows, row, art_col)),
        "name": raw_cell(rows, row, name_col),
        "qty": opt_num(rows, row, qty_col) or 0,
    }


def parse_apparatus(sheet1, sheet2) -> list[dict]:
    result: list[dict] = []
    for index, (item_id, _label, group) in enumerate(APPARATUS):
        s1_row = 4 + index
        s2_row = 3 + index
        label = raw_cell(sheet1, s1_row, "A")
        modules = opt_num(sheet2, s2_row, "D")
        n_slots = opt_num(sheet2, s2_row, "E")
        pe_slots = opt_num(sheet2, s2_row, "F")
        if not label or modules is None or n_slots is None or pe_slots is None:
            raise RuntimeError(f"Не удалось прочитать аппарат в строке {s1_row}/{s2_row}")
        result.append({
            "id": item_id,
            "label": label,
            "group": group,
            "modules": modules,
            "nSlots": n_slots,
            "peSlots": pe_slots,
        })
    return result


def parse_metal_families(sheet2, catalog: dict[str, str]) -> dict[str, dict]:
    families: dict[str, dict] = {}

    def ensure_family(family_id: str, line: str, line_label: str, ip: str, mount: str) -> dict:
        if family_id not in families:
            families[family_id] = {
                "id": family_id,
                "line": line,
                "lineLabel": line_label,
                "ip": ip,
                "mount": mount,
                "material": "metal",
                "label": f"{line_label} {ip}",
                "enclosures": [],
            }
        return families[family_id]

    for row in range(2, 82):
        if row in SKIPPED_SOURCE_ROWS:
            continue
        name = opt_str(sheet2, row, "U")
        article = int_str(raw_cell(sheet2, row, "V"))
        capacity = opt_num(sheet2, row, "R")
        if not name or not article or capacity is None:
            continue
        if not (name.startswith("ЩРн-") or name.startswith("ЩМП-") or name.startswith("ЩРв-")):
            continue

        if name.startswith("ЩРн-"):
            line, line_label, mount = "shrn", "ЩРн", "wall"
        elif name.startswith("ЩМП-"):
            line, line_label, mount = "shmp", "ЩМП", "wall"
        else:
            line, line_label, mount = "shrv", "ЩРв", "flush"

        ip = "IP66" if "IP66" in name else "IP41"
        family_id = f"{line}_{ip.lower()}"
        family = ensure_family(family_id, line, line_label, ip, mount)

        entry = {
            "article": article,
            "name": name,
            "capacity": int(capacity),
            "busbar": parse_bundle(sheet2, row, "W", "X", "Y"),
            "blanks": parse_bundle(sheet2, row, "Z", "AA", "AB"),
            "sourceRow": row,
        }
        family["enclosures"].append(entry)
        catalog.setdefault(article, name)
        for bundle in (entry["busbar"], entry["blanks"]):
            if not bundle["article"] or not bundle["name"]:
                raise RuntimeError(f"Пустой комплект в строке {row}")
            catalog.setdefault(bundle["article"], bundle["name"])

    return families


def parse_optibox_pro(sheet2, catalog: dict[str, str]) -> dict[str, dict]:
    """Полная линейка OptiBox PRO: 4 семейства × 7 ёмкостей.

    Контрольные строки книги (IP40) используем для проверки статей/ёмкостей
    и правил комплектации; недостающие 12/18-модульные варианты добавляются из
    известной линейки base.bin.br.
    """

    workbook_rows: dict[tuple[str, int], dict] = {}
    for row in range(2, 82):
        name = opt_str(sheet2, row, "U")
        article = int_str(raw_cell(sheet2, row, "V"))
        capacity = opt_num(sheet2, row, "R")
        if not name or not article or capacity is None or not name.startswith("Щит пластиковый"):
            continue
        if "IP40" not in name:
            continue
        mount = "flush" if "встраиваемый" in name else "wall"
        workbook_rows[(mount, int(capacity))] = {
            "article": article,
            "capacity": int(capacity),
            "sourceRow": row,
        }

    catalog[PRO_BUSBAR["article"]] = PRO_BUSBAR["name"]
    catalog[PRO_BLANK["article"]] = PRO_BLANK["name"]
    catalog[PRO_CONNECTOR_ARTICLE] = PRO_CONNECTOR_NAME

    families: dict[str, dict] = {}
    for spec in PRO_FAMILIES:
        family_id = spec["id"]
        family = {
            "id": family_id,
            "line": "optibox_pro",
            "lineLabel": "OptiBox PRO",
            "ip": "IP40",
            "mount": spec["mount"],
            "mountLabel": spec["mountLabel"],
            "door": spec["door"],
            "doorLabel": spec["doorLabel"],
            "material": "plastic",
            "label": f"OptiBox PRO {spec['mountLabel']} — {spec['doorLabel']}",
            "enclosures": [],
        }
        for capacity in PRO_CAPACITIES:
            article = spec["articles"][capacity]
            # Если строка есть в книге — сверяем артикул; для 12/18 книга неполная.
            expected = workbook_rows.get((spec["mount"], capacity)) if spec["articlePrefix"] in ("NKR", "VKR") else None
            if expected is not None and expected["article"] != article:
                raise RuntimeError(
                    f"OptiBox PRO {capacity} {spec['articlePrefix']}: "
                    f"в книге {expected['article']}, ожидается {article}"
                )
            name = f"Корпус пластиковый OptiBox Pro {capacity}-{spec['articlePrefix']}-IP40"
            module_count = capacity

            busbar_qty = (module_count + 11) // 12
            entry = {
                "article": article,
                "name": name,
                "capacity": capacity,
                "busbar": {
                    "article": PRO_BUSBAR["article"],
                    "name": PRO_BUSBAR["name"],
                    "qty": busbar_qty,
                },
                "blanks": {
                    "article": PRO_BLANK["article"],
                    "name": PRO_BLANK["name"],
                    "qty": busbar_qty * 2,
                },
            }
            family["enclosures"].append(entry)
            catalog.setdefault(article, name)
        families[family_id] = family
    return families


def parse_cross_modules(sheet2, catalog: dict[str, str]) -> list[dict]:
    result: list[dict] = []
    for row in range(34, 51):
        full_name = raw_cell(sheet2, row, "D")
        article = int_str(raw_cell(sheet2, row, "P"))
        n_slots = opt_num(sheet2, row, "E")
        pe_slots = opt_num(sheet2, row, "F")
        if not full_name or not article or n_slots is None or pe_slots is None:
            continue
        display_name = raw_cell(sheet2, row, "O") or full_name
        entry = {
            "id": f"cross_{row}",
            "article": article,
            "name": display_name,
            "fullName": full_name,
            "nSlots": n_slots,
            "peSlots": pe_slots,
            "current": opt_num(sheet2, row, "J"),
            "widthMm": opt_num(sheet2, row, "K"),
            "modules": int(opt_num(sheet2, row, "L") or 0),
            "sourceRow": row,
        }
        result.append(entry)
        catalog.setdefault(article, display_name)
    return result


def parse_insulated_busbars(sheet2, catalog: dict[str, str]) -> list[dict]:
    result: list[dict] = []
    for row in range(63, 75):
        full_name = raw_cell(sheet2, row, "D")
        article = int_str(raw_cell(sheet2, row, "P"))
        ways_raw = opt_num(sheet2, row, "E") or opt_num(sheet2, row, "F")
        if not full_name or not article or ways_raw is None:
            continue
        n_slots = opt_num(sheet2, row, "E") or 0
        polarity = "N" if n_slots > 0 else "PE"
        display_name = raw_cell(sheet2, row, "O") or full_name
        entry = {
            "id": f"insulated_{row}",
            "article": article,
            "name": display_name,
            "fullName": full_name,
            "polarity": polarity,
            "ways": ways_raw,
            "current": opt_num(sheet2, row, "J"),
            "lengthMm": opt_num(sheet2, row, "K"),
            "sourceRow": row,
        }
        result.append(entry)
        catalog.setdefault(article, display_name)
    return result


def parse_standalone_busbars(sheet2, catalog: dict[str, str]) -> list[dict]:
    result: list[dict] = []
    for row in range(79, 123):
        full_name = raw_cell(sheet2, row, "D")
        article = int_str(raw_cell(sheet2, row, "P"))
        n_slots = opt_num(sheet2, row, "E") or 0
        pe_slots = opt_num(sheet2, row, "F") or 0
        if not full_name or not article:
            continue
        ways = n_slots if n_slots > 0 else pe_slots
        if not ways:
            continue
        polarity = "N" if n_slots > 0 else "PE"
        display_name = raw_cell(sheet2, row, "O") or full_name
        pitch = "6x9" if "6х9" in full_name or "6х9" in display_name else "8x12"
        entry = {
            "id": f"standalone_{row}",
            "article": article,
            "name": display_name,
            "fullName": full_name,
            "polarity": polarity,
            "ways": ways,
            "pitch": pitch,
            "current": opt_num(sheet2, row, "J"),
            "lengthMm": opt_num(sheet2, row, "K"),
            "sourceRow": row,
        }
        result.append(entry)
        catalog.setdefault(article, display_name)
    return result


def build_payload(sheets: dict[str, dict[int, dict[int, str]]]) -> dict:
    sheet1 = sheets["Лист1"]
    sheet2 = sheets["Лист2"]

    apparatus = parse_apparatus(sheet1, sheet2)

    catalog: dict[str, str] = {}
    families = parse_metal_families(sheet2, catalog)
    families.update(parse_optibox_pro(sheet2, catalog))

    small_bundle = {
        "busbar": parse_bundle(sheet2, 2, "W", "X", "Y"),
        "blanks": parse_bundle(sheet2, 2, "Z", "AA", "AB"),
    }
    for bundle in (small_bundle["busbar"], small_bundle["blanks"]):
        if not bundle["article"] or not bundle["name"]:
            raise RuntimeError("Пустой малый комплект в строке 2 Лист2")
        catalog.setdefault(bundle["article"], bundle["name"])

    # Дополнительный комплект для ряда 2Р (Лист1 H15/K15 и H16/K16).
    two_pole_bundle = {
        "busbar": {
            "article": int_str(raw_cell(sheet2, 66, "Y")),
            "name": raw_cell(sheet2, 66, "W"),
            "qty": 1,
        },
        "blanks": {
            "article": int_str(raw_cell(sheet2, 67, "Y")),
            "name": raw_cell(sheet2, 67, "W"),
            "qty": 2,
        },
    }
    for bundle in (two_pole_bundle["busbar"], two_pole_bundle["blanks"]):
        if not bundle["article"] or not bundle["name"]:
            raise RuntimeError("Пустой комплект для ряда 2Р (строки 66-67 Лист2)")
        catalog.setdefault(bundle["article"], bundle["name"])

    # DIN-рейки для ЩМП (Лист1 H17/K17).
    din_rails = {
        "300": {"article": "234387", "name": "DIN-рейка 300 мм"},
        "1000": {"article": "234389", "name": "DIN-рейка 1000 мм"},
    }
    for rail in din_rails.values():
        catalog.setdefault(rail["article"], rail["name"])

    cross_modules = parse_cross_modules(sheet2, catalog)
    insulated_busbars = parse_insulated_busbars(sheet2, catalog)
    standalone_busbars = parse_standalone_busbars(sheet2, catalog)

    input_currents = []
    for row in (65, 66, 67):
        value = opt_num(sheet2, row, "C")
        if value is not None and int(value) not in input_currents:
            input_currents.append(int(value))

    enclosure_count = sum(len(f["enclosures"]) for f in families.values())
    payload = {
        "schemaVersion": 1,
        "source": "automation/din/source/podbor-din.xlsx",
        "defaults": {
            "inputCurrent": int(opt_num(sheet1, 1, "B") or 63),
            "reservePct": int(opt_num(sheet1, 4, "G") or 20),
            "npMode": "bar_with_insulators",
            "enclosureBranch": "shrn_ip41",
            "enclosureForm": raw_cell(sheet1, 4, "H"),
        },
        "inputCurrents": input_currents or [63, 100, 125],
        "npModes": NP_MODES,
        "apparatus": apparatus,
        "enclosureTree": TREE,
        "enclosureFamilies": families,
        "smallBundle": small_bundle,
        "twoPoleBundle": two_pole_bundle,
        "dinRails": din_rails,
        "crossModules": cross_modules,
        "insulatedBusbars": insulated_busbars,
        "standaloneBusbars": standalone_busbars,
        "rules": {
            "smallBusbarThresholdModules": 13,
            "shortBusbarModuleCapacity": 12,
            "busbarModulesPerBar": 55,
            "twoPoleRowThresholdModules": 28,
            "railLengthMm": {
                "shmp": 2000,
                "default": 272,
                "twoDoor": 544,
            },
            "crossModuleMultiplier": 2,
            "maxOptiboxProBoxes": 4,
            "optiboxProBoxCapacity": 60,
            "optiboxProConnectorArticle": PRO_CONNECTOR_ARTICLE,
            "optiboxProConnectorMaxQty": 3,
            "optiboxProConnectorName": PRO_CONNECTOR_NAME,
        },
        "catalog": dict(sorted(catalog.items())),
        "meta": {
            "apparatusCount": len(apparatus),
            "familyCount": len(families),
            "enclosureCount": enclosure_count,
            "catalogCount": len(catalog),
            "crossModuleCount": len(cross_modules),
            "insulatedBusbarCount": len(insulated_busbars),
            "standaloneBusbarCount": len(standalone_busbars),
        },
    }
    return payload


def validate(data: dict) -> list[str]:
    errors: list[str] = []
    catalog = data.get("catalog", {})
    families = data.get("enclosureFamilies", {})

    if len(data.get("apparatus", [])) != len(APPARATUS):
        errors.append(f"аппаратов {len(data.get('apparatus', []))}, ожидается {len(APPARATUS)}")
    if not families:
        errors.append("пустой enclosureFamilies")

    def require_article(art: str, where: str) -> None:
        if not art or art not in catalog:
            errors.append(f"{where}: артикул {art!r} отсутствует в catalog")

    for family_id, family in families.items():
        if not family.get("enclosures"):
            errors.append(f"семейство {family_id}: пустой список корпусов")
        seen_caps = set()
        for entry in family.get("enclosures", []):
            if entry.get("capacity") in seen_caps:
                errors.append(f"семейство {family_id}: дублируется ёмкость {entry.get('capacity')}")
            seen_caps.add(entry.get("capacity"))
            require_article(entry.get("article", ""), f"{family_id}/{entry.get('article')}")
            for bundle_key in ("busbar", "blanks"):
                bundle = entry.get(bundle_key) or {}
                if not bundle.get("name") or not bundle.get("qty"):
                    errors.append(f"{family_id}/{entry.get('article')}: пустой {bundle_key}")
                require_article(bundle.get("article", ""), f"{family_id}/{entry.get('article')}/{bundle_key}")

    # Проверка дерева: все листья ведут в существующие семейства.
    def walk(node: dict) -> None:
        children = node.get("children")
        if children:
            for child in children:
                walk(child)
        elif node.get("id") not in families:
            errors.append(f"дерево: лист {node.get('id')} отсутствует в enclosureFamilies")

    for node in data.get("enclosureTree", []):
        walk(node)

    for entry in data.get("crossModules", []):
        require_article(entry.get("article", ""), f"cross/{entry.get('id')}")
    for entry in data.get("insulatedBusbars", []):
        require_article(entry.get("article", ""), f"insulated/{entry.get('id')}")
    for entry in data.get("standaloneBusbars", []):
        require_article(entry.get("article", ""), f"standalone/{entry.get('id')}")
    for key in ("busbar", "blanks"):
        bundle = data.get("twoPoleBundle", {}).get(key) or {}
        if not bundle.get("name") or not bundle.get("qty"):
            errors.append(f"twoPoleBundle: пустой {key}")
        require_article(bundle.get("article", ""), f"twoPoleBundle/{key}")
    for key, rail in data.get("dinRails", {}).items():
        if not rail.get("name"):
            errors.append(f"dinRails/{key}: пустое имя")
        require_article(rail.get("article", ""), f"dinRails/{key}")

    rules = data.get("rules", {})
    require_article(rules.get("optiboxProConnectorArticle", ""), "rules/connector")

    if any(not name.strip() for name in catalog.values()):
        errors.append("в catalog есть пустые названия")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="только проверить data.json")
    parser.add_argument("--write", action="store_true", help="перезаписать data.json")
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA)
    args = parser.parse_args()

    if not args.check and not args.write:
        parser.error("укажите --check или --write")
    if not args.source.exists():
        raise SystemExit(f"Нет источника: {args.source}")

    sheets = load_workbook(args.source)
    expected = build_payload(sheets)
    errors = validate(expected)
    if errors:
        print("DIN data validation failed:")
        for error in errors:
            print(" -", error)
        return 1

    summary = (
        f"аппаратов={expected['meta']['apparatusCount']}, "
        f"корпусов={expected['meta']['enclosureCount']} "
        f"(семейств={expected['meta']['familyCount']}), "
        f"кросс-модулей={expected['meta']['crossModuleCount']}, "
        f"шин в изоляции={expected['meta']['insulatedBusbarCount']}, "
        f"шин с изоляторами={expected['meta']['standaloneBusbarCount']}, "
        f"каталог={expected['meta']['catalogCount']}"
    )

    if args.check:
        if not args.data.exists():
            print(f"Нет {args.data}. Запустите build_data.py --write.")
            return 1
        current = json.loads(args.data.read_text(encoding="utf-8"))
        if current != expected:
            print("web/DIN/data.json не совпадает с XLSX. Запустите build_data.py --write.")
            return 1
        print(f"DIN data check: OK ({summary})")
        return 0

    args.data.parent.mkdir(parents=True, exist_ok=True)
    args.data.write_text(json.dumps(expected, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"DIN data: записано ({summary})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
