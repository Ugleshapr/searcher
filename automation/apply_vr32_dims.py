#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Добавляет габариты ВР32/ВР32Ф в параметры КЭАЗ (products_spec*.csv).

Оверлей automation/vr32_dims.csv содержит для каждого артикула:
  - габариты без ручки (туша) -> стандартные 146/148/149;
  - габариты с ручкой (если есть) -> отдельные 900146/900148/900149.

Скрипт идемпотентен: старые значения по этим артикулам и кодам заменяются,
остальные строки products_spec.csv / products_spec_values.csv не меняются.
"""

import csv
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent

# Стандартные габариты изделия (без ручки)
BASE_SPECS = {
    "width": "146",
    "height": "148",
    "depth": "149",
}
# Габариты с ручкой — отдельные параметры в той же группе
HANDLE_SPECS = {
    "width": "900146",
    "height": "900148",
    "depth": "900149",
}
TARGET_IDS = set(BASE_SPECS.values()) | set(HANDLE_SPECS.values())

HANDLE_SPEC_DEFS = {
    "900146": "Габариты с ручкой: Ширина (мм)",
    "900148": "Габариты с ручкой: Высота (мм)",
    "900149": "Габариты с ручкой: Глубина (мм)",
}


def parse_number(raw: str) -> str:
    """'160,5' -> '160.5', '117' -> '117'. Пустое -> ''."""
    s = str(raw or "").strip().replace("\u00a0", "").replace(" ", "")
    if not s:
        return ""
    s = s.replace(",", ".")
    value = float(s)
    if value.is_integer():
        return str(int(value))
    return format(value, ".6g")


def load_overlay(path: Path) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f, delimiter=";")
        for row in reader:
            art = (row.get("Артикул") or "").strip()
            if not art:
                continue
            rows.append({
                "article": art,
                "name": (row.get("Наименование") or "").strip(),
                "width_no": parse_number(row.get("Ширина без ручки")),
                "height_no": parse_number(row.get("Высота без ручки")),
                "depth_no": parse_number(row.get("Глубина без ручки")),
                "width_handle": parse_number(row.get("Ширина с ручкой")),
                "height_handle": parse_number(row.get("Высота с ручкой")),
                "depth_handle": parse_number(row.get("Глубина с ручкой")),
            })
    return rows


def ensure_spec_defs(spec_path: Path) -> None:
    """Дописывает описания 900146/900148/900149, если их ещё нет."""
    raw = spec_path.read_text(encoding="utf-8-sig", errors="ignore")
    lines = raw.splitlines()
    existing_ids = set()
    for line in lines[1:]:
        if not line.strip():
            continue
        parts = line.split(";", 2)
        if parts:
            existing_ids.add(parts[0].strip())

    additions = []
    for sid, title in HANDLE_SPEC_DEFS.items():
        if sid in existing_ids:
            continue
        additions.append(
            f"{sid};'{title}';'number';8;'Габариты и материалы'"
        )

    if not additions:
        return

    with tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", newline="\n", delete=False, dir=str(spec_path.parent)
    ) as tmp:
        tmp.write(raw)
        if raw and not raw.endswith("\n"):
            tmp.write("\n")
        tmp.write("\n".join(additions) + "\n")
        tmp_path = Path(tmp.name)
    tmp_path.replace(spec_path)


def build_values_rows(overlay_rows: list[dict]) -> list[str]:
    lines = []
    for row in overlay_rows:
        art = row["article"]
        values = [
            (BASE_SPECS["width"], row["width_no"]),
            (BASE_SPECS["height"], row["height_no"]),
            (BASE_SPECS["depth"], row["depth_no"]),
            (HANDLE_SPECS["width"], row["width_handle"]),
            (HANDLE_SPECS["height"], row["height_handle"]),
            (HANDLE_SPECS["depth"], row["depth_handle"]),
        ]
        for sid, val in values:
            if not val:
                continue
            lines.append(f"{art};{sid};'{val}'")
    return lines


def patch_values(values_path: Path, overlay_rows: list[dict]) -> tuple[int, int]:
    """Заменяет строки целевых габаритов у артикулов оверлея.

    Возвращает (удалено_старых, добавлено_новых).
    """
    target_articles = {r["article"] for r in overlay_rows}
    new_rows = build_values_rows(overlay_rows)
    removed = 0

    tmp_fd, tmp_name = tempfile.mkstemp(dir=str(values_path.parent), suffix=".tmp")
    try:
        with open(values_path, "r", encoding="utf-8", errors="ignore", newline="") as src, \
             open(tmp_fd, "w", encoding="utf-8", newline="") as dst:
            for idx, line in enumerate(src):
                if idx == 0:
                    dst.write(line)
                    if line and not line.endswith("\n"):
                        dst.write("\n")
                    continue
                if line.startswith("'") or ";" not in line:
                    dst.write(line)
                    continue
                parts = line.split(";", 2)
                art = parts[0].strip().strip("'")
                sid = parts[1].strip().strip("'") if len(parts) > 1 else ""
                if art in target_articles and sid in TARGET_IDS:
                    removed += 1
                    continue
                dst.write(line)
                if line and not line.endswith("\n"):
                    dst.write("\n")
            dst.write("\n".join(new_rows) + "\n")
        Path(tmp_name).replace(values_path)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise
    return removed, len(new_rows)


def apply(overlay_path: Path, spec_path: Path, values_path: Path) -> None:
    if not overlay_path.exists():
        raise FileNotFoundError(f"Оверлей не найден: {overlay_path}")
    if not spec_path.exists():
        raise FileNotFoundError(f"products_spec.csv не найден: {spec_path}")
    if not values_path.exists():
        raise FileNotFoundError(f"products_spec_values.csv не найден: {values_path}")

    overlay_rows = load_overlay(overlay_path)
    ensure_spec_defs(spec_path)
    removed, added = patch_values(values_path, overlay_rows)
    print(
        f"[✓] ВР32: оверлей {len(overlay_rows)} арт., "
        f"заменено строк {removed}, добавлено строк {added} -> {values_path.name}"
    )


def main() -> None:
    overlay = Path(sys.argv[1]) if len(sys.argv) > 1 else SCRIPT_DIR / "vr32_dims.csv"
    spec = Path(sys.argv[2]) if len(sys.argv) > 2 else SCRIPT_DIR / "products_spec.csv"
    values = Path(sys.argv[3]) if len(sys.argv) > 3 else SCRIPT_DIR / "products_spec_values.csv"
    apply(overlay, spec, values)


if __name__ == "__main__":
    main()
