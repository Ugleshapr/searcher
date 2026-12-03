#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Генерация компактного превью характеристик для подсказки по «i».

Правила:
- архетип определяется по категории каталога, затем ETIM/тип/название;
- для АВ, контакторов, пускателей и АВЗД используем легаси-коды;
- полюса не выводим;
- модульные — только потери мощности;
- АВДТ — без подсказки;
- всё, что уже есть в названии, выбрасываем;
- до 4 строк.

Результат: products_spec_preview.json.gz
{"v":1,"items":{"<артикул>":[["Заголовок","Значение"], ...]}}
"""

import csv
import gzip
import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

VOLTAGE_RE = re.compile(r"\b(?:110|127|220|230|240|380|400|415|440|500|660|690|1000|1200|1250|6000|10000)\b")


def clean(s):
    return str(s).strip().strip("'").strip('"') if s is not None else ""


def norm(s):
    s = clean(s).lower().replace(",", ".").replace("ё", "е")
    s = re.sub(r"[^0-9a-zа-я.\-]+", "", s)
    return s


def fmt(value):
    value = clean(value)
    if re.fullmatch(r"-?\d+\.\d+", value):
        value = value.replace(".", ",")
    return value


def load_categories(path):
    """categories.csv содержит описания с переводами строк, поэтому берём
    только строки, начинающиеся с parent_id;product_category_id."""
    cats = {}
    if not path.exists():
        return cats
    for line in open(path, encoding="utf-8-sig", errors="ignore"):
        if not re.match(r"^\d+;\d+;", line):
            continue
        parts = line.rstrip("\n").split(";", 3)
        if len(parts) < 3:
            continue
        cats[parts[1].strip()] = {
            "parent": parts[0].strip(),
            "title": clean(parts[2]),
        }
    return cats


def category_path(cats, cid):
    out = []
    seen = set()
    while cid and cid in cats and cid not in seen:
        seen.add(cid)
        out.append(cats[cid]["title"])
        cid = cats[cid]["parent"]
    return " / ".join(reversed(out))


def load_products(path):
    products = {}
    with open(path, encoding="utf-8-sig", errors="ignore", newline="") as f:
        r = csv.reader(f, delimiter=";")
        header = next(r, None)
        if not header:
            return products
        idx = {name: i for i, name in enumerate(header)}
        art_i = idx.get("product_id", 0)
        cat_i = idx.get("product_category_id", 1)
        title_i = idx.get("title", 2)
        for row in r:
            if len(row) <= max(art_i, cat_i, title_i):
                continue
            art = clean(row[art_i]).replace(" ", "")
            if art:
                products[art] = {
                    "name": clean(row[title_i]),
                    "cat": clean(row[cat_i]),
                }
    return products


def load_spec_titles(path):
    titles = {}
    with open(path, encoding="utf-8-sig", errors="ignore", newline="") as f:
        r = csv.reader(f, delimiter=";")
        next(r, None)
        for row in r:
            if len(row) >= 2 and row[0].strip():
                titles[clean(row[0])] = clean(row[1])
    return titles


def load_spec_values(path):
    values = defaultdict(dict)
    with open(path, encoding="utf-8-sig", errors="ignore", newline="") as f:
        r = csv.reader(f, delimiter=";")
        next(r, None)
        for row in r:
            if len(row) < 3:
                continue
            art = clean(row[0]).replace(" ", "")
            sid = clean(row[1])
            val = clean(row[2])
            if art and sid and val:
                values[art][sid] = val
    return values


def archetype(name, path, etim, typ):
    n = name.lower()
    p = path.lower()
    e = (etim or "").lower()
    t = (typ or "").lower()

    # АВДТ / УЗО
    if (
        "дифференциальн" in n
        or "авдт" in n
        or "дифавтомат" in n
        or re.search(r"\bузо\b", n)
        or "устройства дифференциальной защиты" in p
        or "автоматический выключатель дифференциального тока" in e
    ):
        return "rcd"

    # Название точнее категории: «Пускатель» и «Контактор» важнее
    # общего «...защиты двигателя» в названии родительской категории.
    if "пускатель" in n:
        return "starter"
    if "контактор" in n:
        return "contactor"

    # Модульные — только автоматы/выключатели, не контакторы.
    if "модульн" in p or "модульн" in e or "модульн" in n:
        if "выключател" in (p + n) or "автоматическ" in (p + n):
            return "modular"

    # АВЗД / автоматы защиты двигателя (MP, GV2)
    if (
        "автоматические выключатели защиты двигателя" in p
        or "автомат защиты двигателя" in e
        or "optistart mp" in n
        or "gv2m" in n
        or "gv2p" in n
    ):
        return "motor_protection"

    if "контактор" in p or "контактор" in e:
        return "contactor"
    if "пускатель" in p:
        return "starter"
    if "предохранитель" in p or "предохранитель" in e or "предохранитель" in n:
        return "fuse"
    if "кнопка" in p or "кнопка" in n:
        return "button"
    if "датчик" in p or "датчик" in e or "датчик" in n:
        return "sensor"
    if "блок питания" in p or "блок питания" in n:
        return "power_supply"
    if "реле" in p or "реле" in n:
        return "relay"
    if "трансформатор" in p or "трансформатор" in n:
        return "transformer"
    if "клемм" in p or "клемм" in n or "шина" in p or "шина" in n or "наконечник" in n:
        return "terminal"
    if "разъединител" in p or "разъединител" in n or "рубильник" in n:
        return "disconnector"
    if "переключател" in p or "переключател" in n or "пакетн" in n:
        return "switch"

    # АВ проверяем до «корпуса»: категория «в литом корпусе» — это не корпус.
    if (
        ("автоматическ" in (p + n) and "выключател" in (p + n))
        or "автоматический выключатель" in e
        or "выключатель автоматический" in e
    ):
        return "breaker"

    if (
        any(k in n for k in ["корпус пластиковый", "корпус металлический", "шкаф", "бокс", "нку"])
        or "корпуса, боксы" in p
        or ("корпус" in p and "выключател" not in p)
    ):
        return "enclosure"
    return "other"


# concept -> (display title, [candidate spec ids])
CONCEPTS = {
    "power_ac3": ("Мощность P AC3, 380/400 В", ["272", "1131"]),
    "power_mp": ("Мощность P AC3, кВт", ["1132", "1131", "272"]),
    "ie_ac1": ("Ie AC1, 400 В", ["552"]),
    "in": ("Номинальный ток, А", ["35"]),
    "icu400": ("Icu 400 В, кА", ["539", "27", "182"]),
    "icu690": ("Icu 690 В, кА", ["536"]),
    "icu_dc": ("Icu DC, кА", ["184", "287"]),
    "ics": ("Ics, % Icu", ["192", "518"]),
    "power_loss": ("Потери мощности, Вт", ["76"]),
    "trip": ("Диапазон теплового расцепителя, А", ["119"]),
    "voltage": ("Ue, В", ["42", "159"]),
    "ip": ("IP", ["51"]),
    "dims": ("Габариты, мм", ["146", "148", "149"]),
    "positions": ("Положений", ["169"]),
    "control": ("Тип управления", ["298"]),
    "contacts": ("Главных контактов", ["109"]),
    "diff": ("Дифференциальный ток, мА", ["156"]),
    "range": ("Диапазон измерения, °С", ["1008"]),
    "sensor_type": ("Тип сенсора", ["969"]),
    "temp": ("Температура эксплуатации, °С", ["986", "1044"]),
    "material": ("Материал", ["227", "352"]),
    "cross_section": ("Сечение, мм²", ["48"]),
    "purpose": ("Назначение", ["135", "505"]),
    "coil": ("Напряжение катушки, В", ["136"]),
    "out_current": ("Выходной ток, А", ["102"]),
    "short_time_current": ("Icw, кА", ["84", "843"]),
}

ORDERS = {
    "breaker": ["icu400", "icu690", "ics", "icu_dc"],
    "modular": ["power_loss"],
    "rcd": [],
    "motor_protection": ["trip", "icu400", "icu690", "power_mp"],
    "contactor": ["power_ac3", "ie_ac1", "dims", "ip"],
    "starter": ["trip", "power_ac3", "dims", "ip"],
    "fuse": ["voltage", "icu400", "purpose", "dims"],
    "switch": ["positions", "control", "voltage", "ip"],
    "disconnector": ["voltage", "short_time_current", "ip", "dims"],
    "button": ["contacts", "in", "voltage", "ip"],
    "sensor": ["range", "sensor_type", "temp", "ip"],
    "enclosure": ["dims", "ip", "material"],
    "power_supply": ["out_current", "voltage", "power_loss", "ip"],
    "relay": ["coil", "contacts", "in", "ip"],
    "transformer": ["voltage", "purpose"],
    "terminal": ["cross_section", "in", "material", "dims"],
    "other": ["range", "power_ac3", "voltage", "in", "ip", "dims", "material", "purpose"],
}

# Легаси-коды для АВ/контакторов/пускателей/АВЗД: это исторически отобранные важные параметры.
LEGACY_CODES = {
    "breaker": ["539", "536", "192", "182", "184", "287"],
    "contactor": ["272", "1131", "552", "146", "148", "149", "51"],
    "starter": ["119", "272", "146", "148", "149", "51"],
    "motor_protection": ["119", "539", "536", "1132", "1131", "272"],
}


def value_in_name(value, name):
    v = clean(value).lower().replace(",", ".")
    n = name.lower().replace(",", ".")
    name_nums = set(re.findall(r"\d+(?:\.\d+)?", n))
    name_nums |= {x.lstrip("0") for x in name_nums}

    if re.fullmatch(r"[\s\d.,\-+]*", v):
        nums = re.findall(r"\d+(?:\.\d+)?", v)
        return bool(nums) and all(
            x.lstrip("0") in name_nums or x in name_nums for x in nums
        )

    nums = re.findall(r"-?\d+(?:\.\d+)?", v)
    if nums:
        # Смешанное значение (Pt1000, IP20): ищем значимый токен с цифрами.
        token = re.search(r"[a-zа-я]*\d+[a-zа-я0-9]*", v)
        if token:
            return token.group(0).replace(" ", "") in n.replace(" ", "")
        return False

    vv = re.sub(r"[^0-9a-zа-я]+", "", v)
    nn = re.sub(r"[^0-9a-zа-я]+", "", n)
    return bool(vv) and vv in nn


def concept_value(values, concept):
    title, ids = CONCEPTS[concept]
    if concept == "dims":
        parts = [fmt(values.get(s)) for s in ["146", "148", "149"]]
        parts = [p for p in parts if p]
        if len(parts) == 3:
            return "×".join(parts)
        return None
    for sid in ids:
        val = values.get(sid)
        if val:
            return fmt(val)
    return None


def add_row(rows, title, value, name, check_name=False):
    if not value:
        return
    if check_name and value_in_name(value, name):
        return
    for t, v in rows:
        if t == title and v == value:
            return
    rows.append((title, value))


def build_rows(arch, name, values):
    rows = []
    order = ORDERS.get(arch, ORDERS["other"])

    # Легаси-набор для основных групп: берём коды из истории, а не общий порядок.
    if arch in LEGACY_CODES:
        if arch == "contactor":
            p1 = fmt(values.get("272"))
            p2 = fmt(values.get("1131"))
            if p1 and p2 and p1 == p2:
                add_row(rows, "Мощность P AC3, 380/400 В", p1, name)
            elif p2:
                add_row(rows, "Мощность P AC3, 400 В", p2, name)
            elif p1:
                add_row(rows, "Мощность P AC3, 380 В", p1, name)
            add_row(rows, "Ie AC1, 400 В", fmt(values.get("552")), name)
            dims = concept_value(values, "dims")
            add_row(rows, "Габариты, мм", dims, name)
            add_row(rows, "IP", fmt(values.get("51")), name)
            return rows[:4]
        if arch == "breaker":
            i400 = fmt(values.get("539")) or fmt(values.get("27")) or fmt(values.get("182"))
            i690 = fmt(values.get("536"))
            # Для АВ показываем 400 В; 690 В — только если 400 нет.
            if i400:
                add_row(rows, "Icu 400 В, кА", i400, name)
            elif i690:
                add_row(rows, "Icu 690 В, кА", i690, name)
            add_row(rows, "Ics, % Icu", fmt(values.get("192")), name)
            add_row(rows, "Icu DC, кА", fmt(values.get("184")) or fmt(values.get("287")), name)
            return rows[:4]
        if arch == "starter":
            add_row(rows, "Диапазон теплового расцепителя, А", fmt(values.get("119")), name, check_name=True)
            add_row(rows, "Мощность P AC3, кВт", fmt(values.get("272")), name)
            add_row(rows, "Габариты, мм", concept_value(values, "dims"), name)
            add_row(rows, "IP", fmt(values.get("51")), name)
            return rows[:4]
        if arch == "motor_protection":
            add_row(rows, "Диапазон теплового расцепителя, А", fmt(values.get("119")), name, check_name=True)
            i400 = fmt(values.get("539")) or fmt(values.get("27"))
            i690 = fmt(values.get("536"))
            if i400:
                add_row(rows, "Icu 400 В, кА", i400, name)
            elif i690:
                add_row(rows, "Icu 690 В, кА", i690, name)
            add_row(rows, "Мощность P AC3, кВт", fmt(values.get("1132")) or fmt(values.get("1131")) or fmt(values.get("272")), name)
            return rows[:4]

    for concept in order:
        if concept == "dims":
            value = concept_value(values, "dims")
        else:
            title, ids = CONCEPTS.get(concept, ("", []))
            value = None
            for sid in ids:
                if values.get(sid):
                    value = fmt(values[sid])
                    break
        if not value:
            continue
        title = CONCEPTS[concept][0]
        # Отсекаем по названию только те параметры, которые действительно
        # дублируются в модели (ток, катушка, тип сенсора). Icu/Ics не трогаем:
        # значение 100 кА легко совпадает с «100A» в названии.
        add_row(
            rows,
            title,
            value,
            name,
            check_name=concept in {"in", "coil", "sensor_type", "out_current", "trip"},
        )
        if len(rows) >= 4:
            break
    return rows


def main():
    base_csv = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("base.csv")
    products_csv = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("automation/products.csv")
    categories_csv = Path(sys.argv[3]) if len(sys.argv) > 3 else Path("automation/categories.csv")
    spec_csv = Path(sys.argv[4]) if len(sys.argv) > 4 else Path("automation/products_spec.csv")
    values_csv = Path(sys.argv[5]) if len(sys.argv) > 5 else Path("automation/products_spec_values.csv")
    out_dir = Path(sys.argv[6]) if len(sys.argv) > 6 else Path("web/src/addons")

    t0 = time.time()
    print("[*] Генерация превью характеристик...")
    cats = load_categories(categories_csv)
    products = load_products(products_csv)
    titles = load_spec_titles(spec_csv)
    values = load_spec_values(values_csv)

    active = set()
    with open(base_csv, encoding="utf-8-sig", errors="ignore", newline="") as f:
        r = csv.reader(f, delimiter=";")
        next(r, None)
        for row in r:
            if len(row) > 1 and row[1].strip():
                active.add(clean(row[1]))

    items = {}
    stats = defaultdict(int)
    for art in active:
        p = products.get(art, {})
        name = p.get("name", "")
        path = category_path(cats, p.get("cat", ""))
        v = values.get(art, {})
        etim = v.get("252", "")
        typ = v.get("144", "")
        arch = archetype(name, path, etim, typ)
        stats[arch] += 1
        rows = build_rows(arch, name, v)
        if rows:
            items[art] = [[t, val] for t, val in rows]

    out_dir.mkdir(parents=True, exist_ok=True)
    payload = {"v": 1, "items": items}
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out = out_dir / "products_spec_preview.json.gz"
    with gzip.open(out, "wb", compresslevel=9) as f:
        f.write(raw)
    print(f"[✓] Превью: {len(items)} артикулов, {len(raw)/1024/1024:.2f} МБ JSON, "
          f"{out.stat().st_size/1024:.1f} КБ gzip, {time.time()-t0:.1f} сек")
    print("[i] Архетипы:", dict(sorted(stats.items(), key=lambda x: -x[1])[:12]))


if __name__ == "__main__":
    main()
