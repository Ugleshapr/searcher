import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { formatItems, splitForCopy } = require('../web/DIN/format.js');

const ITEMS = [
  { sku: 'A1', name: 'Автомат 1', qty: 1, comment: 'коммент', source: 'manual', status: 'in' },
  { sku: 'A2', name: 'Автомат 2', qty: 5, source: 'manual', status: 'in' },
  { sku: 'B1', name: 'Шина', qty: 1, source: 'shield', status: 'generated' },
  { sku: 'C1', name: 'Кабель', qty: 2, source: 'manual', status: 'separate' },
];

test('обычный COPY: qty=1 без третьей колонки, qty>1 — отдельная колонка', () => {
  assert.equal(
    formatItems(ITEMS),
    [
      'Автомат 1\tA1',
      'Автомат 2\tA2\t5',
      'Шина\tB1',
      '',
      'Кабель\tC1\t2',
    ].join('\n')
  );
});

test('ОПРЕШ: 4 колонки, бренд КЭАЗ, количество всегда', () => {
  assert.equal(
    formatItems(ITEMS, { opresh: true }),
    [
      'Автомат 1\t1\tКЭАЗ\tA1',
      'Автомат 2\t5\tКЭАЗ\tA2',
      'Шина\t1\tКЭАЗ\tB1',
      '',
      'Кабель\t2\tКЭАЗ\tC1',
    ].join('\n')
  );
});

test('комментарии не попадают в вывод', () => {
  const text = formatItems(ITEMS, { opresh: true });
  assert.ok(!text.includes('коммент'));
});

test('без separate нет пустой строки; сгенерированные после выбранных', () => {
  const items = ITEMS.filter(i => i.status !== 'separate');
  assert.equal(
    formatItems(items),
    ['Автомат 1\tA1', 'Автомат 2\tA2\t5', 'Шина\tB1'].join('\n')
  );
  const split = splitForCopy(items);
  assert.deepEqual(split.separate, []);
  assert.equal(split.main[0].sku, 'A1');
  assert.equal(split.main.at(-1).sku, 'B1');
});

test('без классификации все ручные позиции идут в main', () => {
  const items = [
    { sku: 'X', name: 'Икс', qty: 1, source: 'manual' },
    { sku: 'Y', name: 'Игрек', qty: 1, source: 'manual' },
  ];
  assert.equal(formatItems(items), 'Икс\tX\nИгрек\tY');
});
