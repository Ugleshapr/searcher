#!/usr/bin/env node
// Извлекает цены OptiBox M из актуального base.bin.br (Rust/WASM-движок).
// Использование:
//   node automation/optibox/extract_prices.mjs --check
//   node automation/optibox/extract_prices.mjs --write
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import init, { init_engine_from_brotli, get_all_items_json } from '../../web/pkg/search_core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataPath = path.join(root, 'web/OptiBoxM/data.json');
const pricesPath = path.join(root, 'web/OptiBoxM/prices.json');
const wasmPath = path.join(root, 'web/pkg/search_core_bg.wasm');
const basePath = path.join(root, 'web/base.bin.br');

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

const prices = {};
const missing = [];
for (const art of Object.keys(data.catalog || {})) {
  const row = byArt.get(art);
  if (!row || row.price == null || String(row.price).trim() === '') {
    missing.push(art);
    continue;
  }
  prices[art] = String(row.price);
}

if (missing.length) {
  console.error('Нет цен для артикулов:', missing.length, missing.slice(0, 20));
  process.exit(1);
}

if (mode === 'check') {
  let current = {};
  try {
    current = JSON.parse(fs.readFileSync(pricesPath, 'utf8'));
  } catch (e) {}
  const same = Object.keys(prices).length === Object.keys(current).length
    && Object.entries(prices).every(([art, price]) => current[art] === price);
  if (!same) {
    console.error('prices.json не совпадает с base.bin.br. Запустите --write.');
    process.exit(1);
  }
  console.log(`OptiBox prices check: OK (${Object.keys(prices).length})`);
  process.exit(0);
}

fs.writeFileSync(pricesPath, JSON.stringify(prices, null, 2) + '\n', 'utf8');
console.log(`OptiBox prices: записано в prices.json (${Object.keys(prices).length})`);
