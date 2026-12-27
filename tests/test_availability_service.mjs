import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePeriod,
  getTermLines,
  getTermTooltip,
} from '../web/src/addons/AvailabilityService.js';

test('несколько сегментов срока показываются отдельными строками', () => {
  const result = normalizePeriod([
    { quantity: 3, days: 1 },
    { quantity: 22, days: 31 },
  ]);

  assert.equal(result.state, 'ok');
  assert.equal(result.days, 31);
  assert.deepEqual(getTermLines(result), [
    '3 шт — 1 раб. день',
    '22 шт — 31 раб. день',
  ]);
  assert.equal(
    getTermTooltip(result),
    '3 шт — 1 раб. день\n22 шт — 31 раб. день'
  );
});

test('один сегмент показывает только срок', () => {
  const result = normalizePeriod([{ quantity: 1, days: 1 }]);
  assert.deepEqual(getTermLines(result), ['1 раб. день']);
});

test('текстовые и пустые ответы не ломают формат строк', () => {
  assert.deepEqual(getTermLines(normalizePeriod([])), ['Нет срока']);
  assert.deepEqual(
    getTermLines(normalizePeriod([{ quantity: 1, days: null, message: 'Под заказ' }])),
    ['Уточняйте']
  );
});
