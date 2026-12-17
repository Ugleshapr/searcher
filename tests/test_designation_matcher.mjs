import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { matchRows } = require('../web/src/addons/designation-matcher.js');

function loadGzipJson(path) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(path)).toString('utf8'));
}

test('static metadata contains TN VED and designation for 345046', () => {
  const meta = loadGzipJson('web/src/addons/product_meta.json.gz');
  const designations = loadGzipJson('web/src/addons/category_designations.json.gz');

  const info = meta.items['345046'];
  assert.deepEqual(info, ['8535210000', 346060]);

  const category = designations.items['346060'];
  assert.ok(category);
  assert.ok(Array.isArray(category.rows));
  assert.ok(category.rows.length > 15);
  assert.equal(category.rows[0].label, 'Торговое наименование');
});

test('designation matcher highlights concrete values for 345046', () => {
  const designations = loadGzipJson('web/src/addons/category_designations.json.gz');
  const rows = designations.items['346060'].rows;

  const productName =
    'Выключатель вакуумный OptiMat BB-MD-10-20/630-2-FX-20-1101000-3-0-TM0S-S-0 У3';
  const specs = [
    { title: 'Предельная коммутационная способность переменного тока Icu (кА)', value: '20' },
    { title: 'Номинальный ток In (А)', value: '630' },
    { title: 'Вид привода', value: 'Пружинно-моторный' },
    { title: 'Способ установки', value: 'стационарный' },
    { title: 'Климатическое исполнение и категория размещения', value: 'У3' },
    { title: 'Блокирующий электромагнит перемещения выкатного элемента', value: '0' },
    { title: 'Реле защиты от повторного включения', value: '1' },
    { title: 'Расцепитель минимального напряжения (В)', value: 'Нет' },
    { title: 'Шунтовая катушка отключения', value: 'Нет' },
    { title: 'Способ заземления', value: 'Болт заземления' },
    { title: 'Способ соединения вторичных цепей', value: 'Клеммник' },
    { title: 'Обрамление', value: '0' },
    { title: 'Номинальное напряжение питания цепи управления Us (В)', value: 'AC230/DC220' },
    { title: 'Номинальное рабочее напряжение переменного тока Ue (В)', value: '10000' },
  ];

  const selected = matchRows(rows, { productName, specs });
  const chosenByLabel = new Map();
  rows.forEach((row, i) => {
    const idx = selected[i];
    chosenByLabel.set(row.label, idx >= 0 ? row.lines[idx].t : '');
  });

  assert.equal(chosenByLabel.get('Вид привода'), 'МD - мотор-привод (motor-drive)');
  assert.equal(chosenByLabel.get('Номинальное напряжение, кВ'), '- 10');
  assert.equal(chosenByLabel.get('Номинальный ток отключения, кА'), '- 20');
  assert.equal(chosenByLabel.get('Номинальный ток, А'), '- 630');
  assert.equal(chosenByLabel.get('Исполнение'), 'FX - стационарный (fixed)');
  assert.equal(chosenByLabel.get('Напряжение цепей управления, В'), '1 - AC230/DС220');
  assert.equal(chosenByLabel.get('Реле защиты от повторного включения'), '1 - есть');
  assert.equal(chosenByLabel.get('Расцепитель минимального напряжения'), '0 - нет');
  assert.equal(chosenByLabel.get('Способ заземления'), '3 - болт заземления (для стационарного типа)');
  assert.equal(chosenByLabel.get('Способ соединения вторичных цепей'), 'TM - клеммник (terminal)');
  assert.equal(chosenByLabel.get('Климатическое исполнение и категория размещения по ГОСТ 15150'), '- У3');
  assert.equal(chosenByLabel.get('Конструктивное исполнение'), '- 2 (ЧК)');
  assert.equal(chosenByLabel.get('Напряжение моторного привода, В'), '1 - AC230');
  assert.equal(chosenByLabel.get('Длина жгута, м.'), '0 - нет (для исполнения с клеммником)');
  assert.equal(selected.filter(i => i >= 0).length, rows.length);
});

test('designation matcher exposes token ranges for hover mapping', () => {
  const designations = loadGzipJson('web/src/addons/category_designations.json.gz');
  const rows = designations.items['346060'].rows;
  const productName =
    'Выключатель вакууный OptiMat BB-MD-10-20/630-2-MB-11-2101000-1-1-CN0,5S-S-0 У3';
  const { matchRowsDetailed } = require('../web/src/addons/designation-matcher.js');
  const { selections, tokens } = matchRowsDetailed(rows, { productName, specs: [] });
  assert.equal(selections.length, rows.length);
  assert.ok(tokens.length >= 20);
  const tokenTexts = tokens.map(t => productName.slice(t.start, t.end));
  for (const expected of ['MD', '10', '20', '630', 'MB', '1', 'CN', '0,5', 'S', 'У3']) {
    assert.ok(tokenTexts.includes(expected), `missing token ${expected}`);
  }
  for (const t of tokens) {
    assert.ok(t.start >= 0 && t.end <= productName.length && t.start < t.end);
    assert.ok(t.line < rows[t.row].lines.length);
  }
});

test('designation matcher highlights all rows for 346789', () => {
  const designations = loadGzipJson('web/src/addons/category_designations.json.gz');
  const rows = designations.items['346060'].rows;
  const productName =
    'Выключатель вакууный OptiMat BB-MD-10-20/630-2-MB-11-2101000-1-1-CN0,5S-S-0 У3';
  const specs = [
    { title: 'Предельная коммутационная способность переменного тока Icu (кА)', value: '20' },
    { title: 'Номинальный ток In (А)', value: '630' },
    { title: 'Вид привода', value: 'Пружинно-моторный' },
    { title: 'Способ установки', value: 'выкатной' },
    { title: 'Климатическое исполнение и категория размещения', value: 'У3' },
  ];
  const selected = matchRows(rows, { productName, specs });
  const chosenByLabel = new Map();
  rows.forEach((row, i) => {
    const idx = selected[i];
    chosenByLabel.set(row.label, idx >= 0 ? row.lines[idx].t : '');
  });
  assert.equal(chosenByLabel.get('Исполнение'), 'MB - выкатной (mobile)');
  assert.equal(chosenByLabel.get('Межфазное расстояние, мм.'), '1 - 150/275 (10/35 кВ)');
  assert.equal(chosenByLabel.get('Межфазные перегородки (для межфазного расстояния 150 мм.)'), '1 - есть');
  assert.equal(chosenByLabel.get('Способ соединения вторичных цепей'), 'СN - соединитель на 58 контактов (connector)');
  assert.equal(chosenByLabel.get('Длина жгута, м.'), '0,5 - 0,5 (стандартная для 10 кВ)');
  assert.equal(selected.filter(i => i >= 0).length, rows.length);
});
