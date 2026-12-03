# OptiBox M — данные

Источник: `source/optibox-m-2026.xlsx` (листы «Артикулы» и «Таблица подбора»).
Приёмник: `web/OptiBoxM/data.json`.

## Команды

```bash
python3 automation/optibox/build_data.py --check
python3 automation/optibox/build_data.py --write
```

`--check` используется в CI. Он проверяет:

- названия артикулов в `catalog` против листа «Артикулы»;
- все 114 каркасов и их поля против «Таблицы подбора»;
- все артикулы, на которые ссылаются карты `data.json`;
- `external_front_panels_perf`;
- двери кабельного отсека 600 мм;
- отсутствие BOM/управляющих символов и дублей названий.

`--write` синхронизирует названия, каркасы и `external_front_panels_perf`. Богатые карты
(пластроны, двери, ограждения, аксессуары) пока поддерживаются в `data.json` вручную:
они уже сверены с каталогом и покрыты JS-тестами.

## Известные особенности XLSX

- В «Таблице подбора» для 1600×800/1000/1200 при глубине 600 указана боковая панель
  419647 вместо 419646. В `build_data.py` есть `LOOKUP_OVERRIDES`; каталог и лист
  «Артикулы» подтверждают 419646.
- Лист «Таблица подбора (2)» содержит старые артикулы 306xxx и не используется.
- Ячейки количеств в «Автоподборе» статичны (например, 1 при нескольких дверях),
  поэтому правила количества живут в `web/OptiBoxM/bom.js`, а не в XLSX.

## Цены

Цены берутся не из `base.csv` (это устаревший легаси-файл), а из актуального
`web/base.bin.br` через Rust/WASM:

```bash
node automation/optibox/extract_prices.mjs --check
node automation/optibox/extract_prices.mjs --write
```

Скрипт инициализирует `web/pkg/search_core.js` из `base.bin.br`, достаёт `price`
для всех артикулов OptiBox и пишет `web/OptiBoxM/prices.json`.
