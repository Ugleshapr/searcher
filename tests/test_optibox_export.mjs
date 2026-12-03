import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createXlsx } = require('../web/OptiBoxM/export.js');

test('XLSX writer creates a ZIP with two sheets', () => {
  const bytes = createXlsx([
    { name: 'Сводная', rows: [['Шкаф', 'Артикул', 'Кол-во'], ['Шкаф 1', '419607', 1]] },
    { name: 'Шкаф 1', rows: [['Наименование', 'Артикул'], ['Стойки', '419607']] }
  ]);
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('xl/worksheets/sheet2.xml'));
  assert.ok(text.includes('Сводная'));
  assert.ok(text.includes('Стойки'));
});
