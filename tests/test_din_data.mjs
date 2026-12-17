import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const db = require('../web/DIN/data.json');
const prices = require('../web/DIN/prices.json');
const modular = require('../web/DIN/modular_catalog.json');
const golden = require('./fixtures/din_golden.json');

const PRO_CODES = ['NKR', 'NNR', 'VKR', 'VNR'];
const PRO_CAPS = [8, 12, 18, 24, 36, 48, 60];
const METAL_FAMILIES = ['shrn_ip41', 'shrn_ip66', 'shmp_ip41', 'shmp_ip66', 'shrv_ip41'];
const PRO_FAMILIES = [
  'optibox_pro_wall_transparent',
  'optibox_pro_wall_opaque',
  'optibox_pro_flush_transparent',
  'optibox_pro_flush_opaque',
];

test('data.json: базовая структура и аппараты', () => {
  assert.equal(db.schemaVersion, 1);
  assert.equal(db.source, 'automation/din/source/podbor-din.xlsx');
  assert.equal(db.apparatus.length, 26);
  assert.equal(new Set(db.apparatus.map(a => a.id)).size, 26);
  for (const a of db.apparatus) {
    assert.ok(a.label && a.group, a.id);
    assert.ok(a.modules > 0, `${a.id}: modules`);
    assert.ok(a.nSlots >= 0 && a.peSlots >= 0, `${a.id}: slots`);
  }
  assert.deepEqual(db.inputCurrents, [63, 100, 125]);
  assert.deepEqual(db.npModes.map(m => m.id), [
    'bar_with_insulators',
    'insulated_busbar',
    'cross_module',
  ]);
});

test('data.json: только разрешённые семейства корпусов', () => {
  const ids = Object.keys(db.enclosureFamilies).sort();
  assert.deepEqual(ids, [...METAL_FAMILIES, ...PRO_FAMILIES].sort());
  assert.ok(!Object.values(db.enclosureFamilies).some(f => f.line === 'optibox_p'));
  assert.ok(!Object.values(db.enclosureFamilies).some(f => /OptiBox P(?!\s*RO)/.test(f.label)));
});

test('data.json: металлические семейства и эталонный корпус', () => {
  for (const id of METAL_FAMILIES) {
    const family = db.enclosureFamilies[id];
    assert.ok(family.enclosures.length > 0, id);
    for (const e of family.enclosures) {
      assert.match(e.article, /^\d{5,6}$/, `${id}: ${e.article}`);
      assert.ok(e.capacity > 0);
      assert.ok(e.busbar.article && e.busbar.name && e.busbar.qty > 0);
      assert.ok(e.blanks.article && e.blanks.name && e.blanks.qty > 0);
    }
  }
  const target = db.enclosureFamilies.shrn_ip41.enclosures.find(e => e.article === golden.expected.enclosure.article);
  assert.ok(target, 'эталонный корпус 367453 отсутствует');
  assert.equal(target.capacity, golden.expected.enclosure.capacity);
  assert.equal(target.name, golden.expected.enclosure.name);

  // В прайсе 367449 — один корпус 1200х600 (120 модулей); дубля на 150 нет.
  assert.deepEqual(
    db.enclosureFamilies.shmp_ip66.enclosures.map(e => e.capacity),
    [15, 30, 45, 60, 90, 120, 220]
  );
  const shmpArticles = db.enclosureFamilies.shmp_ip66.enclosures.map(e => e.article);
  assert.equal(new Set(shmpArticles).size, shmpArticles.length);
});

test('data.json: полная линейка OptiBox PRO (28 корпусов)', () => {
  let count = 0;
  for (const id of PRO_FAMILIES) {
    const family = db.enclosureFamilies[id];
    assert.equal(family.line, 'optibox_pro');
    assert.equal(family.material, 'plastic');
    assert.deepEqual(family.enclosures.map(e => e.capacity), PRO_CAPS);
    for (const e of family.enclosures) {
      count += 1;
      assert.match(e.article, /^379\d{3}$/);
      assert.ok(e.busbar.article === '350571' && e.busbar.qty > 0);
      assert.ok(e.blanks.article === '309048' && e.blanks.qty === e.busbar.qty * 2);
      assert.ok(prices[e.article]?.name?.includes('OptiBox Pro'), e.article);
      assert.ok(PRO_CODES.some(code => prices[e.article].name.includes(`-${code}-IP40`)), e.article);
    }
  }
  assert.equal(count, 28);
});

test('data.json: правила multi-PRO и коннектор', () => {
  const rules = db.rules;
  assert.equal(rules.maxOptiboxProBoxes, 4);
  assert.equal(rules.optiboxProBoxCapacity, 60);
  assert.equal(rules.optiboxProConnectorArticle, '379844');
  assert.equal(rules.optiboxProConnectorMaxQty, 3);
  assert.ok(db.catalog['379844']);
  assert.ok(prices['379844']?.name?.includes('Коннектор OptiBox Pro'));
  assert.ok(!db.enclosureTree.some(n => n.id === 'auto'), 'режим Авто должен быть удалён');
  assert.ok(db.enclosureTree.some(n => n.id === 'optibox_pro'));
  assert.equal(db.defaults.enclosureBranch, 'shrn_ip41');
  assert.ok(db.enclosureFamilies[db.defaults.enclosureBranch]);
});

test('data.json: справочники шин и кросс-модулей', () => {
  assert.equal(db.crossModules.length, 8);
  assert.equal(db.insulatedBusbars.length, 12);
  assert.equal(db.standaloneBusbars.length, 44);
  for (const e of db.crossModules) assert.ok(e.article && e.modules > 0 && e.current > 0, e.id);
  for (const e of db.insulatedBusbars) assert.ok(['N', 'PE'].includes(e.polarity) && e.ways > 0 && e.lengthMm > 0, e.id);
  for (const e of db.standaloneBusbars) assert.ok(['N', 'PE'].includes(e.polarity) && e.ways > 0 && e.lengthMm > 0, e.id);
  assert.equal(db.standaloneBusbars.filter(e => e.polarity === 'N').length, 22);
  assert.equal(db.standaloneBusbars.filter(e => e.polarity === 'PE').length, 22);
  assert.equal(db.smallBundle.busbar.article, '350571');
  assert.equal(db.smallBundle.blanks.article, '309048');
  assert.ok(db.standaloneBusbars.some(e => e.article === '277882'));
  assert.ok(db.standaloneBusbars.some(e => e.article === '277881'));
});

test('data.json: все артикулы каталога присутствуют в prices.json', () => {
  for (const art of Object.keys(db.catalog)) {
    assert.ok(prices[art], `нет цены/названия для ${art}`);
    const p = prices[art];
    assert.ok(p.name && p.name.trim(), art);
    assert.ok(Number.isFinite(Number(p.price)), art);
    assert.ok(Number.isFinite(Number(p.quantity)), art);
  }
});

test('modular_catalog.json: покрытие и примеры классификации', () => {
  assert.equal(modular.schemaVersion, 1);
  assert.equal(modular.meta.articleCount, Object.keys(modular.articles).length);
  assert.ok(modular.meta.articleCount > 5000);
  assert.ok(modular.meta.byKind.breaker > 3000);
  assert.ok(modular.meta.byKind.rcbo > 300);
  assert.ok(modular.meta.byKind.rcd > 100);
  assert.ok(modular.meta.byKind.afdd > 0);

  const breaker = modular.articles['318180'];
  assert.equal(breaker.kind, 'breaker');
  assert.equal(breaker.poles, 1);
  assert.equal(breaker.modules, 1);
  assert.equal(breaker.widthMm, 18);
  assert.equal(breaker.heightMm, 80);
  assert.equal(breaker.depthMm, 75);
  assert.equal(breaker.category, 'outgoing_1p');
  assert.equal(breaker.inputCategory, 'input_1p');

  const rcbo = modular.articles['328097'];
  assert.equal(rcbo.kind, 'rcbo');
  assert.equal(rcbo.poles, 2);
  assert.equal(rcbo.modules, 2);
  assert.equal(rcbo.category, 'rcbo_rcd_2p');
});

test('modular_catalog.json: категории ссылаются на аппараты из data.json', () => {
  const ids = new Set(db.apparatus.map(a => a.id));
  for (const [art, e] of Object.entries(modular.articles)) {
    assert.ok(e.kind, art);
    if (e.category) assert.ok(ids.has(e.category), `${art}: неизвестная категория ${e.category}`);
    if (e.inputCategory) assert.ok(ids.has(e.inputCategory), `${art}: неизвестная входящая категория ${e.inputCategory}`);
    if (e.kind === 'breaker') {
      assert.ok(Number.isInteger(e.poles) && e.poles >= 1 && e.poles <= 4, `${art}: полюса breaker`);
    }
    if (e.modules != null) assert.ok(e.modules > 0, `${art}: modules`);
    for (const key of ['widthMm', 'heightMm', 'depthMm']) {
      if (e[key] != null) assert.ok(e[key] > 0, `${art}: ${key}`);
    }
  }
});

test('golden fixture: эталонный пример согласован с data.json', () => {
  const app = Object.fromEntries(db.apparatus.map(a => [a.id, a]));
  const input = golden.input;
  let modules = 0;
  for (const [id, qty] of Object.entries(input.apparatus)) {
    assert.ok(app[id], `неизвестный аппарат ${id}`);
    modules += app[id].modules * qty;
  }
  assert.equal(modules, golden.expected.modules);
  assert.equal(Math.ceil(modules * (1 + input.reservePct / 100)), golden.expected.requiredModules);
  assert.equal(golden.expected.requiredModules * 18, golden.expected.widthMmWithReserve);
  assert.equal(golden.expected.modules * 18, golden.expected.widthMmWithoutReserve);
});


test('modular_products.json.gz + products_index.json.gz: параметры и поиск', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const products = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(here, '../web/DIN/modular_products.json.gz'))).toString('utf8'));
  const index = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(here, '../web/DIN/products_index.json.gz'))).toString('utf8'));
  assert.equal(products.meta.articleCount, Object.keys(products.articles).length);
  assert.ok(index.items.length > 30000);

  const breaker = products.articles['318180'];
  assert.equal(breaker.kind, 'breaker');
  assert.equal(breaker.nominalA, 10);
  assert.equal(breaker.characteristic, 'B');
  assert.equal(breaker.breakingCapacityKa, 4.5);
  assert.equal(breaker.category, 'outgoing_1p');

  const rcd = products.articles['221900'];
  assert.equal(rcd.kind, 'rcd');
  assert.equal(rcd.shortCircuitWithstandA, 4500);
  assert.equal(rcd.leakageMa, 10);

  const rcbo = products.articles['328097'];
  assert.equal(rcbo.kind, 'rcbo');
  assert.equal(rcbo.leakageMa, 30);
  assert.equal(rcbo.characteristic, 'C');

  const contactor = products.articles['321123'];
  assert.equal(contactor.subtype, 'Контактор модульный');
  assert.equal(contactor.contacts, '2 НО, 0 НЗ');
  assert.equal(contactor.nominalA, 20);

  const afdd = products.articles['339082'];
  assert.equal(afdd.kind, 'afdd');
  assert.equal(afdd.nominalA, 6);
  assert.equal(afdd.characteristic, 'C');
  assert.equal(afdd.category, 'afdd_2p');
});
