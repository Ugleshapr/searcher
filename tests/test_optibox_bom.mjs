import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildBom, validateConfig, getTierCapacity, mergeBomItems } = require('../web/OptiBoxM/bom.js');
const db = require('../web/OptiBoxM/data.json');

const BASE = {
  mode: 'basic',
  h: 2000,
  w: 600,
  d: 600,
  plinth: '100',
  hasSides: true,
  basicMounting: 'mp',
  basicSideRailsQty: 4,
  basicCrossRailsQty: 2,
  fbDepth: 400,
  cableWidth: 0,
  tiers: []
};

function cfg(overrides = {}) {
  return { ...BASE, ...overrides };
}

function arts(result, section) {
  return result.sections[section].map(item => item.art);
}

function qty(result, art) {
  return result.sections.mounting
    .filter(item => item.art === art)
    .reduce((sum, item) => sum + item.qty, 0);
}

function qtyIn(result, section, art) {
  return (result.sections[section] || [])
    .filter(item => item.art === art)
    .reduce((sum, item) => sum + item.qty, 0);
}

const SECTION_BASE = {
  mode: 'pro',
  h: 2000,
  w: 600,
  d: 600,
  plinth: '100',
  fbDepth: 400,
  mountingType: 'modular',
  doorType: 'solid',
  sectioningForm: '3a',
  sectioningService: 'front',
  tiers: [
    { type: 'blind', height: 200 },
    { type: 'blind', height: 200 },
    { type: 'blind', height: 200 },
    { type: 'blind', height: 200 },
    { type: 'blind', height: 300 },
    { type: 'blind', height: 300 }
  ]
};

test('basic MP: базовый набор', () => {
  const result = buildBom(cfg(), db);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(arts(result, 'base'), ['419607', '419598', '419634', '419681']);
  assert.ok(arts(result, 'mounting').includes('419716'));
  assert.ok(arts(result, 'mounting').includes('419866'));
  assert.ok(arts(result, 'mounting').includes('419752'));
});

test('basic: не крайний шкаф — без боковин и без связки', () => {
  const result = buildBom(cfg({ hasSides: false }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419658'), 0);
  assert.equal(qty(result, '419725'), 0);
});

test('basic rails: ширина 300 получает поперечные рейки', () => {
  const result = buildBom(cfg({
    h: 1800,
    w: 300,
    d: 400,
    basicMounting: 'rails',
    basicSideRailsQty: 4,
    basicCrossRailsQty: 2
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419728'), 4);
  assert.equal(qty(result, '419750'), 2);
});

test('internal modular: MP и боковины есть у каждого яруса', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'solid',
    fbDepth: 400,
    tiers: [
      { type: 'blind', height: 300 },
      { type: 'blind', height: 600 },
      { type: 'din200', height: 200 }
    ]
  }), db);
  assert.deepEqual(result.errors, []);
  const mounting = arts(result, 'mounting');
  assert.ok(mounting.includes('419401'), 'пластрон 300');
  assert.ok(mounting.includes('419425'), 'пластрон 600');
  assert.ok(mounting.includes('419109'), 'монтажная панель 300');
  assert.ok(mounting.includes('419139'), 'монтажная панель 600');
  assert.ok(mounting.includes('419069'), 'боковина ФБ 300x400');
  assert.ok(mounting.includes('419083'), 'боковина релейного отсека 600x400');
  assert.ok(mounting.includes('419393'), 'пластрон шинной сборки 200x600 (глухой)');
  assert.ok(!mounting.includes('419433'), 'не перфорированный пластрон шинной сборки');
  assert.ok(mounting.includes('419183'), 'верхнее ограждение 600x400');
  assert.equal(qtyIn(result, 'sectioning', '419208'), 6, 'до 4 блоков — по два нижних ограждения на блок');
  assert.ok(!mounting.includes('419070'), 'не должно быть боковины 300x600');
  assert.ok(!mounting.includes('419184'), 'не должно быть ограждения 600x600');
});

test('external modular: нет внутренних пластронов, есть двери/MP/боковины', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'sectional',
    fbDepth: 400,
    tiers: [{ type: 'sectional_door', height: 300 }]
  }), db);
  assert.deepEqual(result.errors, []);
  const mounting = arts(result, 'mounting');
  assert.ok(mounting.includes('419232'), 'стойка ФБ 300');
  assert.ok(mounting.includes('419361'), 'секционная дверь 300x600');
  assert.ok(mounting.includes('419109'), 'монтажная панель за дверью');
  assert.ok(mounting.includes('419069'), 'боковина ФБ');
  assert.equal(qty(result, '419345'), 2, 'перемычка: двери + 1');
  assert.equal(qtyIn(result, 'sectioning', '419208'), 2, 'нижнее ограждение: два на блок');
  assert.ok(!mounting.includes('419245'), 'нет стойки пластронной системы');
  assert.ok(!mounting.includes('419564'), 'нет компенсационного пластрона');
  assert.ok(!mounting.includes('419569'), 'нет доборов');
  assert.ok(!mounting.includes('419433'), 'нет пластрона шинной сборки');
});

test('external front panels: лицевые панели уровней и MP', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'front_panels',
    fbDepth: 400,
    tiers: [{ type: 'blind', height: 300 }]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.ok(arts(result, 'base').includes('419554'), 'компенсационная панель');
  assert.ok(arts(result, 'base').includes('419513'), 'панель шинной сборки');
  assert.ok(arts(result, 'mounting').includes('419481'), 'лицевая панель 300x600');
  assert.ok(arts(result, 'mounting').includes('419109'), 'MP 300x600');
  assert.ok(arts(result, 'mounting').includes('419069'), 'боковина 300x400');
  assert.ok(!arts(result, 'mounting').includes('419245'), 'нет стоек пластронов');
});

test('ACB + modular: стойка ФБ не дублируется', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'solid',
    w: 800,
    d: 600,
    fbDepth: 400,
    acb: true,
    acbHeight: 600,
    tiers: [{ type: 'acb', height: 600 }]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419231'), 1);
  assert.equal(qty(result, '419233'), 0);
  assert.ok(arts(result, 'mounting').includes('419091'), 'боковина ACB 600x400 по глубине ФБ');
});

test('кабельный отсек уменьшает ширину функционального блока', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'solid',
    w: 600,
    d: 600,
    fbDepth: 400,
    cableWidth: 200,
    tiers: [{ type: 'blind', height: 300 }]
  }), db);
  assert.deepEqual(result.errors, []);
  const mounting = arts(result, 'mounting');
  assert.ok(mounting.includes('419400'), 'пластрон 300x400');
  assert.ok(mounting.includes('419108'), 'монтажная панель 300x400');
  assert.ok(mounting.includes('419069'), 'боковина 300x400');
  assert.ok(mounting.includes('419179'), 'верхнее ограждение 400x400');
  assert.equal(qtyIn(result, 'sectioning', '419204'), 2, 'нижнее ограждение 400x400: два на блок');
  assert.ok(mounting.includes('420046'), 'стойка кабельного отсека');
  assert.ok(mounting.includes('420056'), 'дверь кабельного отсека 200');
  assert.ok(!mounting.includes('419401'), 'не должно быть пластрона 300x600');
});

test('кабельный отсек 400 при ширине 600 недопустим', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    w: 600,
    cableWidth: 400
  }), db);
  assert.ok(result.errors.some(text => text.includes('не оставляет места')));
});

test('линейка: левый даёт связку, правый — нет', () => {
  const left = buildBom(cfg({
    mode: 'pro', mountingType: 'modular', w: 800, d: 600, fbDepth: 400, lineup: 'left', tiers: []
  }), db);
  assert.deepEqual(left.errors, []);
  assert.equal(qty(left, '419658'), 1, 'левая боковина');
  assert.equal(qty(left, '419725'), 1, 'связка слева');

  const right = buildBom(cfg({
    mode: 'pro', mountingType: 'modular', w: 800, d: 600, fbDepth: 400, lineup: 'right', tiers: []
  }), db);
  assert.deepEqual(right.errors, []);
  assert.equal(qty(right, '419658'), 0, 'боковины уже в первом шкафу сборки');
  assert.equal(qtyIn(right, 'plinth', '419692'), 0, 'комплект цоколя уже в первом шкафу сборки');
  assert.equal(qty(right, '419725'), 0, 'справа связки нет');
});

test('линейка: средний — без боковин, одна связка', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    w: 800,
    d: 600,
    fbDepth: 400,
    lineup: 'middle',
    interMp: true,
    interTransport: true,
    tiers: []
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419658'), 0, 'нет боковины');
  assert.equal(qty(result, '419725'), 1, 'одна связка');
  assert.equal(qty(result, '419840'), 1, 'одна промежуточная MP');
  assert.equal(result.sections.accessories.filter(i => i.art === '419773').reduce((n, i) => n + i.qty, 0), 1, 'один транспортировочный кронштейн');
  assert.equal(arts(result, 'plinth').filter(a => a === '419692').length, 0, 'нет боковины цоколя');
});

test('линейка: одиночный — одна боковина, без связок', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    w: 800,
    d: 600,
    fbDepth: 400,
    lineup: 'single',
    tiers: []
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419658'), 1);
  assert.equal(qty(result, '419725'), 0);
});

test('ACB: одностороннее обслуживание добавляет комплект ограждения', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    w: 800,
    d: 600,
    fbDepth: 400,
    acb: true,
    acbHeight: 600,
    cableWidth: 400,
    sectioningForm: '3b',
    serviceSide: 'front',
    tiers: [{ type: 'acb', height: 600 }]
  }), db);
  assert.ok(arts(result, 'mounting').includes('420021'), 'ограждение ACB 600x800x600+400');
});

test('ACB: двустороннее обслуживание добавляет комплект ограждения', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    w: 800,
    d: 600,
    fbDepth: 400,
    acb: true,
    acbHeight: 600,
    sectioningForm: '3b',
    serviceSide: 'both',
    serviceCable: 600,
    tiers: [{ type: 'acb', height: 600 }]
  }), db);
  assert.ok(arts(result, 'mounting').includes('420039'), 'ограждение ACB 2-ст. 600x800x400+600');
});

test('кабельный отсек 600 при ширине 1000 оставляет 400 мм', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    w: 1000,
    cableWidth: 600,
    tiers: [{ type: 'blind', height: 200 }]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.meta.effectiveWidth, 400);
  assert.ok(arts(result, 'mounting').includes('419392'), 'пластрон шинной сборки 400 (глухой)');
  assert.ok(arts(result, 'mounting').includes('419098'), 'MP 200x400');
});

test('FB depth: при глубине шкафа 400 стойка ФБ не нужна', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'solid',
    d: 400,
    w: 600,
    fbDepth: 400
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419231'), 0);
  assert.equal(qty(result, '419740'), 0);
});

test('глубина 1200: каркас существует', () => {
  const result = buildBom(cfg({
    h: 2000,
    w: 1000,
    d: 1200,
    mode: 'basic',
    basicMounting: 'mp'
  }), db);
  assert.deepEqual(result.errors, []);
  assert.ok(arts(result, 'base').includes('419631'));
  assert.ok(arts(result, 'base').includes('419677'));
});

test('лимит высоты считается по Excel: высота шкафа − 400 мм', () => {
  const internal = getTierCapacity(cfg({ mode: 'pro', mountingType: 'modular', doorType: 'solid', h: 2000 }), db);
  const external = getTierCapacity(cfg({ mode: 'pro', mountingType: 'modular', doorType: 'sectional', h: 2000 }), db);
  assert.equal(internal.postHeight, 1717);
  assert.equal(internal.max, 1600);
  assert.equal(external.postHeight, 1667);
  assert.equal(external.max, 1600);
  assert.equal(getTierCapacity(cfg({ mode: 'pro', mountingType: 'modular', h: 1600 }), db).max, null);
});

test('карман 800 учитывает двустворчатую дверь', () => {
  const single = buildBom(cfg({
    mode: 'pro',
    w: 800,
    doorType: 'solid',
    docPocket: 'metal',
    mountingType: 'none'
  }), db);
  const double = buildBom(cfg({
    mode: 'pro',
    w: 800,
    doorType: 'double',
    docPocket: 'metal',
    mountingType: 'none'
  }), db);
  assert.ok(arts(single, 'accessories').includes('419771'));
  assert.ok(arts(double, 'accessories').includes('419768'));
});

test('валидация предупреждает о неподдерживаемых опциях ширины 300', () => {
  const result = validateConfig(cfg({ w: 300, h: 1800, cableEntry: 'brush', doorRails: true }), db);
  assert.ok(result.warnings.some(text => text.includes('Щеточный ввод')));
  assert.ok(result.warnings.some(text => text.includes('Дверные рейки')));
});

test('все каркасы собираются без отсутствующих артикулов', () => {
  for (const key of Object.keys(db.frames)) {
    const [h, w, d] = key.split('x').map(Number);
    const mp = w !== 300 && db.mounting_plates[`${h}x${w}`];
    const basic = buildBom(cfg({
      h,
      w,
      d,
      mode: 'basic',
      basicMounting: mp ? 'mp' : 'rails',
      basicSideRailsQty: 4,
      basicCrossRailsQty: 2
    }), db);
    assert.deepEqual(basic.errors, [], key + ': basic errors');
    for (const section of Object.values(basic.sections)) {
      for (const item of section) assert.ok(db.catalog[item.art], key + ': нет ' + item.art);
    }

    if (h >= 1800 && [400, 600, 800, 1000, 1200].includes(w)) {
      const pro = buildBom(cfg({
        h,
        w,
        d,
        mode: 'pro',
        mountingType: 'modular',
        doorType: 'solid',
        fbDepth: d <= 500 ? 400 : Math.min(600, d),
        tiers: [{ type: 'blind', height: 200 }]
      }), db);
      assert.deepEqual(pro.errors, [], key + ': modular errors');
      for (const section of Object.values(pro.sections)) {
        for (const item of section) assert.ok(db.catalog[item.art], key + ': нет ' + item.art);
      }
    }
  }
});

test('4a/4b и двустороннее обслуживание дают предупреждения', () => {
  const form4b = validateConfig(cfg({ mode: 'pro', sectioningForm: '4b' }), db);
  assert.ok(form4b.warnings.some(text => text.includes('4b')));
  const both = validateConfig(cfg({ mode: 'pro', sectioningService: 'both' }), db);
  assert.ok(both.warnings.some(text => text.includes('Двустороннее обслуживание')));
  const standard = validateConfig(cfg({ mode: 'pro', sectioningForm: '3a', sectioningService: 'front' }), db);
  assert.ok(!standard.warnings.some(text => text.includes('Форма секционирования')));
});

test('все артикулы BOM существуют в каталоге данных', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'solid',
    fbDepth: 400,
    tiers: [
      { type: 'blind', height: 300 },
      { type: 'sectional_door', height: 300 },
      { type: 'din200', height: 200 }
    ],
    seismicPlinth: true,
    cableEntry: 'gland',
    emcRail: true,
    busbarRails: true,
    peBus: true,
    groundPoint: true,
    docPocket: 'metal',
    handle: true,
    limiter: true,
    doorRails: true
  }), db);
  for (const section of Object.values(result.sections)) {
    for (const item of section) {
      assert.ok(db.catalog[item.art], `нет названия для ${item.art}`);
      assert.ok(item.qty > 0);
    }
  }
});

test('секционирование: до 3a добавляет только разделители блоков', () => {
  for (const form of ['1', '2a', '2b', '3a']) {
    const result = buildBom(cfg({ ...SECTION_BASE, sectioningForm: form }), db);
    assert.deepEqual(result.errors, []);
    assert.equal(qtyIn(result, 'sectioning', '419208'), 6, form + ': разделители');
    assert.equal(qtyIn(result, 'sectioning', '419275'), 0, form + ': нет ограждений шины');
    assert.equal(result.sections.added.length, 0, form);
  }
});

test('секционирование: 3b и 4a добавляют монтажные ограждения шины', () => {
  for (const form of ['3b', '4a']) {
    const result = buildBom(cfg({ ...SECTION_BASE, sectioningForm: form }), db);
    assert.deepEqual(result.errors, []);
    assert.equal(qtyIn(result, 'sectioning', '419275'), 4, form + ': 200 мм');
    assert.equal(qtyIn(result, 'sectioning', '419283'), 2, form + ': 300 мм');
    assert.equal(qtyIn(result, 'sectioning', '419311'), 1, form + ': компенсатор');
  }
});

test('секционирование: 4b добавляет коммутационные коробки', () => {
  const result = buildBom(cfg({ ...SECTION_BASE, sectioningForm: '4b' }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qtyIn(result, 'sectioning', '419144'), 4);
  assert.equal(qtyIn(result, 'sectioning', '419146'), 2);
  assert.equal(qtyIn(result, 'sectioning', '419149'), 0);
});

test('секционирование: 2x добавляет второй шкаф и задние коробки для 4b', () => {
  const result = buildBom(cfg({
    ...SECTION_BASE,
    sectioningForm: '4b',
    sectioningService: 'both',
    secondCabinetDepth: 600
  }), db);
  assert.deepEqual(result.errors, []);
  assert.ok(result.sections.added.some(item => item.name.includes('добавочный: второй шкаф')));
  assert.ok(qtyIn(result, 'sectioning', '419150') > 0);
  assert.ok(qtyIn(result, 'sectioning', '419236') > 0);
});

test('секционирование: 2x без высокой степени всё равно добавляет второй шкаф', () => {
  const result = buildBom(cfg({
    ...SECTION_BASE,
    sectioningForm: '2a',
    sectioningService: 'both',
    secondCabinetDepth: 400
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qtyIn(result, 'sectioning', '419208'), 6);
  assert.equal(qtyIn(result, 'sectioning', '419275'), 0);
  assert.ok(result.sections.added.some(item => item.name.includes('добавочный: второй шкаф')));
});

test('секционирование: шинный и кабельный шкафы добавляются отдельной группой', () => {
  const bus = buildBom(cfg({ ...SECTION_BASE, sectioningForm: '3a', busCabinetWidth: 400 }), db);
  assert.deepEqual(bus.errors, []);
  assert.ok(bus.sections.added.some(item => item.name.includes('добавочный: шинный шкаф')));

  const cable = buildBom(cfg({ ...SECTION_BASE, sectioningForm: '3a', cableCabinetWidth: 400 }), db);
  assert.deepEqual(cable.errors, []);
  assert.ok(cable.sections.added.some(item => item.name.includes('добавочный: кабельный шкаф')));
});

test('внутренний кабельный отсек 600 даёт предупреждение', () => {
  const result = buildBom(cfg({ ...SECTION_BASE, cableWidth: 600 }), db);
  assert.ok(result.warnings.some(text => text.includes('600 мм не поддерживается')));
});

test('все секционные артикулы есть в каталоге', () => {
  const configs = [
    { ...SECTION_BASE, sectioningForm: '4b' },
    { ...SECTION_BASE, sectioningForm: '3b', sectioningService: 'both', secondCabinetDepth: 600 },
    { ...SECTION_BASE, sectioningForm: '3b', busCabinetWidth: 400 },
    { ...SECTION_BASE, sectioningForm: '3b', cableCabinetWidth: 400 }
  ];
  for (const config of configs) {
    const result = buildBom(cfg(config), db);
    for (const section of ['sectioning', 'added']) {
      for (const item of result.sections[section]) {
        assert.ok(db.catalog[item.art], section + ': ' + item.art);
      }
    }
  }
});

test('разделители блоков лежат в секционировании и подписаны по блокам', () => {
  const result = buildBom(cfg({ ...SECTION_BASE, sectioningForm: '3a' }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qtyIn(result, 'sectioning', '419208'), 6);
  const labels = result.sections.sectioning
    .filter(item => item.art === '419208')
    .map(item => item.name);
  assert.ok(labels.some(name => name.includes('блок 1')));
  assert.ok(labels.some(name => name.includes('блок 6')));
});

test('высокая степень без блоков добавляет только компенсатор и предупреждает', () => {
  const result = buildBom(cfg({ ...SECTION_BASE, sectioningForm: '4b', tiers: [] }), db);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.sections.sectioning.map(item => item.art), ['419311']);
  assert.ok(result.warnings.some(text => text.includes('добавьте функциональные блоки')));
});

test('2x без блоков добавляет второй шкаф, но предупреждает', () => {
  const result = buildBom(cfg({
    ...SECTION_BASE,
    sectioningForm: '2a',
    sectioningService: 'both',
    secondCabinetDepth: 600,
    tiers: []
  }), db);
  assert.deepEqual(result.errors, []);
  assert.ok(result.sections.added.some(item => item.name.includes('добавочный: второй шкаф')));
  assert.ok(result.warnings.some(text => text.includes('без функциональных блоков')));
});

test('basic rails: полка OptiMat A добавляет поперечные рейки', () => {
  const result = buildBom(cfg({
    mode: 'basic',
    w: 600,
    d: 600,
    basicMounting: 'rails',
    basicSideRailsQty: 0,
    basicCrossRailsQty: 0,
    basicAcbShelf: true
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419159'), 1, 'полка ACB');
  assert.equal(qty(result, '419740'), 2, 'комплект поперечных реек');
});

test('basic lineup: три шкафа дают две связки', () => {
  const configs = [
    { lineup: 'left', hasSides: true },
    { lineup: 'middle', hasSides: false },
    { lineup: 'right', hasSides: true }
  ];
  const total = configs.reduce((sum, overrides) => {
    const result = buildBom(cfg({ ...overrides }), db);
    assert.deepEqual(result.errors, []);
    return sum + qty(result, '419725');
  }, 0);
  assert.equal(total, 2);
});

test('секционирование: 3b+ выбирает верхнее ограждение по глубине шкафа', () => {
  const base = {
    mode: 'pro',
    mountingType: 'modular',
    w: 600,
    d: 600,
    fbDepth: 400,
    tiers: []
  };
  const low = buildBom(cfg({ ...base, sectioningForm: '3a' }), db);
  assert.equal(qty(low, '419183'), 1, '3a: ограждение по глубине ФБ');
  assert.equal(qty(low, '419184'), 0);

  for (const form of ['3b', '4a', '4b']) {
    const high = buildBom(cfg({ ...base, sectioningForm: form }), db);
    assert.equal(qty(high, '419184'), 1, form + ': ограждение по глубине шкафа');
    assert.equal(qty(high, '419183'), 0);
  }
});

test('секционирование: больше 4 блоков — по одному нижнему ограждению на блок', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    mountingType: 'modular',
    doorType: 'solid',
    sectioningForm: '3a',
    tiers: [
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 }
    ]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qtyIn(result, 'sectioning', '419208'), 5);
});

test('golden Excel: 600x600, 3b, 1x, блоки 4x200 + 2x300', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    w: 600,
    d: 600,
    fbDepth: 400,
    mountingType: 'modular',
    doorType: 'solid',
    sectioningForm: '3b',
    sectioningService: 'front',
    tiers: [
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 },
      { type: 'blind', height: 200 },
      { type: 'blind', height: 300 },
      { type: 'blind', height: 300 }
    ]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419184'), 1, 'верхнее ограждение по глубине шкафа');
  assert.equal(qty(result, '419183'), 0);
  assert.equal(qtyIn(result, 'sectioning', '419208'), 6, 'по одному нижнему ограждению на блок');
  assert.equal(qtyIn(result, 'sectioning', '419275'), 4, 'монтажные ограждения 200');
  assert.equal(qtyIn(result, 'sectioning', '419283'), 2, 'монтажные ограждения 300');
  assert.equal(qtyIn(result, 'sectioning', '419311'), 1, 'компенсатор');
});

test('golden Excel: ACB 600, 3b, 1x', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    w: 600,
    d: 600,
    fbDepth: 400,
    mountingType: 'modular',
    doorType: 'solid',
    sectioningForm: '3b',
    sectioningService: 'front',
    acb: true,
    acbHeight: 600,
    tiers: [{ type: 'acb', height: 600 }, { type: 'blind', height: 300 }]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419091'), 1, 'боковина ACB по глубине ФБ');
  assert.equal(qty(result, '419092'), 0);
  assert.equal(qty(result, '419184'), 1, 'верхнее ограждение по глубине шкафа');
  assert.equal(qty(result, '419183'), 1, 'отдельное верхнее ограждение ACB');
  assert.equal(qty(result, '419739'), 2, 'поперечные рейки ACB 400');
  assert.equal(qty(result, '420017'), 1, 'ограждение ACB 1-ст.');
});

test('golden Excel: кабельный отсек 200 добавляет две двери и не теряет DIN', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    w: 600,
    d: 600,
    fbDepth: 400,
    mountingType: 'modular',
    doorType: 'solid',
    sectioningForm: '3a',
    cableWidth: 200,
    tiers: [
      { type: 'din150', height: 150 },
      { type: 'din200', height: 200 }
    ]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '420056'), 1, 'дверь кабельного отсека 200');
  assert.equal(qty(result, '420057'), 1, 'дверь кабельного отсека 400');
  assert.ok(arts(result, 'mounting').includes('419063'), 'боковина DIN 150x400');
  assert.ok(arts(result, 'mounting').includes('419093'), 'монтажная панель 150x400');
  assert.ok(arts(result, 'mounting').includes('419098'), 'монтажная панель 200x400');
  assert.ok(!arts(result, 'mounting').includes('419155'), 'нет DIN-комплекта 600');
});

test('2x: у второго шкафа нет боковых панелей цоколя', () => {
  const result = buildBom(cfg({
    ...SECTION_BASE,
    sectioningService: 'both',
    secondCabinetDepth: 600,
    tiers: [{ type: 'blind', height: 300 }]
  }), db);
  assert.deepEqual(result.errors, []);
  const added = result.sections.added.filter(item => item.name.includes('добавочный: второй шкаф'));
  assert.ok(!added.some(item => item.art === '419692'), 'боковые панели цоколя только у первого шкафа');
  assert.ok(!added.some(item => item.art === '419658'), 'боковые панели корпуса только у первого шкафа');
});

test('сводная спецификация суммирует количество по артикулу', () => {
  const target = [];
  mergeBomItems(target, [{ art: '419692', name: 'Панель цоколя', qty: 1 }]);
  mergeBomItems(target, [{ art: '419692', name: 'Панель цоколя · второй шкаф', qty: 2 }]);
  assert.equal(target.length, 1);
  assert.equal(target[0].qty, 3);
});

test('2x: стойка однорядная зависит от высоты шкафа', () => {
  const base = {
    ...SECTION_BASE,
    w: 600,
    d: 600,
    fbDepth: 400,
    sectioningForm: '3b',
    sectioningService: 'both',
    secondCabinetDepth: 600,
    tiers: [{ type: 'blind', height: 300 }]
  };
  const h1800 = buildBom(cfg({ ...base, h: 1800 }), db);
  assert.ok(arts(h1800, 'sectioning').includes('419235'));
  assert.ok(!arts(h1800, 'sectioning').includes('419236'));

  const h2200 = buildBom(cfg({ ...base, h: 2200 }), db);
  assert.ok(arts(h2200, 'sectioning').includes('419237'));
  assert.ok(!arts(h2200, 'sectioning').includes('419236'));
});

test('верхнее ограждение 1200x800 для высокой степени', () => {
  const result = buildBom(cfg({
    mode: 'pro',
    h: 2200,
    w: 1200,
    d: 800,
    fbDepth: 400,
    mountingType: 'modular',
    doorType: 'solid',
    sectioningForm: '3b',
    sectioningService: 'front',
    tiers: [{ type: 'blind', height: 300 }]
  }), db);
  assert.deepEqual(result.errors, []);
  assert.equal(qty(result, '419197'), 1, 'ограждение 1200x800');
  assert.equal(qty(result, '419195'), 0);
});

test('сборка из 3 шкафов: один комплект боковых панелей и один боковых панелей цоколя', () => {
  const base = {
    ...SECTION_BASE,
    w: 800,
    d: 600,
    fbDepth: 400,
    tiers: [{ type: 'blind', height: 300 }]
  };
  const cabinets = ['left', 'middle', 'right'].map(lineup => buildBom(cfg({ ...base, lineup }), db));
  const total = section => cabinets.reduce((sum, result) =>
    sum + (result.sections[section] || [])
      .filter(item => ['419658', '419692'].includes(item.art))
      .reduce((qty, item) => qty + item.qty, 0), 0);
  assert.equal(total('mounting'), 1, '419658 — один комплект на сборку');
  assert.equal(total('plinth'), 1, '419692 — один комплект на сборку');
});
