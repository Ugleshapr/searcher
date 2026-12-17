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
    def __init__(self, key: str, retries: int = 6, timeout: int = 40):
        self.key = key
        self.retries = max(retries, 6)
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
                if isinstance(exc, urllib.error.HTTPError):
                    if 400 <= exc.code < 500 and exc.code != 429:
                        break
                    if exc.code == 429:
                        # Уважаем Retry-After, иначе ждём с нарастающей паузой.
                        retry_after = exc.headers.get("Retry-After") if getattr(exc, "headers", None) else None
                        try:
                            pause = float(retry_after) if retry_after else 0.0
                        except (TypeError, ValueError):
                            pause = 0.0
                        time.sleep(max(pause, 5.0 * (attempt + 2)))
                        continue
                time.sleep(0.7 * (attempt + 1))
        raise RuntimeError(f"API {path} failed: {last_err}")


class TableParser(HTMLParser):
    """Собирает таблицы designation с учётом colspan/rowspan и вложенных таблиц."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables = []
        self._ctxs = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        a = dict(attrs)
        if t == "table":
            self._ctxs.append({"table": [], "row": None, "cell": None})
            return
        if not self._ctxs:
            return
        ctx = self._ctxs[-1]
        if t == "tr":
            ctx["row"] = []
        elif t in ("td", "th") and ctx["row"] is not None:
            ctx["cell"] = {
                "parts": [],
                "colspan": _safe_int(a.get("colspan"), 1),
                "rowspan": _safe_int(a.get("rowspan"), 1),
                "tag": t,
            }
            ctx["row"].append(ctx["cell"])
        elif t == "br" and ctx["cell"] is not None:
            ctx["cell"]["parts"].append("\n")
        elif t in ("p", "div", "li") and ctx["cell"] is not None:
            ctx["cell"]["parts"].append("\n")

    def handle_startendtag(self, tag, attrs):
        if tag.lower() == "br":
            if self._ctxs and self._ctxs[-1]["cell"] is not None:
                self._ctxs[-1]["cell"]["parts"].append("\n")

    def handle_endtag(self, tag):
        t = tag.lower()
        if not self._ctxs:
            return
        ctx = self._ctxs[-1]
        if t == "table":
            finished = self._ctxs.pop()
            if finished["table"]:
                self.tables.append(finished["table"])
            return
        if t in ("td", "th"):
            ctx["cell"] = None
        elif t == "tr":
            if ctx["row"] is not None and ctx["row"]:
                ctx["table"].append(ctx["row"])
            ctx["row"] = None
        elif t in ("p", "div", "li") and ctx["cell"] is not None:
            ctx["cell"]["parts"].append("\n")

    def handle_data(self, data):
        if self._ctxs and self._ctxs[-1]["cell"] is not None:
            self._ctxs[-1]["cell"]["parts"].append(data)


def _safe_int(value, default=1):
    try:
        n = int(str(value).strip())
        return n if n > 0 else default
    except Exception:
        return default


def clean_line(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").replace("\xa0", " ")).strip()


def cell_lines(text: str) -> list[str]:
    lines = []
    for line in str(text or "").replace("\r", "\n").split("\n"):
        line = clean_line(line)
        if line:
            lines.append(line)
    return lines


def is_header_cells(cells: list[list[str]]) -> bool:
    nonempty = [clean_line(" ".join(c)).lower().rstrip(":") for c in cells if c]
    if not nonempty:
        return False
    first = nonempty[0]
    if first in ("часть наименования", "часть обозначения", "обозначение", "параметр", "наименование"):
        return any(x in ("расшифровка", "значение", "описание") for x in nonempty[1:])
    if first in ("параметр", "наименование", "характеристика") and len(nonempty) >= 2 and nonempty[1] in ("значение", "расшифровка"):
        return True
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

    # код - описание / код – описание / код: описание
    rest_no_quotes = rest.lstrip('"\'«')
    m = re.match(r"^(.+?)\s*[-–—:]\s+(.+)$", rest_no_quotes)
    if m:
        code = m.group(1).strip().strip('"\'«»')
        if len(code) <= 24 and (code.isupper() or any(ch.isdigit() for ch in code)):
            return code
        return None

    # без разделителя: "- 10", "2 (ЧК)", "У3"
    m = re.match(r"^([^\s]+)(?:\s+\(.*\))?$", rest)
    if m:
        code = m.group(1).strip().strip('"\'«»')
        if (
            len(code) <= 16
            and (code.isupper() or any(ch.isdigit() for ch in code))
            and re.fullmatch(r"[A-Za-zА-Яа-яЁё0-9.,/()_-]+", code)
        ):
            return code
    return None


def _cell_text_lines(cell) -> list[str]:
    if not cell:
        return []
    return cell_lines("".join(cell.get("parts") or []))


def expand_table(raw_rows):
    """Раскрывает rowspan/colspan в прямоугольную сетку. Возвращает (rows, max_cols, full_width_rows)."""
    grid = []  # list[list[cell]]
    spans = {}  # col -> (rows_left_after_current, cell)
    max_cols = 0
    full_rows = []

    for row in raw_rows:
        row_cells = []
        full = len(row) == 1 and _safe_int(row[0].get("colspan"), 1) >= 2
        # заполняем активные rowspan-ячейки
        active_cols = set(spans.keys())
        cells_by_col = {}
        for col, (left, cell) in list(spans.items()):
            cells_by_col[col] = cell
            if left <= 1:
                spans.pop(col, None)
            else:
                spans[col] = (left - 1, cell)
        cur_col = 0
        for cell in row:
            while cur_col in cells_by_col:
                cur_col += 1
            cs = cell["colspan"]
            rs = cell["rowspan"]
            for k in range(cs):
                col = cur_col + k
                cells_by_col[col] = cell if k == 0 else {"parts": [], "colspan": 1, "rowspan": 1, "tag": cell.get("tag")}
            if rs > 1:
                for k in range(cs):
                    spans[cur_col + k] = (rs - 1, cell if k == 0 else {"parts": [], "colspan": 1, "rowspan": 1, "tag": cell.get("tag")})
            cur_col += cs
        if full:
            text = clean_line(" ".join(_cell_text_lines(row[0])))
            if text:
                full_rows.append(text)
            continue
        width = max([cur_col] + [c + 1 for c in cells_by_col.keys()])
        max_cols = max(max_cols, width)
        grid.append([cells_by_col.get(c, {"parts": []}) for c in range(width)])

    # добиваем строки до max_cols пустыми ячейками
    for r in grid:
        while len(r) < max_cols:
            r.append({"parts": []})
    return grid, max_cols, full_rows


def cell_lines_for_grid(cell):
    return _cell_text_lines(cell)


def _row_nonempty(cells):
    return any(_cell_text_lines(c) for c in cells)


def _trim_trailing_empty(cells):
    end = len(cells)
    while end > 0 and not _cell_text_lines(cells[end - 1]):
        end -= 1
    return cells[:end]


class TextBlockParser(HTMLParser):
    """Собирает <ol>/<ul>/<p> вне таблиц (для категорий без табличной структуры)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.table_depth = 0
        self.blocks = []
        self._current = None
        self._list_stack = []
        self._loose = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t == "table":
            self.table_depth += 1
            return
        if self.table_depth > 0:
            return
        if t in ("ol", "ul"):
            self._list_stack.append({"tag": t, "n": 0})
            return
        if t == "li":
            info = {"lines": [], "kind": "li", "ordinal": None}
            if self._list_stack:
                top = self._list_stack[-1]
                if top["tag"] == "ol":
                    top["n"] += 1
                    info["ordinal"] = top["n"]
            self._current = info
            return
        if t == "p":
            self._current = {"lines": [], "kind": "p"}
            return
        if t == "br":
            if self._current is not None:
                self._current["lines"].append("\n")
            else:
                self._loose.append("\n")
            return
        if t in ("div", "h1", "h2", "h3", "h4", "h5", "strong", "b") and self._current is not None:
            if t in ("div", "h1", "h2", "h3", "h4", "h5"):
                self._current["lines"].append("\n")

    def handle_startendtag(self, tag, attrs):
        if tag.lower() == "br" and self.table_depth == 0:
            if self._current is not None:
                self._current["lines"].append("\n")
            else:
                self._loose.append("\n")

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "table":
            self.table_depth = max(0, self.table_depth - 1)
            return
        if self.table_depth > 0:
            return
        if t in ("ol", "ul"):
            if self._list_stack:
                self._list_stack.pop()
            return
        if t == "li" and self._current is not None and self._current.get("kind") == "li":
            self._finish_current()
        elif t == "p" and self._current is not None and self._current.get("kind") == "p":
            self._finish_current()
        elif t in ("div", "h1", "h2", "h3", "h4", "h5") and self._current is not None:
            self._current["lines"].append("\n")

    def handle_data(self, data):
        if self.table_depth == 0:
            if self._current is not None:
                self._current["lines"].append(data)
            else:
                self._loose.append(data)

    def _finish_current(self):
        lines = cell_lines("".join(self._current.get("lines") or []))
        block = {"lines": lines, "kind": self._current["kind"], "ordinal": self._current.get("ordinal")}
        if lines:
            self.blocks.append(block)
        self._current = None


def split_block_lines(lines):
    """Разбивает строки на варианты по ';' и ':' (аккуратно, не ломая URL)."""
    out = []
    for line in lines:
        parts = [p.strip() for p in re.split(r";", line) if p.strip()]
        if not parts:
            continue
        expanded = []
        for part in parts:
            # "Описание: вариант" -> описание отдельной строкой, вариант отдельной
            m = re.match(r"^([^:]{4,}):\s+(.+)$", part)
            if m and "http" not in part.lower():
                expanded.append(m.group(1).strip())
                expanded.append(m.group(2).strip())
            else:
                expanded.append(part)
        for x in expanded:
            x = clean_line(x)
            if x:
                out.append(x)
    return out


def parse_text_blocks(html: str):
    bp = TextBlockParser()
    bp.feed(html or "")
    blocks = list(bp.blocks)
    if not blocks and bp._loose:
        loose_lines = cell_lines("".join(bp._loose))
        if loose_lines:
            blocks.append({"lines": loose_lines, "kind": "p", "ordinal": None})
    rows = []
    for b in blocks:
        lines = split_block_lines(b.get("lines") or [])
        if not lines:
            continue
        if b["kind"] == "li":
            label = str(b["ordinal"]) if b.get("ordinal") else "Пункт"
            opts = [{"t": line, "c": parse_option_code(line)} for line in lines]
            rows.append({"label": label, "lines": opts})
        else:
            # Абзац: каждая строка / блок с кодом в начале — отдельная карточка,
            # иначе одна карточка с пояснениями.
            for line in lines:
                m = re.match(r"^([A-Za-zА-Яа-яЁё0-9().-]{1,16})\s+[–—-]\s+(.+)$", line)
                label = m.group(1).strip() if m else "Пояснение"
                rows.append({"label": label, "lines": [{"t": line, "c": parse_option_code(line)}]})
    return rows


def parse_designation(html: str):
    """Возвращает dict с title/intro/rows и/или html (fallback для неразобранных таблиц)."""
    parser = TableParser()
    parser.feed(html or "")
    raw_tables = parser.tables
    before = re.split(r"<table\b", html or "", flags=re.I | re.S)[0]
    before_text = clean_line(html_lib.unescape(re.sub(r"<[^>]+>", " ", before)))

    if not raw_tables:
        block_rows = parse_text_blocks(html)
        if block_rows:
            return {"rows": block_rows}
        return {"intro": before_text, "html": html or ""}

    rows_out = []
    fallback_parts = []
    note_lines = []

    for raw_table in raw_tables:
        if not raw_table:
            continue
        grid, max_cols, full_rows = expand_table(raw_table)
        note_lines.extend(full_rows)
        effective_rows = []
        for row in grid:
            nonempty = [_cell_text_lines(c) for c in row if _cell_text_lines(c)]
            if len(nonempty) < 2:
                continue
            if is_header_cells(nonempty):
                continue
            effective_rows.append(nonempty)
        if not effective_rows:
            fallback_parts.append(_reconstruct_table(grid, full_rows))
            continue

        max_eff = max(len(r) for r in effective_rows)
        table_mode = "cols"
        if max_eff > 3:
            first_label_ok = all(
                len(clean_line(" ".join(r[0]))) > 12 or " " in clean_line(" ".join(r[0]))
                for r in effective_rows
            )
            idx_label_rows = sum(
                1
                for r in effective_rows
                if len(r) >= 3
                and len(clean_line(" ".join(r[0]))) <= 6
                and re.search(r"[A-Za-zА-Яа-яЁё]{3}", clean_line(" ".join(r[1])))
            )
            if idx_label_rows >= max(1, int(len(effective_rows) * 0.5)):
                table_mode = "index_label"
            elif first_label_ok:
                table_mode = "first_label"
            else:
                # Матрица кодов/чисел без подписей — оставляем как HTML-таблицу.
                fallback_parts.append(_reconstruct_table(grid, full_rows))
                continue

        parsed_any = False
        for nonempty in effective_rows:
            if table_mode == "index_label":
                if len(nonempty) >= 3:
                    first_text = clean_line(" ".join(nonempty[0])).rstrip(":").strip()
                    second_text = clean_line(" ".join(nonempty[1])).rstrip(":").strip()
                    label = clean_line(" · ".join(x for x in (first_text, second_text) if x)).strip()
                    lines = [line for cell in nonempty[2:] for line in cell]
                elif len(nonempty) == 2:
                    label = clean_line(" ".join(nonempty[0])).rstrip(":").strip()
                    lines = nonempty[1]
                else:
                    label = ""
                    lines = []
            elif table_mode == "first_label":
                first_text = clean_line(" ".join(nonempty[0])).rstrip(":").strip()
                label = first_text
                lines = [line for cell in nonempty[1:] for line in cell]
            elif len(nonempty) == 2:
                label = clean_line(" ".join(nonempty[0])).rstrip(":").strip()
                lines = nonempty[1]
            elif len(nonempty) == 3:
                first_text = clean_line(" ".join(nonempty[0])).rstrip(":").strip()
                second_text = clean_line(" ".join(nonempty[1])).rstrip(":").strip()
                if len(first_text) <= 12 and not re.search(r"\s[-–—]\s", first_text):
                    label = clean_line(first_text + " · " + second_text).rstrip(":").strip()
                    lines = nonempty[2]
                else:
                    label = first_text
                    lines = [line for cell in nonempty[1:] for line in cell]
            else:
                first_text = clean_line(" ".join(nonempty[0])).rstrip(":").strip()
                label = first_text
                lines = [line for cell in nonempty[1:] for line in cell]
            if not label or not lines:
                continue
            opts = [{"t": line, "c": parse_option_code(line)} for line in lines]
            parsed_any = True
            rows_out.append({"label": label, "lines": opts})
        if not parsed_any:
            fallback_parts.append(_reconstruct_table(grid, full_rows))

    merged_rows = []
    for row in rows_out:
        if merged_rows and merged_rows[-1]["label"] == row["label"]:
            merged_rows[-1]["lines"].extend(row["lines"])
        else:
            merged_rows.append(row)
    rows_out = merged_rows

    if not rows_out:
        block_rows = parse_text_blocks(html)
        if block_rows:
            rows_out = block_rows

    result = {}
    intro = before_text
    if not intro and note_lines:
        intro = clean_line(" ".join(note_lines[:4]))
    if intro:
        result["intro"] = intro[:500]
    if rows_out:
        result["rows"] = rows_out
    if fallback_parts:
        # Если совсем нет разобранных строк, отдаём исходный HTML целиком (там могут быть списки/пояснения).
        result["html"] = (html or "") if not rows_out else "\n".join(fallback_parts)
    if not rows_out and not fallback_parts:
        result["html"] = html or ""
    return result


def _reconstruct_table(grid, full_rows=None):
    out = ['<table class="content-ui-kit__table">']
    for note in (full_rows or []):
        out.append(f"<tr><td colspan=\"99\">{html_lib.escape(note)}</td></tr>")
    for row in grid:
        if not _row_nonempty(row):
            continue
        cells = []
        for cell in row:
            lines = _cell_text_lines(cell)
            if not lines:
                cells.append("<td></td>")
                continue
            inner = "<br />".join(html_lib.escape(x) for x in lines)
            cells.append(f"<td>{inner}</td>")
        out.append("<tr>" + "".join(cells) + "</tr>")
    out.append("</table>")
    return "\n".join(out)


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
            if parsed.get("html"):
                entry["html"] = parsed["html"]
            if parsed.get("intro"):
                entry["intro"] = parsed["intro"]
            if parsed.get("html"):
                fallback += 1
            else:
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
    ap.add_argument("--workers", type=int, default=2, help="параллельных запросов к products.list (по умолчанию 2)")
    ap.add_argument("--only", choices=("categories", "products"), help="обновить только один из артефактов")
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

    if args.only != "products":
        print("=== Загрузка структуры обозначений (categories.list) ===")
        designations = fetch_categories(client)
        write_gzip_json(DESIGNATIONS_PATH, {"v": 1, "items": designations})

    if args.only != "categories":
        print("=== Загрузка ТН ВЭД и категорий товаров (products.list) ===")
        meta = fetch_products_meta(client, workers=max(1, min(args.workers, 12)))
        write_gzip_json(PRODUCT_META_PATH, {"v": 1, "items": meta})

    print("[✓] Готово. Не забудьте поднять версию приложения/?v= для обновления кэша у клиентов.")


if __name__ == "__main__":
    main()
