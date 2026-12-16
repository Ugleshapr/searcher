#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import sys, re, ssl, shutil, json
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError

import pandas as pd
import csv

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from doc_filter import is_wanted_doc


# ──────────────────────────────────────────────────────────────────────────────
SOURCE_URL = "https://files.keaz.ru/ftp/keaz.xls?1755595229"
WAREHOUSES_FILE = "warehouses.json"
SHEET      = 0                             # номер/имя листа (0 — первый)
TMP_NAME   = "_source_download"            # базовое имя временного файла
# Если products-файл называется иначе — можно переопределить; иначе ищется автоматически
PRODUCTS_FILE = ""                         # например: "products.csv"
# ──────────────────────────────────────────────────────────────────────────────

NAME_SYNS = ["наименование","номенклатура","название","товар","позиция","product","item","name","наим","описание","model"]
ART_SYNS  = ["артикул","sku","код","article","part","номер","id"]
PRICE_VAT_PATTERNS = [
    r"цена\s*\(\s*с\s*ндс\s*\)",   # Цена (с НДС)
    r"цена\s*с\s*ндс",             # Цена с НДС
    r"price.*vat"                  # ENG fallback
]

def _engine_for_path(path: Path):
    """Выбрать движок чтения excel по расширению (нужно для SOURCE_URL .xls)."""
    return "xlrd" if path.suffix.lower() == ".xls" else None  # None → openpyxl/auto

def find_header_row(src_path: Path, max_rows=120, sheet=0) -> int:
    engine = _engine_for_path(src_path)
    try:
        raw = pd.read_excel(src_path, sheet_name=sheet, header=None, nrows=max_rows, dtype=str, engine=engine)
    except ImportError as e:
        if "xlrd" in str(e).lower():
            print("[ОШИБКА] Для чтения .xls установи: pip install xlrd")
        raise
    def has_syn(val, syns):
        if val is None or (isinstance(val, float) and pd.isna(val)): return False
        low = str(val).strip().lower()
        return any(s in low for s in syns)
    best_idx, best_score = 0, -1
    for i in range(len(raw)):
        row = raw.iloc[i].tolist()
        name_hit  = any(has_syn(v, NAME_SYNS) for v in row)
        art_hit   = any(has_syn(v, ART_SYNS)  for v in row)
        price_hit = any(has_syn(v, ["цена","руб","стоимость","price","amount"]) for v in row)
        score = int(name_hit) + int(art_hit) + int(price_hit)
        if score > best_score:
            best_idx, best_score = i, score
    return best_idx if best_score >= 0 else 0

def pick_col(columns, exact_list, syns):
    # точное совпадение (без регистра)
    for ex in exact_list:
        for c in columns:
            if str(c).strip().lower() == ex:
                return c
    # по вхождению синонимов
    for c in columns:
        low = str(c).strip().lower()
        if any(s in low for s in syns):
            return c
    return None

def clean_name(v):
    if pd.isna(v): return ""
    s = str(v).strip()
    s = re.sub(r"\s{2,}", " ", s)
    return s

def clean_article(v):
    if v is None or (isinstance(v, float) and pd.isna(v)): return ""
    return re.sub(r"\D+", "", str(v).strip())

def parse_price(v):
    if v is None or (isinstance(v, float) and pd.isna(v)): return None
    s = str(v).strip().replace(" ", "").replace(",", ".")
    try:
        return round(float(s), 2)
    except Exception:
        return None

def strip_outer_single_quotes(s: str) -> str:
    """Снять только внешние одинарные кавычки и схлопнуть пробелы."""
    if s is None:
        return ""
    s = str(s).strip()
    if len(s) >= 2 and s[0] == "'" and s[-1] == "'":
        s = s[1:-1]
    return re.sub(r"\s{2,}", " ", s).strip()

def download_to_script_dir(url: str) -> Path:
    if not url or url == "PUT_XLS_OR_XLSX_URL_HERE":
        print("[ОШИБКА] Укажи корректный SOURCE_URL в начале скрипта.")
        sys.exit(2)

    script_dir = Path(__file__).resolve().parent

    # Определим расширение по URL (по умолчанию .xls)
    ext = ".xls"
    low = url.lower()
    if low.endswith(".xlsx"):
        ext = ".xlsx"
    elif low.endswith(".xls"):
        ext = ".xls"
    elif low.endswith((".yml", ".yaml")):
        ext = ".yml"
    elif low.endswith(".xml"):
        ext = ".xml"

    tmp_path = script_dir / f"{TMP_NAME}{ext}"
    print(f"[i] Скачиваю:\n    {url}\n    → {tmp_path}")
    try:
        req = Request(url, headers={"User-Agent": "Mozilla/5.0"})
        ctx = ssl.create_default_context()
        with urlopen(req, context=ctx) as resp, open(tmp_path, "wb") as out:
            if hasattr(resp, "status") and resp.status != 200:
                print(f"[ОШИБКА] HTTP {resp.status} при скачивании {url}")
                sys.exit(3)
            shutil.copyfileobj(resp, out)
    except HTTPError as e:
        print(f"[ОШИБКА] HTTP {e.code}: {e.reason} — {url}")
        sys.exit(4)
    except URLError as e:
        print(f"[ОШИБКА] URL error: {e.reason} — {url}")
        sys.exit(5)
    except Exception as e:
        print(f"[ОШИБКА] Не удалось скачать файл: {e}")
        sys.exit(6)

    if not tmp_path.exists() or tmp_path.stat().st_size == 0:
        print("[ОШИБКА] Файл не найден/пустой после скачивания.")
        sys.exit(7)
    return tmp_path

def _find_products_file(search_dir: Path) -> Path | None:
    """Найти products.csv рядом со скриптом."""
    if PRODUCTS_FILE:
        p = (search_dir / PRODUCTS_FILE).resolve()
        return p if p.exists() else None
    p = (search_dir / "products.csv").resolve()
    return p if p.exists() else None

# ───────────────────────── поиск CSV с файлами документов ─────────────────────
def _find_products_files_csv(search_dir: Path) -> Path | None:
    for name in ("products_files_filtered.csv", "products_files.csv", "products.csv", "product.csv"):
        p = (search_dir / name).resolve()
        if p.exists():
            return p
    return None

def build_docs_map_from_csv(csv_path: Path) -> dict:
    """
    Возвращает словарь: art(str) -> list[str] вида 'Название URL'.
    CSV ожидается БЕЗ заголовков, разделитель ';', кодировка utf-8.
    Колонки: 0=Артикул, 1=Категория, 2=Название, 3=URL
    """
    try:
        df = pd.read_csv(
            csv_path,
            sep=';',
            header=None,
            dtype=str,
            encoding='utf-8',
            engine='python',
            on_bad_lines='skip',
        )
    except TypeError:
        # pandas < 1.3
        df = pd.read_csv(
            csv_path,
            sep=';',
            header=None,
            dtype=str,
            encoding='utf-8',
            engine='python',
            error_bad_lines=False,
        )
    except Exception as e:
        print(f"[!] Не удалось прочитать {csv_path.name}: {e}")
        return {}

    if df.shape[1] < 4:
        print(f"[!] В {csv_path.name} меньше 4 столбцов — колонка «Документы» пропущена.")
        return {}

    df = df.iloc[:, :4]
    df.columns = ["Артикул","Категория","Название","URL"]
    # очистка
    df["Артикул"] = df["Артикул"].map(lambda v: re.sub(r"\D+","", str(v)) if pd.notna(v) else "")
    df["Категория"] = df["Категория"].map(strip_outer_single_quotes)
    df["Название"]  = df["Название"].map(strip_outer_single_quotes)
    df["URL"]       = df["URL"].astype(str).str.strip()

    # единственная фильтрация по типам документов + не EN
    total_before = len(df)
    mask = df.apply(lambda r: is_wanted_doc(r["Категория"], r["Название"]), axis=1)
    df = df[mask & df["Артикул"].ne("") & df["URL"].ne("")]
    print(f"[i] Документы: отобрано {len(df)} из {total_before} по правилам doc_filter")

    # группировка по артикулу с устранением дублей по URL (сохранить порядок)
    docs_map = {}
    for art, grp in df.groupby("Артикул", sort=False):
        seen = set()
        items = []
        for _, row in grp.iterrows():
            url = row["URL"]
            if url in seen:
                continue
            seen.add(url)
            title = row["Название"] or ""
            items.append(f"{title} {url}".strip())
        if items:
            docs_map[art] = items
    print(f"[i] Документы из {csv_path.name}: артикулами покрыто {len(docs_map)}")
    return docs_map

# ───────────────────────── «Сайт ссылка» из products.csv ──────────────────────
def build_site_link_map_from_products(search_dir: Path) -> dict:
    """
    Читает products.csv (без заголовков) и возвращает art -> URL (берём только 0 и 13 колонки).
    0-й столбец — артикул/ID, 13-й — URL сайта.
    """
    prod_path = _find_products_file(search_dir)
    if not prod_path:
        print("[i] products.csv не найден — «Сайт ссылка» пропущена.")
        return {}

    try:
        pr = pd.read_csv(
            prod_path,
            sep=';',
            header=None,
            dtype=str,
            encoding='utf-8',
            engine='python',
            usecols=[0, 13],
            on_bad_lines='skip',           # pandas>=1.3
            quotechar='"',
            quoting=csv.QUOTE_MINIMAL,
            escapechar='\\',
            keep_default_na=False
        )
    except TypeError:
        # для старых pandas
        pr = pd.read_csv(
            prod_path,
            sep=';',
            header=None,
            dtype=str,
            encoding='utf-8',
            engine='python',
            usecols=[0, 13],
            error_bad_lines=False,         # устаревшее, но работает
            warn_bad_lines=True,
            quotechar='"',
            quoting=csv.QUOTE_MINIMAL,
            escapechar='\\',
            keep_default_na=False
        )
    except Exception as e:
        print(f"[!] Не удалось прочитать {prod_path.name}: {e}")
        return {}

    if pr.empty:
        print(f"[i] В {prod_path.name} нет данных — «Сайт ссылка» пропущена.")
        return {}

    pr.columns = ["Артикул", "URL"]
    pr["Артикул"] = pr["Артикул"].map(clean_article)
    pr["URL"] = pr["URL"].astype(str).str.strip()

    pr = pr[(pr["Артикул"] != "") & pr["URL"].str.match(r"^https?://", na=False)]
    m = dict(zip(pr["Артикул"], pr["URL"]))
    print(f"[i] «Сайт ссылка» из products: артикулами покрыто {len(m)}")
    return m


def _parse_qty_or_zero(s: str) -> int:
    if s is None:
        return 0
    s = str(s).strip()
    # только целые неотрицательные числа; всё остальное -> 0
    return int(s) if re.fullmatch(r"\d+", s) else 0

def load_warehouses(script_dir: Path) -> list[dict]:
    """Читает упорядоченный список складов из automation/warehouses.json."""
    path = script_dir / WAREHOUSES_FILE
    if not path.exists():
        raise RuntimeError(f"Не найден конфиг складов: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list) or not data:
        raise RuntimeError(f"Пустой или некорректный конфиг складов: {path}")
    for w in data:
        for key in ("key", "label", "yml_url"):
            if not str(w.get(key, "")).strip():
                raise RuntimeError(f"В warehouses.json не заполнено поле '{key}': {w}")
    return data


def parse_yml_quantities(yml_path: Path) -> dict:
    """
    Читает YML Yandex Market XML и строит карту: очищенный vendorCode -> quantity (int >=0).
    Ищем <offer> / <vendorCode> и <param name="quantity">...</param>.
    Ошибки парсинга пробрасываются наверх, чтобы пайплайн не записал нули.
    """
    import xml.etree.ElementTree as ET
    qmap: dict[str, int] = {}
    for _event, elem in ET.iterparse(str(yml_path), events=("end",)):
        tag = elem.tag.rsplit('}', 1)[-1]  # срез namespace, если есть
        if tag == "offer":
            art, qty = None, 0
            for child in list(elem):
                ctag = child.tag.rsplit('}', 1)[-1]
                if ctag == "vendorCode" and art is None:
                    art = clean_article(child.text)
                elif ctag == "param" and (child.attrib.get("name", "").strip().lower() == "quantity"):
                    qty = _parse_qty_or_zero(child.text)
            if art:
                qmap[art] = qty if qty > 0 else 0
            elem.clear()
    print(f"[i] Из YML считано количеств: {len(qmap)}")
    return qmap


def attach_quantities_from_yml(base_df: pd.DataFrame, script_dir: Path) -> pd.DataFrame:
    """
    Скачивает YML по каждому складу из warehouses.json, строит карты
    артикул -> количество, добавляет:
      - 6-й столбец «Количество» (сумма по всем складам),
      - столбцы «Остаток_<Название>» по каждому складу.
    Любая ошибка загрузки/парсинга YML — фатальная: не обнуляем остатки молча.
    """
    warehouses = load_warehouses(script_dir)
    qmaps: list[dict] = []

    for w in warehouses:
        url = w["yml_url"]
        label = w["label"]
        yml_path = None
        try:
            yml_path = download_to_script_dir(url)
            qmap = parse_yml_quantities(yml_path)
        except SystemExit as e:
            raise RuntimeError(
                f"Не удалось скачать YML для склада «{label}» ({url})"
            ) from e
        except Exception as e:
            raise RuntimeError(
                f"Не удалось обработать YML для склада «{label}» ({url}): {e}"
            ) from e
        finally:
            if yml_path is not None:
                try:
                    yml_path.unlink()
                    print(f"[i] Временный YML удалён: {yml_path.name}")
                except FileNotFoundError:
                    pass

        if not qmap:
            raise RuntimeError(f"YML для склада «{label}» пуст: {url}")
        qmaps.append(qmap)
        print(
            f"[i] Склад «{label}»: артикулов {len(qmap)}, "
            f"с остатком >0 — {sum(1 for v in qmap.values() if v > 0)}"
        )

    out = base_df.copy()
    arts = out["Артикул"].map(clean_article)
    rows = []
    for art in arts:
        rows.append([int(qmap.get(art, 0) or 0) for qmap in qmaps])

    totals = [sum(vals) for vals in rows]
    # вставляем именно 6-м столбцом (после «Характеристики»)
    out.insert(5, "Количество", totals)
    for idx, w in enumerate(warehouses):
        out[f"Остаток_{w['label']}"] = [vals[idx] for vals in rows]

    print(
        f"[i] Колонка «Количество» (сумма): >0 найдено для "
        f"{sum(1 for t in totals if t > 0)} позиций."
    )
    return out

def _extract_last_url(text: str) -> str:
    """Вытащить URL из конца строки '… https://…'. Нужен для дедупликации по URL."""
    if not text:
        return ""
    m = re.search(r"(https?://\S+)\s*$", text)
    return m.group(1) if m else ""

def attach_documents_column(base_df: pd.DataFrame, search_dir: Path, site_link_map: dict | None = None) -> pd.DataFrame:
    """
    Добавляет четвёртую колонку «Документы» (строки в ячейке разделены переносом строки).
    1) Берёт «Сайт ссылка» из products (если есть) и ставит ПЕРВОЙ строкой.
    2) Добавляет документы из products_files.csv / product.csv / products.csv.
    Дубликаты по URL отбрасываются, порядок сохраняется.
    """
    if site_link_map is None:
        site_link_map = {}

    csv_path = _find_products_files_csv(search_dir)
    docs_map = build_docs_map_from_csv(csv_path) if csv_path else {}

    out = base_df.copy()
    arts = out["Артикул"].map(clean_article)

    docs_col = []
    for a in arts:
        lines = []
        seen_urls = set()

        # 1) Сайт ссылка — первой строкой
        site_url = site_link_map.get(a, "")
        if site_url:
            lines.append(f"Сайт {site_url}")
            seen_urls.add(site_url)

        # 2) Остальные документы из CSV
        for item in docs_map.get(a, []):
            url = _extract_last_url(item)
            if url and url in seen_urls:
                continue
            if url:
                seen_urls.add(url)
            lines.append(item)

        docs_col.append("\n".join(lines))

    out.insert(3, "Документы", pd.Series(docs_col, index=out.index).fillna(""))  # 4-я колонка
    return out

def _find_enriched_file(search_dir: Path) -> Path | None:
    """Ищет enriched.csv рядом со скриптом."""
    p = (search_dir / "enriched.csv").resolve()
    return p if p.exists() else None

def _normalize_specs(text: str) -> str:
    """
    Удаляет ведущий код вида `272 |` в КАЖДОЙ строке и чистит пробелы.
    Сохраняет порядок строк и переносы.
    """
    if text is None or (isinstance(text, float) and pd.isna(text)):
        return ""
    s = str(text).replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln for ln in s.split("\n")]
    out_lines = []
    for ln in lines:
        ln2 = re.sub(r"^\s*\d+\s*\|\s*", "", ln).strip()
        if ln2:
            out_lines.append(ln2)
    return "\n".join(out_lines)

def attach_specs_from_enriched(base_df: pd.DataFrame, search_dir: Path) -> pd.DataFrame:
    """
    Если рядом лежит enriched.csv (без заголовков):
      col1=Артикул; col2=Наименование; col3=Характеристики
    то переносим по совпадению артикула в пятую колонку base.csv — «Характеристики».
    """
    enr_path = _find_enriched_file(search_dir)
    out = base_df.copy()
    insert_at = 4  # после «Документы»

    if not enr_path:
        out.insert(insert_at, "Характеристики", pd.Series([""] * len(out), index=out.index))
        print("[i] enriched.csv не найден — колонка «Характеристики» оставлена пустой.")
        return out

    try:
        enr = pd.read_csv(enr_path, sep=';', header=None, dtype=str, encoding='utf-8', engine='python')
    except Exception as e:
        print(f"[!] Не удалось прочитать enriched.csv: {e}")
        out.insert(insert_at, "Характеристики", pd.Series([""] * len(out), index=out.index))
        return out

    if enr.shape[1] < 3:
        print("[!] В enriched.csv меньше 3 столбцов — «Характеристики» пропущены.")
        out.insert(insert_at, "Характеристики", pd.Series([""] * len(out), index=out.index))
        return out

    enr = enr.iloc[:, :3].copy()
    enr.columns = ["Артикул", "НаименованиеEnriched", "Характеристики"]
    enr["Артикул"] = enr["Артикул"].map(clean_article)
    enr["Характеристики"] = enr["Характеристики"].map(_normalize_specs)

    enr = enr[(enr["Артикул"] != "") & enr["Характеристики"].astype(str).str.strip().ne("")]
    enr = enr.drop_duplicates(subset=["Артикул"], keep="first")

    m_specs = dict(zip(enr["Артикул"], enr["Характеристики"]))
    arts = out["Артикул"].map(clean_article)
    col = arts.map(m_specs).fillna("")
    out.insert(insert_at, "Характеристики", col)

    print(f"[i] Перенесены характеристики из enriched.csv для {int(col.astype(bool).sum())} позиций.")
    return out

def enrich_names_with_products(base_df: pd.DataFrame, search_dir: Path) -> pd.DataFrame:
    """
    base_df: 'Наименование','Артикул','Цена'
    products.csv: без заголовков; 0 = Артикул/ID, 2 = Наименование (в одинарных кавычках)
    """
    prod_path = _find_products_file(search_dir)
    if not prod_path:
        print("[i] products.csv не найден — обогащение пропущено.")
        return base_df

    try:
        pr = pd.read_csv(
            prod_path,
            sep=';',
            header=None,
            dtype=str,
            encoding='utf-8',
            engine='python',
            usecols=[0, 2],
            on_bad_lines='skip',
            quotechar='"',
            quoting=csv.QUOTE_MINIMAL,
            escapechar='\\',
            keep_default_na=False
        )
    except TypeError:
        pr = pd.read_csv(
            prod_path,
            sep=';',
            header=None,
            dtype=str,
            encoding='utf-8',
            engine='python',
            usecols=[0, 2],
            error_bad_lines=False,
            warn_bad_lines=True,
            quotechar='"',
            quoting=csv.QUOTE_MINIMAL,
            escapechar='\\',
            keep_default_na=False
        )
    except Exception as e:
        print(f"[!] Не удалось прочитать {prod_path.name}: {e}")
        return base_df

    if pr.empty:
        print(f"[i] В {prod_path.name} нет данных — обогащение пропущено.")
        return base_df

    pr.columns = ["Артикул", "НовоеИмя"]
    pr["Артикул"] = pr["Артикул"].map(clean_article)
    pr["НовоеИмя"] = pr["НовоеИмя"].map(strip_outer_single_quotes)

    prod = pr[(pr["Артикул"] != "") & pr["НовоеИмя"].astype(str).str.strip().ne("")] \
            .drop_duplicates(subset=["Артикул"], keep="first")

    out = base_df.copy()
    out["__art"] = out["Артикул"].map(clean_article)

    m = dict(zip(prod["Артикул"], prod["НовоеИмя"]))
    new_names = out["__art"].map(m)
    mask = new_names.notna() & new_names.astype(str).str.strip().ne("")
    replaced = int(mask.sum())
    if replaced:
        out.loc[mask, "Наименование"] = new_names[mask]
        print(f"[i] Заменено наименований по products: {replaced}")
    else:
        print("[i] Совпадений артикулов не найдено — замен нет.")

    return out.drop(columns=["__art"], errors="ignore")


def main():
    script_dir = Path(__file__).resolve().parent

    # 1) Скачивание исходника (xls/xlsx) в папку скрипта
    src_path = download_to_script_dir(SOURCE_URL)

    # 2) Чтение и авто-определение заголовков
    engine = _engine_for_path(src_path)
    try:
        hdr = find_header_row(src_path, sheet=SHEET)
        print(f"[i] Строка заголовков (0-based): {hdr}")
        df = pd.read_excel(src_path, sheet_name=SHEET, header=hdr, dtype=str, engine=engine)
    except ImportError as e:
        if "xlrd" in str(e).lower():
            print("[ОШИБКА] Для чтения .xls установи: pip install xlrd")
        try: src_path.unlink()
        except FileNotFoundError: pass
        sys.exit(8)
    except Exception as e:
        try: src_path.unlink()
        except FileNotFoundError: pass
        print(f"[ОШИБКА] Не удалось прочитать Excel: {e}")
        sys.exit(9)

    # Удаляем пустые/Unnamed колонки
    df = df.loc[:, ~df.columns.to_series().astype(str).str.match(r"^Unnamed:")]
    df.columns = [str(c).strip() for c in df.columns]

    # 3) Поиск нужных колонок
    c_name = pick_col(list(df.columns), ["номенклатура","наименование"], NAME_SYNS)
    c_art  = pick_col(list(df.columns), ["артикул"], ART_SYNS)

    # Цена строго «с НДС»: ищем по шаблонам; если нет — 0.00
    c_price = None
    for c in df.columns:
        low = str(c).strip().lower()
        if any(re.search(p, low) for p in PRICE_VAT_PATTERNS):
            c_price = c
            break

    print(f"[i] Колонки: name='{c_name}' | article='{c_art}' | price(VAT)='{c_price}'")

    if c_name is None or c_art is None:
        try: src_path.unlink()
        except FileNotFoundError: pass
        print("[ОШИБКА] Не нашли обязательные колонки: 'Номенклатура/Наименование' и/или 'Артикул'.")
        sys.exit(10)

    # 4) Очистка/сборка
    name  = df[c_name].map(clean_name)
    art   = df[c_art].map(clean_article)
    price = (df[c_price].map(parse_price) if c_price else pd.Series([0.0]*len(df)))

    base = pd.DataFrame({"Наименование": name, "Артикул": art, "Цена": price})
    base = base[(base["Наименование"] != "") | (base["Артикул"] != "")].copy()

    # --- 4.1) Добавляем позиции из vp.csv ---
    vp_path = script_dir / "vp.csv"
    if vp_path.exists():
        try:
            vp = pd.read_csv(
                vp_path,
                sep=';',
                header=0,            # есть заголовки: Наименование;Артикул
                dtype=str,
                encoding='utf-8-sig',  # чтобы спокойно читать файл с BOM
                engine='python'
            )
        except Exception as e:
            print(f"[!] Не удалось прочитать vp.csv: {e}")
            vp = None

        if vp is not None:
            # ожидаем колонки ровно "Наименование" и "Артикул"
            cols = {str(c).strip().lower(): c for c in vp.columns}
            name_col = cols.get("наименование")
            art_col  = cols.get("артикул")

            if not name_col or not art_col:
                print("[!] В vp.csv нет колонок 'Наименование' и/или 'Артикул' — пропущено.")
            else:
                vp_df = pd.DataFrame({
                    "Наименование": vp[name_col].map(clean_name),
                    "Артикул": vp[art_col].map(clean_article),
                    "Цена": 0.0
                })
                vp_df = vp_df[(vp_df["Наименование"] != "") | (vp_df["Артикул"] != "")]
                print(f"[i] Из vp.csv добавлено позиций: {len(vp_df)}")
                base = pd.concat([base, vp_df], ignore_index=True)
    else:
        print("[i] vp.csv не найден — добавление позиций пропущено.")


    # 5) Обогащение наименований из products.csv (если есть)
    base = enrich_names_with_products(base, script_dir)

    # 5.0) Построить карту «Сайт ссылка» из products.csv (если есть)
    site_link_map = build_site_link_map_from_products(script_dir)
    
    # 5.0.1) Добавить автогенерацию ссылки для отсутствующих артикулов
    for art in base["Артикул"]:
        art_clean = clean_article(art)
        if art_clean and art_clean not in site_link_map:
            site_link_map[art_clean] = f"https://keaz.ru/catalog/product/{art_clean}"

    # 5.1) Колонка «Документы»: сначала «Сайт ссылка», затем документы из CSV (если есть)
    base = attach_documents_column(base, script_dir, site_link_map=site_link_map)

    # 5.2) Колонка 5: «Характеристики» из enriched.csv (если есть)
    base = attach_specs_from_enriched(base, script_dir)

    # 5.3) Колонка 6: «Количество» и остатки по складам из YML по vendorCode
    base = attach_quantities_from_yml(base, script_dir)

    # 6) Сохранение base.csv в ПАПКЕ СКРИПТА
    csv_path = script_dir / "base.csv"
    qty_cols = [c for c in base.columns if str(c).startswith("Остаток_")]
    base[["Наименование","Артикул","Цена","Документы","Характеристики","Количество", *qty_cols]]\
        .to_csv(csv_path, index=False, sep=';', encoding='utf-8-sig')
    print(f"[✓] Готово: {len(base)} строк")
    print(f"[→] {csv_path}")

    # 7) Удаляем исходный временный файл
    try:
        src_path.unlink()
        print(f"[i] Временный файл удалён: {src_path.name}")
    except FileNotFoundError:
        pass

if __name__ == "__main__":
    main()

