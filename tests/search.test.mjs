import test from 'node:test';
import assert from 'node:assert/strict';

// constants.js reads data-app-version from documentElement.
globalThis.document = {
  documentElement: { getAttribute: () => '1.0' },
};

const { Normalizer } = await import('../web/src/modules/core/Normalizer.js');
const { SearchEngine } = await import('../web/src/modules/core/SearchEngine.js');
const { RANK_RULES } = await import('../web/src/modules/utils/constants.js');

const norm = new Normalizer();

function makeItem(name, article) {
  return {
    'Наименование': name,
    'Артикул': article,
    'Цена': '1',
    'Документы': 'doc.pdf',
    'Характеристики': '',
    'Количество': 10,
    __name: norm.normalizeForFuzzySearch(name),
    __article: norm.normalizeForFuzzySearch(article),
    __name_delim: norm.canonKeepDelims(name),
    __article_delim: norm.canonKeepDelims(article),
    __docs: [{ title: 'doc', url: 'https://example.com' }],
    __price: '1',
    __featHtml: '',
    __qty: 10,
    __qtyHint: null,
  };
}

test('Latin R is not a P homoglyph in model codes', () => {
  assert.equal(norm.normalizeForFuzzySearch('MR2'), 'mr2');
  assert.equal(norm.normalizeForFuzzySearch('MP2'), 'mp2');
  assert.equal(norm.normalizeForFuzzySearch('МР2'), 'mp2');
});

test('base model outranks single-letter motor variant', () => {
  const engine = new SearchEngine(norm, RANK_RULES);
  const items = [
    makeItem('Выключатель автоматический OptiMat D1250H-D-MR2-У3', '321644'),
    makeItem('Выключатель автоматический OptiMat D1250H-MR2-У3', '307839'),
  ];

  const res = engine.search(items, 'OptiMat D MR2  1250', { relaxed: false });
  assert.ok(res.length >= 2);
  assert.equal(res[0]['Артикул'], '307839');
});

test('door query prefers single-leaf blind door', () => {
  const engine = new SearchEngine(norm, RANK_RULES);
  const items = [
    makeItem('Дверь секционная 150х400 мм OptiBox M', '400001'),
    makeItem('Дверь обзорная со стеклом 1600х400 мм OptiBox M', '400002'),
    makeItem('Дверь двустворчатая глухая 1800х600 мм IP55 OptiBox M', '400003'),
    makeItem('Дверь одностворчатая глухая 1600х1000 мм IP55 OptiBox M', '400004'),
  ];

  const res = engine.search(items, 'дверь', { relaxed: false });
  assert.equal(res.length, 4);
  assert.equal(res[0]['Артикул'], '400004');

  const glass = engine.search(items, 'дверь обзорная', { relaxed: false });
  assert.equal(glass.length, 1);
  assert.equal(glass[0]['Артикул'], '400002');
});

test('plata alias maps to panel', () => {
  const engine = new SearchEngine(norm, RANK_RULES);
  const items = [
    makeItem('Панель монтажная В1800хШ400 мм OptiBox M', '500001'),
    makeItem('Плата монтажная OptiBox Pro для корпуса 8 модулей', '500002'),
  ];

  const res = engine.search(items, 'плата', { relaxed: false });
  assert.equal(res.length, 1);
  assert.equal(res[0]['Артикул'], '500001');
});
