import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const db = require('../web/OptiBoxM/data.json');
const here = dirname(fileURLToPath(import.meta.url));
const optiboxDir = join(here, '..', 'web', 'OptiBoxM');

const FRAME_FIELDS = ['roof_base', 'posts', 'door', 'rear_panel', 'side_panels'];
const HEIGHTS = [1600, 1800, 2000, 2200];
const WIDTHS = [300, 400, 600, 800, 1000, 1200];
const DEPTHS = [400, 500, 600, 800, 1000];

function expectedFrames() {
  const result = [];
  for (const w of WIDTHS) {
    for (const h of HEIGHTS) {
      if (w === 300 && (h === 1600 || h === 2200)) continue;
      for (const d of DEPTHS) {
        result.push(`${h}x${w}x${d}`);
      }
    }
  }
  for (const h of HEIGHTS) result.push(`${h}x1000x1200`);
  return result.sort();
}

test('data.json — единственный источник данных OptiBox', () => {
  assert.equal(existsSync(join(optiboxDir, 'data.json')), true);
  assert.equal(existsSync(join(optiboxDir, 'data.js')), false, 'data.js должен быть удалён, чтобы не было двух источников');
});

test('все поддерживаемые типоразмеры присутствуют', () => {
  assert.deepEqual(Object.keys(db.frames).sort(), expectedFrames());
});

test('у каждого каркаса заполнены обязательные артикулы', () => {
  for (const [key, frame] of Object.entries(db.frames)) {
    for (const field of FRAME_FIELDS) {
      assert.ok(frame[field], `${key}: нет ${field}`);
      assert.ok(db.catalog[frame[field]], `${key}: ${field} ${frame[field]} отсутствует в каталоге`);
    }
  }
});

test('в названиях нет BOM и управляющих символов', () => {
  for (const [art, name] of Object.entries(db.catalog)) {
    assert.ok(name && name.trim(), `${art}: пустое название`);
    assert.ok(!/[\uFEFF\u200B-\u200D\u0000-\u001F]/.test(name), `${art}: недопустимый символ`);
  }
});

test('нет дублей названий', () => {
  const seen = new Map();
  for (const [art, name] of Object.entries(db.catalog)) {
    if (seen.has(name)) assert.fail(`${art} и ${seen.get(name)}: одинаковое название ${name}`);
    seen.set(name, art);
  }
});

test('prices.json заполнен для всех артикулов и является числами', () => {
  const prices = require('../web/OptiBoxM/prices.json');
  assert.equal(Object.keys(prices).length, Object.keys(db.catalog).length);
  for (const [art, price] of Object.entries(prices)) {
    assert.ok(Number.isFinite(Number(price)), art + ': цена не число');
  }
});

test('перфорированные лицевые панели заполнены для всех ширин и высот', () => {
  assert.deepEqual(Object.keys(db.external_front_panels_perf).sort(), ['1000', '1200', '400', '600', '800']);
  for (const [w, heights] of Object.entries(db.external_front_panels_perf)) {
    assert.deepEqual(Object.keys(heights).sort((a, b) => a - b), ['150', '200', '250', '300', '350', '400', '450', '500', '550', '600']);
    for (const [h, art] of Object.entries(heights)) {
      assert.ok(db.catalog[art], `${w}x${h}: артикул ${art} отсутствует в каталоге`);
    }
  }
});

test('комплекты ограждения ACB заполнены и есть в каталоге', () => {
  const guards = db.internal_mounting.acb;
  for (const key of ['guards_one', 'guards_two']) {
    assert.ok(guards[key] && Object.keys(guards[key]).length > 0, key);
    for (const [combo, art] of Object.entries(guards[key])) {
      assert.ok(combo.split('|').length === 4, key + ': ' + combo);
      assert.ok(db.catalog[art], key + ': ' + art);
    }
  }
});

test('секционные карты заполнены и ссылаются на каталог', () => {
  const sec = db.sectioning;
  assert.deepEqual(sec.highDegrees, ['3b', '4a', '4b']);
  for (const [name, map] of Object.entries({
    busbarGuards: sec.busbarGuards,
    mountingGuards: sec.mountingGuards,
    acbGuards: sec.acbGuards
  })) {
    assert.ok(map && Object.keys(map).length > 0, name);
    for (const [combo, values] of Object.entries(map)) {
      assert.ok(combo.includes('|'), name + ': ' + combo);
      for (const [field, art] of Object.entries(values)) {
        if (art) assert.ok(db.catalog[art], name + ' ' + field + ': ' + art);
      }
    }
  }
  for (const kind of ['side', 'rear']) {
    assert.ok(sec.terminalBoxes[kind] && Object.keys(sec.terminalBoxes[kind]).length > 0, kind);
    for (const art of Object.values(sec.terminalBoxes[kind])) {
      assert.ok(db.catalog[art], kind + ': ' + art);
    }
  }
});

test('кабельный отсек 600 добавлен для всех высот', () => {
  for (const h of ['1800', '2000', '2200']) {
    assert.ok(db.cable_compartment.doors[h]['600'], `нет двери 600 для ${h}`);
  }
});

test('ключевые названия приведены к каталогу', () => {
  assert.equal(db.catalog['419875'], 'Держатель медной шины OptiBox M (2 шт)');
  assert.equal(db.catalog['419726'], 'Рым-болт М12 OptiBox M (4 шт)');
  assert.equal(db.catalog['419752'], 'Кронштейны крепления монтажной панели OptiBox M (6 шт)');
  assert.equal(db.catalog['419764'], 'Ввод кабельный 1 сальник (25 шт)');
  assert.equal(db.catalog['419765'], 'Ввод кабельный 3 сальника (25 шт)');
  assert.equal(db.catalog['419766'], 'Ввод кабельный 8 сальников (25 шт)');
  assert.equal(db.catalog['421761'], 'Дверь одностворчатая глухая 1600х800 мм IP55 OptiBox M');
});
