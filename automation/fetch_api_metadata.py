#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Разовая генерация статических метаданных из API КЭАЗ (ключ НЕ хранится в репозитории):

  KEAZ_API_HASH=... python3 automation/fetch_api_metadata.py --write
  python3 automation/fetch_api_metadata.py --check

Артефакты (кладутся в репозиторий, клиент грузит их лениво и кэширует в IndexedDB):
  web/src/addons/product_meta.json.gz
    {"v":1,"items":{"<article>":["<tnved>", <category_id>]}}
  web/src/addons/category_designations.json.gz
    {"v":1,"items":{"<category_id>":{"title": "...", "intro": "...", "rows": [...]}}}
    для нестандартных таблиц: {"title":"...","html":"<raw HTML>"}

Чтобы не дёргать API ежедневно, скрипт запускается вручную.
"""

import argparse
import gzip
import html as html_lib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "web" / "src" / "addons"
PRODUCT_META_PATH = OUT_DIR / "product_meta.json.gz"
DESIGNATIONS_PATH = OUT_DIR / "category_designations.json.gz"

API_BASE = "https://keaz.ru/restapi"
CATEGORIES_PATH = "/catalog/categories.list.json"
PRODUCTS_PATH = "/catalog/products.list.json"


class ApiClient:
    def __init__(self, key: str, retries: int = 4, timeout: int = 40):
        self.key = key
        self.retries = retries
        self.timeout = timeout

    def post(self, path: str, body: dict) -> dict:
        data = json.dumps(body).encode("utf-8")
        last_err = None
        for attempt in range(self.retries):
            try:
                req = urllib.request.Request(
                    API_BASE + path,
                    data=data,
                    headers={
                        "Content-Type": "application/json",
                        "Hash": self.key,
                        "User-Agent": "KeazSearcherBot/1.0",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as exc:
                last_err = exc
                if isinstance(exc, urllib.error.HTTPError) and 400 <= exc.code < 500 and exc.code != 429:
                    break
                time.sleep(0.7 * (attempt + 1))
        raise RuntimeError(f"API {path} failed: {last_err}")


class TableParser(HTMLParser):
    """Достаёт таблицы designation в виде ячеек, сохраняя переносы строк из <br>/<p>/<li>."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables = []  # list[list[row[list[cell_text]]]]
        self._depth = 0
        self._table = None
        self._row = None
        self._cell = None
        self._cell_parts = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t == "table":
            if self._depth == 0:
                self._table = []
            self._depth += 1
            return
        if self._depth != 1:
            return
        if t == "tr":
            self._row = []
        elif t in ("td", "th") and self._row is not None:
            self._cell = True
            self._cell_parts = []
        elif t == "br":
            self._append("\n")
        elif t in ("p", "div", "li"):
            self._append("\n")

    def handle_startendtag(self, tag, attrs):
        if tag.lower() == "br" and self._cell:
            self._append("\n")

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "table":
            if self._depth == 1 and self._table is not None:
                self.tables.append(self._table)
                self._table = None
            self._depth = max(0, self._depth - 1)
            return
        if self._depth != 1:
            return
        if t in ("td", "th") and self._cell and self._row is not None:
            text = "".join(self._cell_parts)
            self._row.append(text)
            self._cell = None
            self._cell_parts = []
        elif t == "tr" and self._row is not None:
            if any(c.strip() for c in self._row):
                self._table.append(self._row)
            self._row = None
        elif t in ("p", "div", "li"):
            self._append("\n")

    def handle_data(self, data):
        if self._cell:
            self._cell_parts.append(data)

    def _append(self, s):
        if self._cell:
            self._cell_parts.append(s)


def clean_line(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").replace("\xa0", " ")).strip()


def cell_lines(text: str) -> list[str]:
    lines = []
    for line in str(text or "").replace("\r", "\n").split("\n"):
        line = clean_line(line)
        if line:
            lines.append(line)
    return lines


def is_header_row(cells: list[list[str]]) -> bool:
    if len(cells) != 2:
        return False
    a = clean_line(" ".join(cells[0])).lower().rstrip(":")
    b = clean_line(" ".join(cells[1])).lower().rstrip(":")
    if a in ("часть наименования", "часть обозначения", "обозначение", "параметр", "наименование"):
        return b in ("расшифровка", "значение", "описание")
    return False


def parse_option_code(line: str):
    s = clean_line(line)
    if not s:
        return None
    if s.startswith("*"):
        return None
    # убираем ведущий маркер-тире списка: "- 10", "- 2 (ЧК)"
    m = re.match(r"^[-–—]\s*(.+)$", s)
    rest = m.group(1).strip() if m else s

    # код - описание / код – описание
    m = re.match(r"^(.+?)\s+[-–—]\s+(.+)$", rest)
    if m:
        code = m.group(1).strip()
        if len(code) <= 24 and (code.isupper() or any(ch.isdigit() for ch in code)):
            return code
        return None

    # без разделителя: "- 10", "2 (ЧК)", "У3"
    m = re.match(r"^([^\s]+)(?:\s+\(.*\))?$", rest)
    if m:
        code = m.group(1).strip()
        if (
            len(code) <= 16
            and (code.isupper() or any(ch.isdigit() for ch in code))
            and re.fullmatch(r"[A-Za-zА-Яа-яЁё0-9.,/()_-]+", code)
        ):
            return code
    return None


def split_table_cells(raw_table):
    rows = []
    for row in raw_table:
        cells = [cell_lines(c) for c in row]
        if not any(cells):
            continue
        rows.append(cells)
    return rows


def parse_designation(html: str):
    """Возвращает dict с title/intro/rows либо title/html (fallback)."""
    parser = TableParser()
    parser.feed(html or "")
    raw_tables = parser.tables

    # intro: текст до первой таблицы
    before = re.split(r"<table\b", html or "", flags=re.I | re.S)[0]
    before_text = clean_line(
        html_lib.unescape(re.sub(r"<[^>]+>", " ", before))
    )

    if not raw_tables:
        return {"intro": before_text, "html": html or ""}

    all_rows = []
    has_complex = False
    complex_tables = []

    for raw_table in raw_tables:
        rows = split_table_cells(raw_table)
        if not rows:
            continue
        if not all(len(c) == 2 for c in rows):
            has_complex = True
            complex_tables.append(raw_table)
            continue
        table_rows = []
        for cells in rows:
            if is_header_row(cells):
                continue
            label = clean_line(" ".join(cells[0])).rstrip(":").strip()
            lines = cells[1]
            if not label or not lines:
                continue
            opts = []
            for line in lines:
                opts.append({"t": line, "c": parse_option_code(line)})
            table_rows.append({"label": label, "lines": opts})
        if table_rows:
            all_rows.extend(table_rows)

    if has_complex or not all_rows:
        return {"intro": before_text, "html": html or ""}
    result = {"intro": before_text, "rows": all_rows}
    return result


def fetch_categories(client: ApiClient):
    first = client.post(CATEGORIES_PATH, {"page": 1})
    pages = int(first.get("page_count") or 1)
    cats = list(first.get("categories") or [])
    for page in range(2, pages + 1):
        data = client.post(CATEGORIES_PATH, {"page": page})
        cats.extend(data.get("categories") or [])
    print(f"[i] Категорий из API: {len(cats)} (страниц: {pages})")

    items = {}
    simple = fallback = 0
    for cat in cats:
        designation = cat.get("designation")
        if not designation or not str(designation).strip():
            continue
        parsed = parse_designation(str(designation))
        entry = {"title": clean_line(cat.get("title") or "")}
        if parsed.get("rows"):
            entry["rows"] = parsed["rows"]
            if parsed.get("intro"):
                entry["intro"] = parsed["intro"]
            simple += 1
        else:
            entry["html"] = parsed.get("html", "")
            if parsed.get("intro"):
                entry["intro"] = parsed["intro"]
            fallback += 1
        items[str(cat.get("id"))] = entry
    print(f"[i] Структур обозначений: {len(items)} (таблицей: {simple}, fallback HTML: {fallback})")
    return items


def fetch_products_meta(client: ApiClient, workers: int = 6):
    first = client.post(PRODUCTS_PATH, {"page": 1})
    pages = int(first.get("page_count") or 1)
    print(f"[i] Товаров из API: total={first.get('total')}, страниц={pages}")

    def fetch_page(page: int):
        return client.post(PRODUCTS_PATH, {"page": page}).get("products") or []

    all_products = list(first.get("products") or [])
    done = 1
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(fetch_page, p) for p in range(2, pages + 1)]
        for fut in as_completed(futures):
            all_products.extend(fut.result())
            done += 1
            if done % 100 == 0 or done == pages:
                print(f"    страниц: {done}/{pages}")

    items = {}
    for p in all_products:
        article = str(p.get("article") or p.get("id") or "").strip()
        if not article:
            continue
        tnved = str(p.get("tnved") or "").strip()
        cat_id = p.get("category_id")
        try:
            cat_id = int(cat_id) if cat_id is not None else 0
        except (TypeError, ValueError):
            cat_id = 0
        if tnved or cat_id:
            items[article] = [tnved, cat_id]
    print(f"[i] Записей product_meta: {len(items)}")
    return items


def write_gzip_json(path: Path, payload: dict):
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    path.write_bytes(compressed)
    print(f"[✓] {path.relative_to(ROOT_DIR)}: {len(raw) / 1024:.1f} КБ JSON -> {len(compressed) / 1024:.1f} КБ gzip")


def check_files():
    ok = True
    for path, key in ((PRODUCT_META_PATH, "items"), (DESIGNATIONS_PATH, "items")):
        if not path.exists():
            print(f"[!] Нет файла: {path}")
            ok = False
            continue
        try:
            data = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))
            items = data.get(key)
            if not isinstance(items, dict):
                raise ValueError("нет объекта items")
            print(f"[✓] {path.name}: {len(items)} записей, v={data.get('v')}")
        except Exception as exc:
            print(f"[!] {path.name}: ошибка чтения: {exc}")
            ok = False
    if not ok:
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true", help="скачать данные из API и записать статические файлы")
    mode.add_argument("--check", action="store_true", help="проверить существующие файлы без запросов к API")
    ap.add_argument("--workers", type=int, default=6, help="параллельных запросов к products.list (по умолчанию 6)")
    args = ap.parse_args()

    if args.check:
        check_files()
        return

    key = os.environ.get("KEAZ_API_HASH", "").strip()
    if not key:
        print("[ОШИБКА] Не задан KEAZ_API_HASH. Пример: KEAZ_API_HASH=... python3 automation/fetch_api_metadata.py --write")
        sys.exit(2)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    client = ApiClient(key)

    print("=== Загрузка структуры обозначений (categories.list) ===")
    designations = fetch_categories(client)
    write_gzip_json(DESIGNATIONS_PATH, {"v": 1, "items": designations})

    print("=== Загрузка ТН ВЭД и категорий товаров (products.list) ===")
    meta = fetch_products_meta(client, workers=max(1, min(args.workers, 12)))
    write_gzip_json(PRODUCT_META_PATH, {"v": 1, "items": meta})

    print("[✓] Готово. Не забудьте поднять версию приложения/?v= для обновления кэша у клиентов.")


if __name__ == "__main__":
    main()
