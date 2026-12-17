import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { calculate } = require('../web/DIN/calc.js');
const db = require('../web/DIN/data.json');
const golden = require('./fixtures/din_golden.json');

function itemByRole(result, role) {
  return result.items.find(i => i.role === role);
}

function items(result) {
  return result.items.map(i => ({ role: i.role, article: i.article, qty: i.qty }));
}

test('golden: эталонный пример из книги', () => {
  const result = calculate(golden.input, db);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.totals.modules, golden.expected.modules);
  assert.equal(result.totals.requiredModules, golden.expected.requiredModules);
  assert.equal(result.totals.widthMm, golden.expected.widthMmWithReserve);
  assert.equal(result.totals.widthMmWithoutReserve, golden.expected.widthMmWithoutReserve);
  assert.equal(result.enclosure.article, golden.expected.enclosure.article);
  assert.equal(result.enclosure.name, golden.expected.enclosure.name);
  assert.equal(result.enclosure.capacity, golden.expected.enclosure.capacity);
  assert.equal(result.enclosure.freeModules, golden.expected.enclosure.freeModules);
  assert.deepEqual(result.indicators, golden.expected.indicators);
  assert.deepEqual(items(result), [
    { role: 'enclosure', article: '367453', qty: 1 },
    ...golden.expected.items,
  ]);
});

test('ветка по умолчанию выбирает тот же минимальный корпус, что и явная ветка', () => {
  const auto = calculate(golden.input, db);
  const explicit = calculate({ ...golden.input, enclosureBranch: 'shrn_ip41' }, db);
  assert.equal(auto.enclosure.article, golden.expected.enclosure.article);
  assert.equal(explicit.enclosure.article, golden.expected.enclosure.article);
});

test('ЩМП: выбирается ЩМП и добавляется DIN-рейка', () => {
  const result = calculate({ ...golden.input, enclosureBranch: 'shmp_ip41' }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.enclosure.article, '367434');
  const rail = itemByRole(result, 'din_rail');
  assert.ok(rail, 'нет DIN-рейки для ЩМП');
  assert.equal(rail.article, '234389');
  assert.equal(rail.qty, 1);
  assert.equal(result.enclosure.freeModules, 4);
});

test('малый комплект шина+заглушки при H30 < 13', () => {
  const result = calculate({
    apparatus: { outgoing_3p: 1 },
    enclosureBranch: 'shrn_ip41',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.totals.modules, 3);
  assert.equal(result.totals.requiredModules, 4);
  assert.equal(result.enclosure.article, '367452');
  assert.equal(itemByRole(result, 'busbar').article, '350571');
  assert.equal(itemByRole(result, 'blanks').article, '309048');
  assert.equal(itemByRole(result, 'blanks').qty, 2);
});

test('кросс-модуль в металлическом корпусе добавляет модули и позицию', () => {
  const result = calculate({
    apparatus: { input_3p: 1, outgoing_3p: 5, outgoing_1p: 3 },
    npMode: 'cross_module',
    enclosureBranch: 'shrn_ip41',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.totals.requiredModules, 35); // ceil((21+8)*1.2)
  assert.equal(result.enclosure.article, '367454'); // 45 модулей
  const cross = itemByRole(result, 'cross_module');
  assert.ok(cross);
  assert.equal(cross.article, '143231');
  assert.equal(cross.qty, 1);
  assert.equal(itemByRole(result, 'n_busbar'), undefined);
  assert.equal(itemByRole(result, 'pe_busbar'), undefined);
  assert.equal(result.indicators.crossModule, true);
});

test('OptiBox PRO: один корпус, без N/PE-шин и без намёков на multi', () => {
  const result = calculate({
    apparatus: { outgoing_1p: 20 },
    enclosureBranch: 'optibox_pro_wall_transparent',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.enclosure.article, '379798'); // 24-NKR
  assert.equal(result.enclosure.line, 'optibox_pro');
  assert.equal(result.multiBox, null);
  assert.equal(itemByRole(result, 'n_busbar'), undefined);
  assert.equal(itemByRole(result, 'pe_busbar'), undefined);
  assert.equal(result.indicators.crossModule, false);
  assert.equal(result.indicators.insulatedBusbar, false);
  assert.equal(result.indicators.standaloneBusbar, false);
  assert.equal(itemByRole(result, 'busbar').article, '350571');
});

test('multi-PRO: 2 корпуса по 60, коннектор опционален и не в items', () => {
  const result = calculate({
    apparatus: { outgoing_1p: 70 },
    enclosureBranch: 'optibox_pro_wall_transparent',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.enclosure, null);
  assert.ok(result.multiBox);
  assert.equal(result.multiBox.count, 2);
  assert.equal(result.multiBox.capacityPerBox, 60);
  assert.equal(result.multiBox.article, '379813');
  assert.equal(result.multiBox.connector.article, '379844');
  assert.equal(result.multiBox.connector.optional, true);
  assert.equal(result.multiBox.connector.suggestedQty, 1);
  assert.equal(result.multiBox.connector.minQty, 1);
  assert.equal(result.multiBox.connector.maxQty, 3);
  assert.equal(itemByRole(result, 'enclosure').qty, 2);
  assert.equal(itemByRole(result, 'busbar').qty, 10);
  assert.equal(itemByRole(result, 'blanks').qty, 20);
  assert.ok(!result.items.some(i => i.article === '379844'));
});

test('multi-PRO: до 4 корпусов, при 5 — оболочка не предлагается', () => {
  const four = calculate({
    apparatus: { outgoing_1p: 190 }, // 190 * 1.2 = 228 -> 4 корпуса
    enclosureBranch: 'optibox_pro_wall_transparent',
  }, db);
  assert.deepEqual(four.errors, []);
  assert.equal(four.enclosure, null);
  assert.equal(four.multiBox.count, 4);
  assert.equal(four.multiBox.connector.suggestedQty, 3);

  const five = calculate({
    apparatus: { outgoing_1p: 250 }, // 300 -> 5 корпусов > 4
    enclosureBranch: 'optibox_pro_wall_transparent',
  }, db);
  assert.deepEqual(five.errors, []);
  assert.equal(five.enclosure, null);
  assert.equal(five.multiBox, null);
  assert.ok(five.warnings.some(w => w.code === 'no_enclosure'));
});

test('multi-PRO не предлагается, если одиночный корпус подходит', () => {
  const result = calculate({
    apparatus: { outgoing_1p: 70 },
  }, db);
  assert.equal(result.multiBox, null);
  assert.ok(result.enclosure);
  assert.equal(result.enclosure.capacity >= result.totals.requiredModules, true);
});

test('выбранная металлическая ветка не предлагает multi-PRO при переполнении', () => {
  const result = calculate({
    apparatus: { outgoing_1p: 100 },
    enclosureBranch: 'shrn_ip41',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.enclosure, null);
  assert.equal(result.multiBox, null);
  assert.ok(result.warnings.some(w => w.code === 'no_enclosure'));
});

test('ошибки входных данных', () => {
  const noApparatus = calculate({ apparatus: {} }, db);
  assert.ok(noApparatus.errors.some(e => e.code === 'no_apparatus'));
  assert.equal(noApparatus.enclosure, null);

  const badCurrent = calculate({ apparatus: { outgoing_1p: 1 }, inputCurrent: 80 }, db);
  assert.ok(badCurrent.errors.some(e => e.code === 'bad_input_current'));

  const badBranch = calculate({ apparatus: { outgoing_1p: 1 }, enclosureBranch: 'nope' }, db);
  assert.ok(badBranch.errors.some(e => e.code === 'bad_branch'));
});


test('moduleOverrides: фактические модули конкретных артикулов', () => {
  const result = calculate({
    apparatus: { outgoing_2p: 2 },
    moduleOverrides: { outgoing_2p: 6 }, // 2 × 3-модульных автомата
    enclosureBranch: 'shrn_ip41',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.totals.modules, 6);
  assert.equal(result.totals.requiredModules, 8);
});


test('короткая шина 0,22 м: количество по 12 полюсов, а не по 55', () => {
  const result = calculate({
    apparatus: { outgoing_1p: 40 },
    enclosureBranch: 'optibox_pro_wall_transparent',
  }, db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.enclosure.article, '379808'); // OptiBox PRO 48
  const busbar = itemByRole(result, 'busbar');
  assert.equal(busbar.article, '350571');
  assert.equal(busbar.qty, 4); // ceil(40 / 12)
  assert.equal(itemByRole(result, 'blanks').qty, 8);
});
