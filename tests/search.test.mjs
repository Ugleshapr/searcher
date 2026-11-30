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
