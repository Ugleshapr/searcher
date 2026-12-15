#!/usr/bin/env node
// Извлекает canonical-названия, цены и наличие для артикулов DIN-подбора
// из актуального base.bin.br (Rust/WASM-движок).
//
// Использование:
//   node automation/din/extract_prices.mjs --check
//   node automation/din/extract_prices.mjs --write
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import init, { init_engine_from_brotli, get_all_items_json } from '../../web/pkg/search_core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataPath = path.join(root, 'web/DIN/data.json');
const pricesPath = path.join(root, 'web/DIN/prices.json');
const wasmPath = path.join(root, 'web/pkg/search_core_bg.wasm');
const basePath = path.join(root, 'web/base.bin.br');

// Артикулы, которых может не быть в прайсе; для них UI берёт fallback-имя
// из web/DIN/data.json -> catalog.
const KNOWN_MISSING = new Set(['234388', '279154']);

const mode = process.argv.includes('--write') ? 'write' : process.argv.includes('--check') ? 'check' : null;
if (!mode) {
  console.error('Укажите --check или --write');
  process.exit(2);
}

const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const wasm = fs.readFileSync(wasmPath);
await init({ module_or_path: wasm });
init_engine_from_brotli(new Uint8Array(fs.readFileSync(basePath)));
const items = JSON.parse(get_all_items_json());
const byArt = new Map(items.map(item => [String(item.article).trim(), item]));

const result = {};
const missing = [];
for (const art of Object.keys(data.catalog || {}).sort()) {
  const row = byArt.get(art);
  if (!row) {
    if (!KNOWN_MISSING.has(art)) missing.push(art);
    continue;
  }
  const name = String(row.name || '').trim();
  const price = row.price == null ? '' : String(row.price).trim();
  const quantity = Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : 0;
  if (!name) {
    missing.push(art);
    continue;
  }
  result[art] = { name, price, quantity };
}

if (missing.length) {
  console.error('Нет данных в base.bin.br для артикулов:', missing.length, missing.slice(0, 20));
  process.exit(1);
}

if (mode === 'check') {
  let current = {};
  try {
    current = JSON.parse(fs.readFileSync(pricesPath, 'utf8'));
  } catch (e) {}
  const same = JSON.stringify(current) === JSON.stringify(result);
  if (!same) {
    console.error('web/DIN/prices.json не совпадает с base.bin.br. Запустите --write.');
    process.exit(1);
  }
  console.log(`DIN prices check: OK (${Object.keys(result).length} из ${Object.keys(data.catalog || {}).length})`);
  process.exit(0);
}

fs.writeFileSync(pricesPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(`DIN prices: записано в prices.json (${Object.keys(result).length} артикулов)`);
