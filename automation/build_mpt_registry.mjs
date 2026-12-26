#!/usr/bin/env node
// Собирает карту «артикул -> номер реестровой записи МПТ» из правил
// automation/mpt_registry.json и актуального каталога (base.bin.br + product_meta).
//
// Использование:
//   node automation/build_mpt_registry.mjs --report
//   node automation/build_mpt_registry.mjs --write
//   node automation/build_mpt_registry.mjs --check
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import init, {
  init_engine_from_brotli,
  get_all_items_json,
} from '../web/pkg/search_core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rulesPath = path.join(root, 'automation/mpt_registry.json');
const metaPath = path.join(root, 'web/src/addons/product_meta.json.gz');
const designationsPath = path.join(root, 'web/src/addons/category_designations.json.gz');
const outPath = path.join(root, 'web/src/addons/mpt_registry.json.gz');
const wasmPath = path.join(root, 'web/pkg/search_core_bg.wasm');
const basePath = path.join(root, 'web/base.bin.br');

const mode = process.argv.includes('--write')
  ? 'write'
  : process.argv.includes('--check')
    ? 'check'
    : process.argv.includes('--report')
      ? 'report'
      : null;
if (!mode) {
  console.error('Укажите --report, --write или --check');
  process.exit(2);
}

function fail(message) {
  console.error(`[ОШИБКА] ${message}`);
  process.exit(1);
}

function readGzipJson(filePath) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf8'));
}

const rulesDoc = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
const series = Array.isArray(rulesDoc.series) ? rulesDoc.series : [];
if (!series.length) fail('в automation/mpt_registry.json нет series');

const metaDoc = readGzipJson(metaPath);
const meta = metaDoc.items || {};
const designations = readGzipJson(designationsPath).items || {};

await init({ module_or_path: fs.readFileSync(wasmPath) });
init_engine_from_brotli(new Uint8Array(fs.readFileSync(basePath)));
const items = JSON.parse(get_all_items_json());

const categoryIdsInMeta = new Set(
  Object.values(meta)
    .map(value => (Array.isArray(value) ? Number(value[1]) : NaN))
    .filter(Number.isInteger)
);
const knownCategories = new Set([
  ...categoryIdsInMeta,
  ...Object.keys(designations).map(Number).filter(Number.isInteger),
]);

// --- Валидация правил ---
const numbers = new Set();
const categoryRules = new Map();
for (const rule of series) {
  const label = rule?.name || rule?.number || '(без названия)';
  if (!rule || typeof rule !== 'object') fail('некорректная запись series');
  if (!rule.name || !String(rule.name).trim()) fail('у серии нет name');
  if (!/^\d+$/.test(String(rule.number || ''))) fail(`${label}: некорректный номер`);
  if (numbers.has(String(rule.number))) fail(`${label}: номер ${rule.number} повторяется`);
  numbers.add(String(rule.number));
  if (!Array.isArray(rule.categories) || !rule.categories.length) {
    fail(`${label}: пустой список categories`);
  }
  for (const rawId of rule.categories) {
    const cid = Number(rawId);
    if (!Number.isInteger(cid)) fail(`${label}: некорректный category id ${rawId}`);
    if (!knownCategories.has(cid)) fail(`${label}: неизвестная категория ${cid}`);
    if (!categoryRules.has(cid)) categoryRules.set(cid, []);
    categoryRules.get(cid).push(rule);
  }
  if (rule.name_any != null) {
    if (
      !Array.isArray(rule.name_any) ||
      !rule.name_any.length ||
      rule.name_any.some(value => typeof value !== 'string' || !value.trim())
    ) {
      fail(`${label}: name_any должен быть непустым массивом строк`);
    }
  }
  if (rule.extra_articles != null) {
    if (
      !Array.isArray(rule.extra_articles) ||
      rule.extra_articles.some(value => !/^\d+$/.test(String(value)))
    ) {
      fail(`${label}: extra_articles должен быть массивом артикулов`);
    }
  }
}

// В одной категории с разными номерами каждая серия обязана иметь name_any,
// иначе невозможно однозначно разделить артикулы.
for (const [cid, rules] of categoryRules) {
  const distinctNumbers = new Set(rules.map(rule => String(rule.number)));
  if (distinctNumbers.size > 1 && rules.some(rule => !Array.isArray(rule.name_any))) {
    fail(`категория ${cid} назначена нескольким сериям без name_any`);
  }
}

const rulesByExtraArticle = new Map();
for (const rule of series) {
  for (const rawArt of rule.extra_articles || []) {
    const art = String(rawArt).trim();
    if (!rulesByExtraArticle.has(art)) rulesByExtraArticle.set(art, []);
    rulesByExtraArticle.get(art).push(rule);
  }
}

function matchRules(article, categoryId, name) {
  const hits = new Map();
  for (const rule of rulesByExtraArticle.get(article) || []) {
    hits.set(String(rule.number), rule);
  }
  if (categoryId != null && categoryRules.has(categoryId)) {
    for (const rule of categoryRules.get(categoryId)) {
      if (rule.name_any && !rule.name_any.some(token => name.includes(token))) continue;
      hits.set(String(rule.number), rule);
    }
  }
  return [...hits.values()];
}

// --- Построение карты только по актуальным позициям из base.bin.br ---
const articleMap = new Map();
const stats = new Map();
const samples = new Map();
const categoryStats = new Map();
const extraSeen = new Set();
const unknownMetaArticles = [];
const collisions = [];

for (const rule of series) {
  stats.set(String(rule.number), 0);
  samples.set(String(rule.number), []);
}

for (const item of items) {
  const article = String(item.article ?? '').trim();
  if (!article) continue;
  const name = String(item.name ?? '');
  const metaEntry = meta[article];
  const categoryId =
    Array.isArray(metaEntry) && Number.isInteger(Number(metaEntry[1]))
      ? Number(metaEntry[1])
      : null;

  if (rulesByExtraArticle.has(article)) extraSeen.add(article);
  if (!metaEntry && !rulesByExtraArticle.has(article)) unknownMetaArticles.push(article);

  const hits = matchRules(article, categoryId, name);
  if (hits.length > 1) {
    collisions.push({
      article,
      name,
      numbers: hits.map(rule => rule.number),
    });
    continue;
  }
  if (hits.length === 1) {
    const rule = hits[0];
    const number = String(rule.number);
    if (!articleMap.has(article)) {
      articleMap.set(article, number);
      stats.set(number, (stats.get(number) || 0) + 1);
      const list = samples.get(number) || [];
      if (list.length < 3) list.push({ article, name });
      samples.set(number, list);
    }
  }

  if (categoryId != null && categoryRules.has(categoryId)) {
    if (!categoryStats.has(categoryId)) {
      categoryStats.set(categoryId, { mapped: 0, unmapped: 0, samplesUnmapped: [] });
    }
    const entry = categoryStats.get(categoryId);
    if (hits.length === 1) entry.mapped += 1;
    else {
      entry.unmapped += 1;
      if (entry.samplesUnmapped.length < 3) {
        entry.samplesUnmapped.push({ article, name });
      }
    }
  }
}

for (const art of rulesByExtraArticle.keys()) {
  if (!extraSeen.has(art)) {
    console.warn(`[!] extra_article ${art} отсутствует в base.bin.br — пропущен`);
  }
}

if (collisions.length) {
  for (const hit of collisions.slice(0, 20)) {
    console.error(
      `[КОНФЛИКТ] ${hit.article}: ${hit.name} -> ${hit.numbers.join(', ')}`
    );
  }
  fail(`конфликтов маппинга: ${collisions.length}`);
}

const result = {};
for (const article of [...articleMap.keys()].sort()) {
  result[article] = articleMap.get(article);
}
const payload = { v: 1, items: result };
const raw = Buffer.from(JSON.stringify(payload), 'utf8');
const gz = zlib.gzipSync(raw, { level: 9 });

function printReport() {
  console.log(`Источник правил: automation/mpt_registry.json (${series.length} серий)`);
  console.log(
    `Актуальных позиций в base.bin.br: ${items.length}, с номером реестра МПТ: ${articleMap.size}`
  );
  console.log('');
  for (const rule of series) {
    const number = String(rule.number);
    const count = stats.get(number) || 0;
    const list = samples.get(number) || [];
    console.log(
      `${number}  ${String(count).padStart(5)}  ${rule.name}` +
        (rule.name_any ? `  [фильтр: ${rule.name_any.join(', ')}]` : '') +
        (rule.extra_articles ? `  [доп. артикулы: ${rule.extra_articles.join(', ')}]` : '')
    );
    for (const sample of list.slice(0, 2)) {
      console.log(`         ${sample.article}  ${sample.name}`);
    }
  }
  console.log('');
  console.log('Смешанные категории (где применяется name_any):');
  for (const [cid, rules] of [...categoryRules.entries()].sort((a, b) => a[0] - b[0])) {
    if (new Set(rules.map(rule => String(rule.number))).size < 2) continue;
    const entry = categoryStats.get(cid) || {
      mapped: 0,
      unmapped: 0,
      samplesUnmapped: [],
    };
    console.log(
      `  категория ${cid}: размечено ${entry.mapped}, без номера ${entry.unmapped}`
    );
    for (const sample of entry.samplesUnmapped) {
      console.log(`    без номера: ${sample.article}  ${sample.name}`);
    }
  }
  if (Array.isArray(rulesDoc.exceptions)) {
    console.log('');
    console.log('Явные исключения (не получают номер):');
    for (const exception of rulesDoc.exceptions) {
      const cats = exception.categories || [];
      let count = 0;
      for (const item of items) {
        const entry = meta[String(item.article ?? '').trim()];
        const cid = Array.isArray(entry) ? Number(entry[1]) : null;
        if (cats.includes(cid)) count += 1;
      }
      console.log(`  ${cats.join(', ')}: ${count} поз. — ${exception.reason}`);
    }
  }
  console.log('');
  console.log(`Не найдено в product_meta (не из rules): ${unknownMetaArticles.length}`);
  console.log(
    `JSON: ${(raw.length / 1024).toFixed(1)} КБ, gzip: ${(gz.length / 1024).toFixed(1)} КБ`
  );
}

if (mode === 'report') {
  printReport();
  process.exit(0);
}

if (mode === 'write') {
  fs.writeFileSync(outPath, gz);
  printReport();
  console.log(`\n[✓] Записано: ${path.relative(root, outPath)} (${articleMap.size} записей)`);
  process.exit(0);
}

if (mode === 'check') {
  let currentDoc;
  try {
    currentDoc = readGzipJson(outPath);
  } catch (error) {
    fail(`не удалось прочитать ${path.relative(root, outPath)}: ${error.message}`);
  }
  const current = currentDoc?.items || {};
  const currentKeys = Object.keys(current);
  const same =
    currentKeys.length === Object.keys(result).length &&
    Object.entries(result).every(([article, number]) => current[article] === number);
  if (!same) {
    fail('mpt_registry.json.gz не совпадает с правилами и текущей базой. Запустите --write.');
  }
  console.log(`MPT registry check: OK (${articleMap.size})`);
  process.exit(0);
}
