#!/usr/bin/env node
// Предсобирает справочники модульного DIN-оборудования:
//   web/base.bin.br + web/src/addons/products_spec_values.json.gz
//   -> web/DIN/modular_catalog.json      (лёгкая классификация для COPY)
//   -> web/DIN/modular_products.json.gz  (товары + параметры для /DIN/)
//   -> web/DIN/products_index.json.gz    (поиск по всем товарам для /DIN/)
//
// Использование:
//   node automation/din/build_modular_catalog.mjs --check
//   node automation/din/build_modular_catalog.mjs --write
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import init, { init_engine_from_brotli, get_all_items_json } from '../../web/pkg/search_core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const wasmPath = path.join(root, 'web/pkg/search_core_bg.wasm');
const basePath = path.join(root, 'web/base.bin.br');
const specsPath = path.join(root, 'web/src/addons/products_spec.json');
const valuesGzPath = path.join(root, 'web/src/addons/products_spec_values.json.gz');
const outputPath = path.join(root, 'web/DIN/modular_catalog.json');
const productsPath = path.join(root, 'web/DIN/modular_products.json.gz');
const indexGzPath = path.join(root, 'web/DIN/products_index.json.gz');

const mode = process.argv.includes('--write') ? 'write' : process.argv.includes('--check') ? 'check' : null;
if (!mode) {
  console.error('Укажите --check или --write');
  process.exit(2);
}

const specDefs = JSON.parse(fs.readFileSync(specsPath, 'utf8'));
const titleToIds = new Map();
for (const [id, def] of Object.entries(specDefs)) {
  const title = String(def.title || '').trim();
  if (!title) continue;
  if (!titleToIds.has(title)) titleToIds.set(title, []);
  titleToIds.get(title).push(Number(id));
}

function idsFor(title) {
  const ids = titleToIds.get(title);
  if (!ids || !ids.length) throw new Error(`В products_spec.json нет характеристики «${title}»`);
  return new Set(ids);
}

function idsLike(needle) {
  const result = new Set();
  const lower = needle.toLowerCase();
  for (const [title, ids] of titleToIds) {
    if (title.toLowerCase().includes(lower)) ids.forEach(id => result.add(id));
  }
  return result;
}

const ID = {
  type: idsFor('Тип оборудования'),
  etim: idsFor('Категория ETIM'),
  mount: idsFor('Способ крепления (монтажа)'),
  poles: idsFor('Количество полюсов'),
  totalPoles: idsFor('Общее количество полюсов'),
  gabarit: idsFor('Габарит'),
  moduleWidth: idsFor('Ширина в количестве модулей'),
  widthMm: idsFor('Габариты изделия: Ширина (мм)'),
  heightMm: idsFor('Габариты изделия: Высота (мм)'),
  depthMm: idsFor('Габариты изделия: Глубина (мм)'),
  nominal: idsFor('Номинальный ток In (А)'),
  characteristic: idsFor('Характеристика диапазона отключения'),
  icu: idsFor('Предельная коммутационная способность переменного тока Icu (кА)'),
  en60898: idsFor('Отключающая способность по EN 60898 (кА)'),
  inc: idsFor('Номинальный условный ток короткого замыкания Inc, А'),
  leakage: idsFor('Номинальный отключающий дифференциальный ток (мА)'),
  contacts: idsLike('Количество нормально замкнутых'),
};

function pick(specs, ids) {
  for (const sid of ids) {
    if (specs.has(sid)) {
      const value = specs.get(sid);
      if (value != null && String(value).trim() !== '') return String(value).trim();
    }
  }
  return '';
}

function toNumber(value) {
  if (value == null) return null;
  const normalized = String(value).trim().replace(',', '.').replace(/\s+/g, '');
  if (!normalized) return null;
  const match = normalized.match(/^-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : null;
}

function normalizeKind(type, etim, name) {
  const t = (type || '').toLowerCase();
  const e = (etim || '').toLowerCase();
  const n = (name || '').toLowerCase();

  if (t.includes('выключатель автоматический модульный')) return 'breaker';
  if (t.includes('авдт') || e.includes('дифавтомат')) return 'rcbo';
  if (t.includes('вдт без защиты') || e.includes('устройство защитного отключения') || e.includes('выключатель дифференциального тока')) return 'rcd';
  if (t.includes('дугового пробоя') || n.includes('уздп') || e.includes('дугового пробоя')) return 'afdd';
  if (t.includes('выключатель нагрузки') || t.includes('выключатель-разъединитель')) return 'load_switch';
  if (t.includes('контактор')) return 'contactor';
  if (t.includes('реле') || e.includes('промежуточное реле')) return 'relay';
  if (t.includes('розетка') || e.includes('розетка модульная')) return 'socket';
  if (t.includes('лампа сигнальная') || e.includes('световой индикатор')) return 'signal_lamp';
  if (t.includes('ограничитель импульсных перенапряжений') || e.includes('устройство защиты от перенапряжения')) return 'spd';
  if (t.includes('привод моторный')) return 'motor_drive';
  if (t.includes('блок вспомогательных контактов')) return 'aux_contacts';
  if (t.includes('кнопка управления')) return 'button';
  if (t.includes('ограничитель тока')) return 'current_limiter';
  if (t.includes('пускатель')) return 'starter';
  if (e.includes('модульный автоматический выключатель')) return 'breaker';
  if (e.includes('модульный контактор')) return 'contactor';
  if (e.includes('выключатель/переключатель нагрузки')) return 'load_switch';
  if (e.includes('устройство защиты от перенапряжения')) return 'spd';
  return null;
}

function categoryFor(kind, poles) {
  if (kind === 'breaker' && Number.isInteger(poles) && poles >= 1 && poles <= 4) {
    return {
      category: `outgoing_${poles}p`,
      roleDefault: 'outgoing',
      inputCategory: `input_${poles}p`,
    };
  }
  if (kind === 'rcbo') {
    if (poles === 4) return { category: 'rcbo_4p', roleDefault: 'outgoing' };
    if (poles === 2) return { category: 'rcbo_rcd_2p', roleDefault: 'outgoing' };
  }
  if (kind === 'rcd') {
    if (poles === 4) return { category: 'rcd_4p', roleDefault: 'outgoing' };
    if (poles === 2) return { category: 'rcbo_rcd_2p', roleDefault: 'outgoing' };
  }
  if (kind === 'afdd') {
    return {
      category: poles === 2 ? 'afdd_2p' : 'afdd_attachment',
      roleDefault: 'outgoing',
    };
  }
  return null;
}

const wasm = fs.readFileSync(wasmPath);
await init({ module_or_path: wasm });
init_engine_from_brotli(new Uint8Array(fs.readFileSync(basePath)));
const items = JSON.parse(get_all_items_json());
const byArticle = new Map(items.map(item => [String(item.article).trim(), item]));

const valuesRaw = JSON.parse(zlib.gunzipSync(fs.readFileSync(valuesGzPath)).toString('utf8'));
if (!valuesRaw || typeof valuesRaw !== 'object' || Array.isArray(valuesRaw)) {
  throw new Error('Неожиданный формат products_spec_values.json.gz');
}

const articles = {};
const products = {};
const byKind = {};
const productsByKind = {};

for (const article of Object.keys(valuesRaw).sort()) {
  const item = byArticle.get(article);
  if (!item) continue;

  const pairs = valuesRaw[article];
  if (!Array.isArray(pairs)) continue;
  const specs = new Map(pairs.map(([sid, val]) => [Number(sid), val]));

  const mount = pick(specs, ID.mount);
  if (!/din/i.test(mount)) continue;

  const type = pick(specs, ID.type);
  const etim = pick(specs, ID.etim);
  const kind = normalizeKind(type, etim, item.name);
  if (!kind) continue;

  let poles = toNumber(pick(specs, ID.poles));
  if (!Number.isInteger(poles)) poles = toNumber(pick(specs, ID.totalPoles));
  poles = Number.isInteger(poles) ? poles : null;

  let modules = toNumber(pick(specs, ID.moduleWidth));
  if (modules == null) {
    const gabarit = pick(specs, ID.gabarit);
    const match = gabarit.match(/\d+(?:[.,]\d+)?/);
    if (match) modules = toNumber(match[0]);
  }
  const widthMm = toNumber(pick(specs, ID.widthMm));
  if (modules == null && widthMm != null) {
    modules = Math.round((widthMm / 18) * 2) / 2;
  }

  const heightMm = toNumber(pick(specs, ID.heightMm));
  const depthMm = toNumber(pick(specs, ID.depthMm));

  const entry = {
    kind,
    poles,
    modules,
    widthMm,
    heightMm,
    depthMm,
  };
  const category = categoryFor(kind, poles);
  if (category) Object.assign(entry, category);

  articles[article] = entry;
  byKind[kind] = (byKind[kind] || 0) + 1;

  // Расширенная карточка для /DIN/ (поиск и подбор по параметрам).
  const product = {
    name: String(item.name || '').trim(),
    kind,
    subtype: type || '',
    poles,
    modules,
    widthMm,
    heightMm,
    depthMm,
  };
  if (category) Object.assign(product, category);

  const nominalA = toNumber(pick(specs, ID.nominal));
  if (nominalA != null) product.nominalA = nominalA;

  const characteristic = pick(specs, ID.characteristic);
  if (characteristic) product.characteristic = characteristic;

  let breakingCapacityKa = toNumber(pick(specs, ID.icu));
  if (breakingCapacityKa == null) breakingCapacityKa = toNumber(pick(specs, ID.en60898));
  if (breakingCapacityKa != null) product.breakingCapacityKa = breakingCapacityKa;

  let shortCircuitWithstandA = toNumber(pick(specs, ID.inc));
  if (shortCircuitWithstandA == null && breakingCapacityKa != null) {
    shortCircuitWithstandA = Math.round(breakingCapacityKa * 1000);
  }
  if (shortCircuitWithstandA != null) product.shortCircuitWithstandA = shortCircuitWithstandA;

  const leakageMa = toNumber(pick(specs, ID.leakage));
  if (leakageMa != null) product.leakageMa = leakageMa;

  const contacts = pick(specs, ID.contacts);
  if (contacts) product.contacts = contacts;

  products[article] = product;
  productsByKind[kind] = (productsByKind[kind] || 0) + 1;
}

const payload = {
  schemaVersion: 1,
  source: {
    base: 'web/base.bin.br',
    specs: 'web/src/addons/products_spec_values.json.gz',
  },
  meta: {
    articleCount: Object.keys(articles).length,
    byKind: Object.fromEntries(Object.entries(byKind).sort(([a], [b]) => a.localeCompare(b))),
  },
  articles,
};

const productsPayload = {
  schemaVersion: 1,
  source: {
    base: 'web/base.bin.br',
    specs: 'web/src/addons/products_spec_values.json.gz',
  },
  meta: {
    articleCount: Object.keys(products).length,
    byKind: Object.fromEntries(Object.entries(productsByKind).sort(([a], [b]) => a.localeCompare(b))),
  },
  articles: products,
};

const indexPayload = {
  schemaVersion: 1,
  source: 'web/base.bin.br',
  items: items
    .map(item => [String(item.article || '').trim(), String(item.name || '').trim()])
    .filter(([article, name]) => article && name)
    .sort((a, b) => a[0].localeCompare(b[0])),
};
const indexJson = JSON.stringify(indexPayload);

function readCurrentJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

if (mode === 'check') {
  if (JSON.stringify(readCurrentJson(outputPath)) !== JSON.stringify(payload)) {
    console.error('web/DIN/modular_catalog.json не совпадает с base/specs. Запустите --write.');
    process.exit(1);
  }
  let currentProducts = null;
  try {
    currentProducts = JSON.parse(zlib.gunzipSync(fs.readFileSync(productsPath)).toString('utf8'));
  } catch (e) {}
  if (JSON.stringify(currentProducts) !== JSON.stringify(productsPayload)) {
    console.error('web/DIN/modular_products.json.gz не совпадает с base/specs. Запустите --write.');
    process.exit(1);
  }
  let currentIndex = null;
  try {
    currentIndex = JSON.parse(zlib.gunzipSync(fs.readFileSync(indexGzPath)).toString('utf8'));
  } catch (e) {}
  if (JSON.stringify(currentIndex) !== indexJson) {
    console.error('web/DIN/products_index.json.gz не совпадает с base.bin.br. Запустите --write.');
    process.exit(1);
  }
  console.log(`DIN modular catalog check: OK (${payload.meta.articleCount} артикулов, ${indexPayload.items.length} в поиске)`);
  process.exit(0);
}

fs.writeFileSync(outputPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
fs.writeFileSync(productsPath, zlib.gzipSync(Buffer.from(JSON.stringify(productsPayload)), { level: 9 }));
fs.writeFileSync(indexGzPath, zlib.gzipSync(Buffer.from(indexJson), { level: 9 }));
console.log(`DIN modular catalog: записано ${payload.meta.articleCount} артикулов`);
console.log(`DIN modular products: записано ${productsPayload.meta.articleCount} артикулов`);
console.log(`DIN products index: записано ${indexPayload.items.length} позиций (${fs.statSync(indexGzPath).size} байт)`);
console.log('по типам:', payload.meta.byKind);
