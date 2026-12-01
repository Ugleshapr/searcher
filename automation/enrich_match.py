#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Чистые функции сопоставления товаров для enrich_and_filter.

Вынесены отдельно, чтобы их можно было тестировать без pandas.
"""

import re


def clean_val(s) -> str:
    """Убирает пробелы и обрамляющие кавычки из значения выгрузки."""
    if s is None:
        return ""
    try:
        if s != s:  # NaN без зависимости от pandas
            return ""
    except Exception:
        pass
    return str(s).strip().strip("'").strip('"')


def build_matcher(strict_word: str, keywords):
    """Возвращает функцию matches(values) для строки products.csv.

    strict_word проверяется только в начале значения (после clean_val),
    остальные ключевые слова — как подстроки. Это позволяет ловить
    «Контактор ...», но не описание катушки «... для управления контактором».
    """
    strict = (strict_word or "").strip()
    kw_lower = [k.strip().lower() for k in keywords if k and k.strip()]
    strict_lower = strict.lower()
    other_kw = [k for k in kw_lower if k != strict_lower]
    strict_re = re.compile(
        rf"^\s*{re.escape(strict)}(?:\b|[^0-9A-Za-zА-Яа-яЁё])",
        re.IGNORECASE,
    )

    def matches(values) -> bool:
        for val in values:
            text = clean_val(val).lower()
            if strict_re.search(text):
                return True
            for kw in other_kw:
                if kw in text:
                    return True
        return False

    return matches
