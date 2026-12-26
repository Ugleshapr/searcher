# AGENTS.md — searcher-wasm

KEAZ product search: Rust/WASM search engine + static web app + Python data pipeline.

## Repo layout

```
crates/search-core/   # Rust search library; builds to WASM cdylib
crates/search-packer/ # CLI that packs base.csv → base.bin(.br)
web/                  # Static web app (index.html, src/app.js, worker.js, pkg/)
web/OptiBoxM/         # Configurator: data.json/prices.json + bom.js + export.js + UI
web/OptiBoxM/         # Lineup, per-cabinet specs, XLSX, ACB service, sectioning MVP
automation/optibox/   # XLSX source + data/prices checks for OptiBox
automation/           # Python pipeline that rebuilds base.csv/base.bin.br/tests/
tests/                # queries.json + comparison harnesses
```

`search-packer` depends on `search-core` via path.

## Branches & deployment

- `main` — production (Rust/WASM app from `web/`) at `/`.
- `dev` — preview copy of `main` at `/dev/`.
- `legacy/main`, `legacy/dev` — archived legacy JS app; not deployed.
- `rust-wasm` — archived pre-promotion branch; kept temporarily for rollback. Its CI workflows are removed: never build data from this branch.

`.github/workflows/deploy-pages.yml` publishes `main:web/` at the site root and `dev:web/` at `/dev`. The dev preview always receives the production database (`base.bin.br`, `version.json`, `products_spec*`) at deploy time. `/wasm/` is a temporary redirect to `/`. OptiBox M lives at `/OptiBoxM/` (and `/dev/OptiBoxM/` in preview); its `data.json` and `prices.json` are committed per branch, so a dev preview can lag behind `main` until the branch is synced.

`.github/workflows/build-wasm-base.yml` runs on `main`, rebuilds the database, commits `base.bin.br`, `web/base.bin.br`, `web/version.json`, `web/src/addons/products_spec*`, then triggers Pages deploy. (`base.csv` is gitignored and not committed.)

If you change the Rust `#[wasm_bindgen]` API, the updated glue must land on `main` and the Pages deploy must run before users see it.

## Release

- App version is `data-app-version` in `web/index.html`; user-facing notes are `web/src/addons/whatsnew/Release.md`.
- Tag releases as `vX.Y.Z` on `main` after the Pages deploy is green.
- Bump the explicit `?v=` query strings in `web/index.html` when changing CSS/JS/release notes; the inline cache-buster is gone.
- Rollback: tags are immutable. Deploy an older tag (or revert the release commit on `main`) and let Pages + `AppVersionGuard` move open tabs back. `v2.2.7` is the pre-preview fallback; the preview artifact is additive and is simply ignored by older code.

`app-version.json` is generated at deploy time from `data-app-version` (root and `/dev`). `AppVersionGuard` polls it on visibility changes and once a day, then forces a reload with an overlay. The file is gitignored; do not commit it. Existing legacy tabs still need one manual reload because they do not contain this guard.

## Scheduled build reliability

`build-wasm-base.yml` has an internal `schedule: cron: "35 3 * * *"` (03:35 UTC = 06:35 MSK), but GitHub Actions scheduled workflows have been experiencing platform-wide multi-hour delivery delays. The workflow accepts `workflow_dispatch` and has a daily idempotency check + concurrency guard, so it is safe to trigger from an external scheduler. It lives on `main` and builds the database there. A non-main dispatch fails with an explicit error.

Use `automation/trigger_wasm_build.py` with a fine-grained PAT that has `Actions: write`:

```bash
export GITHUB_TOKEN=ghp_...
python automation/trigger_wasm_build.py
```

Schedule the script at 03:35 UTC (e.g. via cron-job.org, Cloudflare Workers Cron, or a server cron). The workflow itself will skip if a successful run already completed today. The script dispatches `build-wasm-base.yml` by file path on `ref: main`; an external scheduler must do the same.

## Build commands

```bash
# Compile the packer CLI (use --bin; the other bin targets are stale)
cargo build --release -p search-packer --bin search-packer
# → target/release/search-packer

# Compile the WASM cdylib
cargo build --release --target wasm32-unknown-unknown -p search-core
# → target/wasm32-unknown-unknown/release/search_core.wasm

# Rust unit tests for the engine/normalizer/fuzzy modules
cargo test -p search-core
```

**Caveat:** `cargo test --workspace` and `cargo build --release -p search-packer` currently fail because `crates/search-packer/src/bin/bench.rs` and `src/bin/run_rust.rs` call `engine.search(query, limit)` with the old 2-argument signature; the API is now `engine.search(query, limit, smart_mode)`.

## Data pipeline (rebuilds `base.csv` and `base.bin.br`)

Prerequisites: Python 3.11+, `automation/requirements.txt` (`pandas`, `openpyxl`, `xlrd`), plus `brotli` and `requests`. Network access to `files.keaz.ru` is required.

```bash
# 1. Build packer once
cargo build --release -p search-packer --bin search-packer

# 2. Run full pipeline
python automation/run_pipeline.py
```

Pipeline order: download `keaz_import.zip` → `enrich_and_filter.py` (URL normalization + params) → `make_base_auto.py` (docs type filter + `base.csv`) → `search-packer` → `process_specs.py` → cleanup.

OptiBox data is separate from the main `base.csv` pipeline:

- `python3 automation/optibox/build_data.py --check` validates `web/OptiBoxM/data.json` against `automation/optibox/source/optibox-m-2026-11-27.xlsx` (articles, 114 frames, maps, external front panels).
- `python3 automation/optibox/build_sectioning.py --check` validates sectioning maps (shield guards, ACB guards, terminal boxes) against the same XLSX.
- `node automation/optibox/extract_prices.mjs --check` validates `web/OptiBoxM/prices.json` against the current `web/base.bin.br` (Rust/WASM).
- `python3 automation/optibox/compare_xlsx.py --write` recalculates the Excel sectioning workbook with `pycel` and compares article quantities with `bom.js`; requires `pycel` and `openpyxl` (dev-only). It writes `automation/optibox/reports/sectioning-diff.csv` and `.md`.

- `build-wasm-base.yml` runs `extract_prices.mjs --write` and commits `prices.json` after a base rebuild.
- `base.csv` is legacy and is not used for OptiBox.

MPT registry mapping is separate from the main pipeline:

- `automation/mpt_registry.json` contains registry series numbers and matching rules (category IDs, optional `name_any` for mixed categories, explicit `extra_articles`, and audited exceptions such as OptiDin BM63 4,5кА).
- `node automation/build_mpt_registry.mjs --report` prints per-series counts and mixed-category breakdown; `--write` generates `web/src/addons/mpt_registry.json.gz` (`{v:1, items:{article:number}}`); `--check` validates the artifact against current `base.bin.br` + `product_meta.json.gz`.
- Do not put registry numbers into `product_meta.json.gz` (it is regenerated from the KEAZ API). `build-wasm-base.yml` regenerates `mpt_registry.json.gz` after a base rebuild and commits it; `deploy-pages.yml` copies it into `/dev` like `products_spec*`.
- `node --test tests/test_mpt_registry.mjs` covers mapping/exclusions; both commands run in `rust.yml`.

Document type filtering is defined once in `automation/enrichment_config.json` → `files_filtering.include_patterns` and applied only by `make_base_auto.py` via `automation/doc_filter.py`. `enrich_and_filter.py` no longer filters by document type; it only applies `delete_urls`/`url_replacements`. The unified list includes `ПС` as a standalone token and `инструкция`; certificates are limited to `сертификат ТР ТС` to preserve the previous actual output.

Outputs:

- `base.csv` (gitignored, ~20 MB)
- `base.bin.br` and `web/base.bin.br` (tracked, ~1 MB)
- `web/version.json`
- `web/src/addons/products_spec*`, including `products_spec_preview.json.gz` (compact hint preview, ~250 KB)

`search-packer` expects `base.csv` with semicolon-separated columns:
`Наименование;Артикул;Цена;Документы;Характеристики;Количество`.

## WASM glue files

`web/pkg/search_core.js`, `search_core_bg.wasm`, and `.d.ts` are wasm-bindgen-generated glue. They are the files actually loaded by `web/worker.js`.

`crates/search-core/web/pkg/` contains an older generated set that does **not** export `get_all_items_json` / `search_articles_json`. Do not treat it as the source of truth for the web app.

The repo does not rely on `wasm-pack`; regenerate the glue with the `wasm-bindgen` CLI version that matches `Cargo.lock` (currently 0.2.130):

```bash
cargo build --release --target wasm32-unknown-unknown -p search-core
wasm-bindgen target/wasm32-unknown-unknown/release/search_core.wasm \
  --target web --out-dir /tmp/search-core-pkg --out-name search_core

cp /tmp/search-core-pkg/search_core.js \
   /tmp/search-core-pkg/search_core_bg.wasm \
   /tmp/search-core-pkg/search_core.d.ts \
   /tmp/search-core-pkg/search_core_bg.wasm.d.ts \
   web/pkg/

# wasm-bindgen omits the cache-buster; add the current app version.
sed -i "s|new URL('search_core_bg.wasm', import.meta.url)|new URL('search_core_bg.wasm?v=V2.2.1', import.meta.url)|" web/pkg/search_core.js
```

Keep `web/pkg/package.json` as-is (wasm-bindgen does not generate it). Also bump the `search_core.js?v=...` import in `web/worker.js` to the same version.

## Local web development

```bash
cd web
python -m http.server 8000
# open http://localhost:8000
```

Do **not** open `index.html` directly from `file://` — ES modules and the WASM worker need an HTTP origin.

The app caches `base.bin.br` in IndexedDB; `version.json` drives background updates. The CSP in `index.html` only allows `'self'`, `blob:`, `data:`, and `https://keaz.ru` for `connect-src`. Local assets carry explicit `?v=` query strings; the old inline cache-buster was removed because CSP blocked it.

`web/keaz-old-products.csv` is loaded with `cachePolicy: 'static'` by `withdrawn.js`, so its URL query is part of the IndexedDB cache key. When replacing this CSV, bump the `?v=` in `withdrawn.js` and the `withdrawn.js?v=` script tag in `index.html`.

`web/theme-init.js` runs in `<head>` before first paint, applies `plTheme`/`plAccentColor`, and prevents a light-theme flash for dark users. Keep its default accents (`#21808d` light, `#58a366` dark) in sync with `settings.js`. The global loader is hidden by default and `_setGlobalLoader` shows it only after 300 ms (minimum visible 400 ms), so cached starts do not flash.

`web/src/modules/utils/config.js` contains `__API_KEY_PLACEHOLDER__`; CI replaces it with `secrets.KEAZ_API_HASH`. Local tests of the availability API will fail unless you provide a real hash.

## OptiBox M

- UI: `web/OptiBoxM/index.html`, `app.js`, `preview.js`, `style.css`, `export.js`. Modes: Basic (wizard, supports up to 10 cabinets), Standard (single-scroll desk, desktop default), PRO (rail workbench); Standard and PRO share `mode: pro` and differ by `proLayout`.
- Data: `data.json` (single source; `data.js` is deleted) and `prices.json` (generated from `base.bin.br`).
- BOM: `bom.js` (`buildBom`, `validateConfig`, `getTierCapacity`), no DOM reads.
- Lineup: `lineupCabinets` in `app.js`; max 10 cabinets; localStorage key `plOptiboxLineup`; Basic can hold a lineup, but mixed Basic/Pro lineups cannot switch back to Basic; spec scopes `per-cabinet` (default), `merged`, `active`.
- Export: `export.js` writes minimal XLSX with a summary sheet and one sheet per cabinet; prices are only in XLSX, not in the UI.
- Sectioning: lower FB guards are per-block dividers in the `sectioning` group (2 per block up to 4 blocks, 1 per block above 4 or with ACB); `2a/2b/3a` are labels only; `3b/4a` add busbar guards and use cabinet depth for the upper FB guard; `4b` adds terminal boxes; `2x` adds a second cabinet; bus/cable cabinets are available for `1x`. Free FB height follows Excel: cabinet height − 400 mm. Maps live in `data.json.sectioning` and are generated by `build_sectioning.py`.
- Tests: `node --test tests/test_optibox_bom.mjs tests/test_optibox_data.mjs tests/test_optibox_export.mjs`.
- Data/prices/sectioning checks: `python3 automation/optibox/build_data.py --check`, `python3 automation/optibox/build_sectioning.py --check`, `node automation/optibox/extract_prices.mjs --check`.

## Testing quirks

- **Rust tests:** `cargo test -p search-core` (7 tests, passes). `.github/workflows/rust.yml` runs the same tests plus a `wasm32-unknown-unknown` build on `main`/`dev`. `cargo test --workspace` still fails due to stale benchmark binaries.
- **JS search tests:** `node --test tests/search.test.mjs` covers the normalizer and ranking regressions; the same command runs in `rust.yml`.
- **OptiBox tests:** `node --test tests/test_optibox_bom.mjs tests/test_optibox_data.mjs tests/test_optibox_export.mjs` covers BOM rules and catalog data integrity; also runs in `rust.yml`. The merged spec aggregates by article, not by display name, so quantities from all lineup cabinets are summed; the added 2x cabinet and the last lineup cabinet do not duplicate side panels; one side-panel set and one side-plinth set are assigned to the first cabinet for the whole assembly. `web/OptiBoxM/bom.js` is the pure BOM engine; `web/OptiBoxM/data.json` is the single data source (do not reintroduce `data.js`).
- **Python doc filter tests:** `python3 tests/test_doc_filter.py` covers the unified document rules (`ПС`, instructions, certificates, English exclusion) and URL normalization.
- **Python enrichment matching tests:** `python3 tests/test_enrich_match.py` covers quoted `products.csv` titles (contactors) and strict keyword matching.
- **Python hint preview tests:** `python3 tests/test_hint_preview.py` covers value-in-name filtering, catalog/ETIM archetypes, and the no-poles/modular/RCD rules.
- **JS comparison harness:** `tests/run_js.mjs` hard-codes absolute paths to a legacy checkout (`.../main/src` and `.../main/base.csv`). It is not self-contained and will not run against the current `web/` layout without edits.
- `tests/results_*.json` are gitignored and produced by the harnesses.

## Generated artifacts & `.gitignore`

Tracked generated files: `base.bin.br`, `web/base.bin.br`, `web/version.json`, `web/pkg/*`, `web/src/addons/products_spec*`, `web/src/addons/mpt_registry.json.gz`, `web/OptiBoxM/prices.json`.

Ignored: `target/`, `*.bin`, `*.bin.gz`, `base.csv`, `tests/results_*.json`, `__pycache__/`, `*.pyc`, `*.log`.

`base.bin` (uncompressed) is ignored; only the Brotli-compressed `base.bin.br` is kept.
