#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Единый источник правил для документов КЭАЗ.

Используется двумя шагами пайплайна:
  - enrich_and_filter.py — только нормализация URL (delete/replacements);
  - make_base_auto.py   — единственная фильтрация по типам документов.

Правила лежат в enrichment_config.json -> files_filtering.
"""

import json
import re
from pathlib import Path
from typing import Optional

SCRIPT_DIR = Path(__file__).resolve().parent
CONFIG_PATH = SCRIPT_DIR / "enrichment_config.json"

_CONFIG = None
_COMPILED = None


def load_config(path: Optional[Path] = None) -> dict:
    """Загрузить конфиг. Без path — кешируется на время процесса."""
    global _CONFIG
    if path is None and _CONFIG is not None:
        return _CONFIG

    cfg_path = Path(path) if path else CONFIG_PATH
    with open(cfg_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    if path is None:
        _CONFIG = cfg
    return cfg


def _compile_rules():
    global _COMPILED
    if _COMPILED is not None:
        return _COMPILED

    cfg = load_config().get("files_filtering", {})
    patterns = cfg.get("include_patterns")

    # Обратная совместимость со старым ключом keywords.
    if not patterns:
        patterns = [re.escape(k) for k in cfg.get("keywords", [])]

    compiled = tuple(re.compile(p, re.IGNORECASE) for p in patterns)
    exclude_english = bool(cfg.get("exclude_english", True))
    _COMPILED = (compiled, exclude_english)
    return _COMPILED


def _is_en_text(text: str) -> bool:
    if not text:
        return False
    return bool(
        re.search(r"\(\s*en\s*\)", text, flags=re.IGNORECASE)
        or re.search(r"\b(en|eng|english)\b", text, flags=re.IGNORECASE)
    )


def is_wanted_doc(category: str, title: str) -> bool:
    """Нужен ли документ: проверяем категорию и название по общим правилам."""
    patterns, exclude_english = _compile_rules()
    text = f"{category or ''} {title or ''}"

    if exclude_english and _is_en_text(text):
        return False

    return any(pattern.search(text) for pattern in patterns)


def normalize_doc_line(line: str, cfg: Optional[dict] = None) -> Optional[str]:
    """
    Применить delete_urls и url_replacements к строке products_files.csv.
    Возвращает None, если строку нужно удалить.
    """
    if cfg is None:
        cfg = load_config()

    files_cfg = cfg.get("files_filtering", {})

    if any(url in line for url in files_cfg.get("delete_urls", [])):
        return None

    for old_url, new_url in files_cfg.get("url_replacements", {}).items():
        line = line.replace(old_url, new_url)

    return line
