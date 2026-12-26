import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const rulesDoc = JSON.parse(fs.readFileSync('automation/mpt_registry.json', 'utf8'));
const registryDoc = JSON.parse(
  zlib.gunzipSync(fs.readFileSync('web/src/addons/mpt_registry.json.gz')).toString('utf8')
);
const items = registryDoc.items || {};

test('mpt registry: source rules cover 19 unique numbers', () => {
  const numbers = new Set(rulesDoc.series.map(rule => rule.number));
  assert.equal(rulesDoc.series.length, 19);
  assert.equal(numbers.size, 19);
  assert.ok(rulesDoc.series.some(rule => rule.number === '10385135'));
});

test('mpt registry: every emitted number is present in source rules', () => {
  const allowed = new Set(rulesDoc.series.map(rule => String(rule.number)));
  const unknown = Object.entries(items).filter(([, number]) => !allowed.has(String(number)));
  assert.deepEqual(unknown.slice(0, 10), []);
});

test('mpt registry: series mapping and variants', () => {
  assert.equal(items['104129'], '10385143'); // АЕ20
  assert.equal(items['104563'], '10385142'); // АЕ20М
  assert.equal(items['146865'], '10385141'); // ВА04-36
  assert.equal(items['276510'], '10385141'); // ВА04-36 без product_meta в базе
  assert.equal(items['106400'], '10385136'); // АП50Б
  assert.equal(items['140574'], '10385135'); // ВА51-35
  assert.equal(items['110804'], '10385129'); // ПНБ5
  assert.equal(items['110918'], '10385128'); // ПНБ7
  assert.equal(items['111242'], '10385126'); // ПП60С
  assert.equal(items['321648'], '10385157'); // OptiMat D
  assert.equal(items['418993'], '10385157'); // OptiMat D АЭС
  assert.equal(items['381623'], '10385157'); // OptiMat D РЕГ
  assert.equal(items['261844'], '10385155'); // ВА51-39
  assert.equal(items['108402'], '10385150'); // ВА57-31
  assert.equal(items['108530'], '10385149'); // ВА57-35
  assert.equal(items['413365'], '10385148'); // ВА57-39
  assert.equal(items['109286'], '10385147'); // ВА57Ф35
});

test('mpt registry: mixed categories split by series', () => {
  assert.equal(items['279413'], '10385154'); // ВА53-41
  assert.equal(items['108302'], '10385152'); // ВА53-43
  assert.equal(items['285155'], '10385153'); // ВА55-41
  assert.equal(items['108078'], '10385151'); // ВА55-43
  assert.equal(items['293352'], undefined); // ВА52-41 не в реестре
  assert.equal(items['293736'], undefined); // ВА56-43 не в реестре
});

test('mpt registry: OptiDin BM63 variants and exclusions', () => {
  assert.equal(items['262515'], '10385134'); // BM63 10кА
  assert.equal(items['341860'], '10385134'); // BM63 15кА/32А
  assert.equal(items['280617'], '10385134'); // BM63 DC РЕГ
  assert.equal(items['114331'], '10385134'); // BM63 АЭС
  assert.equal(items['329500'], undefined); // BM63 4,5кА — исключено
  assert.equal(items['332973'], undefined); // BM63P
  assert.equal(items['328160'], undefined); // BM63PL
  assert.equal(items['219949'], undefined); // BM63-OT
  assert.equal(items['249189'], undefined); // аксессуар BM63
});
