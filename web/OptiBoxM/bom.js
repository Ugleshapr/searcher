// Чистый расчёт спецификации OptiBox M.
// Модуль не читает DOM: на вход приходит config, на выходе — секции BOM.
// Используется браузером (window.OptiboxBom) и node-тестами (module.exports).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OptiboxBom = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MODES = ['basic', 'pro'];
  const MOUNTING_TYPES = ['mp_2mm', 'mp_3mm', 'modular', 'none'];
  const EXTERNAL_DOORS = ['front_panels', 'sectional'];
  const CABLE_WIDTHS = [0, 200, 400, 600];
  const FB_DEPTHS = [400, 600];
  const SECTION_WIDTHS = [400, 600, 800, 1000, 1200];

  // Высота стойки функционального блока (каталог, стр. 27).
  // 250 — остаток под шинную сборку для внутренней пластронной системы,
  // 300 — для внешней системы.
  const FB_POST_HEIGHT = {
    250: { 1800: 1517, 2000: 1717, 2200: 1917 },
    300: { 1800: 1467, 2000: 1667, 2200: 1867 }
  };

  // Обязательные компенсатор 65 + добор 85 (как в текущем UI).
  // Стек ярусов не может выйти за пределы стойки ФБ.
  const MANDATORY_PLASTIC_HEIGHT = 150;

  const SINGLE_ROW_POST = { 1800: '419235', 2000: '419236', 2200: '419237' };

  // Временные правила подбора (подтверждаются/правятся по фидбеку КЭАЗ).
  // Пластрон шинной сборки: глухие 419392–419395/419924 (карта в data.json).
  // Секционная перемычка: на каждый стык дверей/панелей + 1.
  const sectionalBaffleQty = doors => doors + 1;

  const BASIC_SIDE_RAILS_49 = {
    400: '419728', 500: '419729', 600: '419730',
    800: '419731', 1000: '419732', 1200: '419727'
  };
  const BASIC_SIDE_RAILS_74 = {
    400: '419733', 500: '419734', 600: '419735',
    800: '419736', 1000: '419737', 1200: '419738'
  };
  const BASIC_CROSS_RAILS_49 = {
    300: '419750', 400: '419739', 500: '419978', 600: '419740',
    800: '419741', 1000: '419742', 1200: '419743'
  };
  const BASIC_CROSS_RAILS_74 = {
    300: '419751', 400: '419744', 500: '419984', 600: '419745',
    800: '419746', 1000: '419747', 1200: '419748'
  };

  const ACB_SIDE_PANELS = {
    450: { 400: '419085', 600: '419086' },
    600: { 400: '419091', 600: '419092' }
  };

  const FB_SIDE_PANELS = {
    150: { 400: '419063', 600: '419064' },
    200: { 400: '419065', 600: '419066' },
    250: { 400: '419067', 600: '419068' },
    300: { 400: '419069', 600: '419070' },
    350: { 400: '419071', 600: '419072' },
    400: { 400: '419073', 600: '419074' }
  };

  const RELAY_SIDE_PANELS = {
    400: { 400: '419075', 600: '419076' },
    450: { 400: '419077', 600: '419078' },
    500: { 400: '419079', 600: '419080' },
    550: { 400: '419081', 600: '419082' },
    600: { 400: '419083', 600: '419084' }
  };

  function defaultFbDepth(depth) {
    const d = Number(depth) || 600;
    return d <= 500 ? 400 : 600;
  }

  function normalizeConfig(input) {
    const c = input || {};
    const h = Number(c.h) || 2000;
    const w = Number(c.w) || 800;
    const d = Number(c.d) || 600;
    return {
      mode: MODES.includes(c.mode) ? c.mode : 'basic',
      h: h,
      w: w,
      d: d,
      plinth: c.plinth == null ? '100' : String(c.plinth),
      hasSides: c.hasSides !== false,
      lineup: ['single', 'left', 'middle', 'right'].includes(c.lineup) ? c.lineup : 'single',
      basicMounting: c.basicMounting || 'mp',
      railProfile: String(c.railProfile || '49'),
      basicSideRailsQty: Number(c.basicSideRailsQty) || 0,
      basicCrossRailsQty: Number(c.basicCrossRailsQty) || 0,
      basicAcbShelf: !!c.basicAcbShelf,
      interMp: !!c.interMp,
      interTransport: !!c.interTransport,
      doorType: c.doorType || 'solid',
      mountingType: MOUNTING_TYPES.includes(c.mountingType) ? c.mountingType : 'mp_2mm',
      sectioningForm: ['1', '2a', '2b', '3a', '3b', '4a', '4b'].includes(c.sectioningForm) ? c.sectioningForm : '3a',
      sectioningService: c.sectioningService === 'both' ? 'both' : 'front',
      compType: c.compType === 'blind' ? 'blind' : 'perf',
      acb: !!c.acb,
      acbHeight: Number(c.acbHeight) === 450 ? 450 : 600,
      serviceSide: c.serviceSide === 'both' ? 'both' : 'front',
      serviceCable: Number(c.serviceCable) || (c.serviceSide === 'both' ? 600 : 400),
      fbDepth: Number(c.fbDepth) || defaultFbDepth(d),
      cableWidth: Number(c.cableWidth) || 0,
      secondCabinetDepth: [0, 400, 600, 800].includes(Number(c.secondCabinetDepth)) ? Number(c.secondCabinetDepth) : 0,
      busCabinetWidth: [0, 300, 400, 600].includes(Number(c.busCabinetWidth)) ? Number(c.busCabinetWidth) : 0,
      cableCabinetWidth: [0, 300, 400, 600].includes(Number(c.cableCabinetWidth)) ? Number(c.cableCabinetWidth) : 0,
      mpTraverses: !!c.mpTraverses,
      seismicPlinth: !!c.seismicPlinth,
      seismicAmp: !!c.seismicAmp,
      dividerShelf: !!c.dividerShelf,
      cableEntry: c.cableEntry || 'standard',
      glandType: String(c.glandType || '3'),
      cableTray: !!c.cableTray,
      emcRail: !!c.emcRail,
      busbarRails: !!c.busbarRails,
      peBus: !!c.peBus,
      groundPoint: !!c.groundPoint,
      docPocket: c.docPocket || 'none',
      handle: !!c.handle,
      limiter: !!c.limiter,
      doorRails: !!c.doorRails,
      tiers: Array.isArray(c.tiers)
        ? c.tiers.map(t => ({ type: t.type, height: Number(t.height) || 0 }))
        : []
    };
  }

  function isExternal(config) {
    return EXTERNAL_DOORS.includes(config.doorType);
  }

  function getLineup(config) {
    // connectors — количество соединительных комплектов, которые добавляет
    // этот шкаф. Для линейки из N шкафов всего должно быть N − 1:
    // комплект добавляет каждый шкаф, кроме последнего.
    // exposedSides — комплект боковых панелей корпуса (в артикуле 2 панели),
    // он один на сборку и закрепляется за первым шкафом.
    // plinthSides — комплект боковых панелей цоколя (2 панели), тоже один на сборку.
    if (config.lineup === 'middle') return { connectors: 1, exposedSides: 0, plinthSides: 0 };
    if (config.lineup === 'left') return { connectors: 1, exposedSides: 1, plinthSides: 1 };
    if (config.lineup === 'right') return { connectors: 0, exposedSides: 0, plinthSides: 0 };
    const singleSides = config.hasSides === false ? 0 : 1;
    return { connectors: 0, exposedSides: singleSides, plinthSides: singleSides };
  }

  function frameKey(config) {
    return config.h + 'x' + config.w + 'x' + config.d;
  }

  function getEffectiveWidth(config) {
    return config.w - (config.cableWidth || 0);
  }

  function getTierCapacity(config, db) {
    const c = normalizeConfig(config);
    const external = isExternal(c);
    const category = external ? 300 : 250;
    const postHeight = FB_POST_HEIGHT[category][c.h] || null;
    const postArt = db?.internal_mounting?.fb_posts?.[String(category)]?.[c.h] || null;
    // Во внешней системе нет обязательных компенсаторов/доборов пластронной системы.
    const mandatory = external ? 0 : MANDATORY_PLASTIC_HEIGHT;
    // Пластроны выпускаются с шагом 50 мм; округляем вниз, чтобы автозаполнение
    // всегда могло закрыть остаток без «дыры» 17 мм.
    // Excel: свободная высота = высота шкафа − 400 мм (шинный отсек).
    // Стойка ФБ и обязательные 150 мм остаются в подсказке, но не уменьшают лимит.
    const rawMax = Math.max(c.h - 400, 0);
    const max = postHeight ? Math.floor(rawMax / 50) * 50 : null;
    return {
      category: category,
      postArt: postArt,
      postHeight: postHeight,
      mandatoryHeight: mandatory,
      max: max
    };
  }

  function getConfigErrors(config, db) {
    const c = normalizeConfig(config);
    const errors = [];
    const warnings = [];
    const effectiveWidth = getEffectiveWidth(c);
    const external = isExternal(c);
    const frame = db?.frames?.[frameKey(c)];

    if (!frame) {
      errors.push('Типоразмер ' + frameKey(c) + ' отсутствует в каталоге OptiBox M.');
    }
    if (!FB_DEPTHS.includes(c.fbDepth)) {
      errors.push('Глубина функционального блока должна быть 400 или 600 мм.');
    } else if (c.fbDepth > c.d) {
      errors.push('Глубина функционального блока не может быть больше глубины шкафа.');
    }
    if (!CABLE_WIDTHS.includes(c.cableWidth)) {
      errors.push('Недопустимая ширина кабельного отсека.');
    }
    if (c.cableWidth > 0) {
      if (c.cableWidth === 600) {
        warnings.push('Внутренний кабельный отсек 600 мм не поддерживается новым подбором: выберите 200 или 400 мм.');
      }
      if (c.mode !== 'pro' || c.mountingType !== 'modular') {
        warnings.push('Кабельный отсек учитывается только в продвинутой модульной системе.');
      }
      if (effectiveWidth < 400) {
        errors.push('Кабельный отсек ' + c.cableWidth + ' мм не оставляет места для функционального блока (нужно ≥ 400 мм).');
      } else if (!SECTION_WIDTHS.includes(effectiveWidth)) {
        errors.push('Ширина функционального блока ' + effectiveWidth + ' мм не поддерживается каталогом.');
      }
    }
    if (c.acb && c.cableWidth > 0) {
      errors.push('Отсек OptiMat A и внутренний кабельный отсек в текущей модели несовместимы.');
    }
    if (c.acb && (c.w < 600 || c.d < 600 || c.h < 1800)) {
      errors.push('Отсек OptiMat A доступен только при ширине и глубине от 600 мм и высоте от 1800 мм.');
    }
    if (c.acb && c.acbHeight === 450 && ![600, 800].includes(c.w)) {
      errors.push('Отсек OptiMat A высотой 450 мм доступен только для ширины 600/800 мм.');
    }
    if (c.acb && !['mp_2mm', 'mp_3mm', 'modular'].includes(c.mountingType)) {
      warnings.push('Отсек OptiMat A обычно требует монтажную панель или модульную систему.');
    }
    if (EXTERNAL_DOORS.includes(c.doorType) && c.mountingType !== 'modular') {
      errors.push('Наружные лицевые панели и секционные двери требуют модульной системы.');
    }
    if (c.mode === 'pro' && c.mountingType === 'modular') {
      const cap = getTierCapacity(c, db);
      if (!cap.max) {
        errors.push('Для высоты ' + c.h + ' мм нет стоек функционального блока.');
      } else {
        const used = c.tiers.reduce((sum, t) => sum + t.height, 0);
        if (used > cap.max) {
          errors.push('Стек ярусов ' + used + ' мм превышает свободную высоту ' + cap.max + ' мм (высота шкафа − 400 мм).');
        }
      }
      const hasDin = c.tiers.some(t => t.type === 'din150' || t.type === 'din200');
      if (hasDin && ![600, 800, 1000].includes(effectiveWidth)) {
        warnings.push('Комплекты DIN выпускаются только для ширины 600/800/1000 мм (сейчас ' + effectiveWidth + ' мм).');
      }
      if (c.tiers.some(t => t.type === 'sectional_door') && !external) {
        warnings.push('Секционная дверь обычно используется во внешней системе.');
      }
    }
    if (c.w === 300) {
      if (c.cableEntry === 'brush') warnings.push('Щеточный ввод для ширины 300 мм не предусмотрен каталогом.');
      if (c.doorRails) warnings.push('Дверные рейки для ширины 300 мм не предусмотрены каталогом.');
      if (c.seismicPlinth) warnings.push('Сейсмоцоколь для ширины 300 мм не комплектуется панелями.');
    }
    if (c.dividerShelf && !db?.divider_shelves?.[c.w]?.[c.d]) {
      warnings.push('Разделительная полка для ' + c.w + '×' + c.d + ' мм не предусмотрена каталогом.');
    }
    if (c.docPocket === 'metal' && !db?.cable_and_service?.pockets?.metal?.[c.w]) {
      warnings.push('Металлический карман для ширины ' + c.w + ' мм не предусмотрен каталогом.');
    }
    if (c.cableEntry === 'gland' && !db?.cable_and_service?.gland_panel?.[c.w]) {
      warnings.push('Панель сальников для ширины ' + c.w + ' мм не предусмотрена каталогом.');
    }
    if (c.seismicAmp && (c.h !== 2000 || !db?.seismic?.amplifiers?.[c.d])) {
      warnings.push('Сейсмоусилители доступны только для высоты 2000 мм и глубины 400–1000 мм.');
    }
    if (c.h === 1600 && c.w === 1200 && c.d === 500) {
      warnings.push('Для 1600×1200×500 в каталоге неполный набор комплектующих.');
    }
    if (c.mode === 'pro') {
      if (c.sectioningForm === '4a') {
        warnings.push('4a: проверьте секционирование и ограждения сборной шины по каталогу.');
      } else if (c.sectioningForm === '4b') {
        warnings.push('4b: проверьте клеммные отсеки, задние ограждения шинного отсека и ограждения ACB по каталогу.');
      }
      if (c.sectioningService === 'both') {
        warnings.push('Двустороннее обслуживание: нужна вторая секция/кабельный шкаф; проверьте ACB и секционирование.');
        if (![400, 600, 800].includes(c.secondCabinetDepth)) {
          warnings.push('Двустороннее обслуживание: выберите глубину второго шкафа.');
        }
        if (c.busCabinetWidth > 0 || c.cableCabinetWidth > 0) {
          warnings.push('Шинный и кабельный шкафы доступны для одностороннего обслуживания.');
        }
      } else if (c.secondCabinetDepth) {
        warnings.push('Глубина второго шкафа используется только для двустороннего обслуживания.');
      }
    }
    return { errors: errors, warnings: warnings, meta: {
      effectiveWidth: effectiveWidth,
      external: external,
      capacity: getTierCapacity(c, db)
    } };
  }

  const SECTIONING_HIGH = ['3b', '4a', '4b'];
  const SECTIONING_HEIGHTS = [150, 200, 250, 300, 350, 400, 450, 500, 550, 600];

  function getSectioningCounts(c) {
    const counts = {};
    for (const tier of c.tiers || []) {
      if (tier.type === 'acb') continue;
      const h = Number(tier.height);
      if (!SECTIONING_HEIGHTS.includes(h)) continue;
      counts[h] = (counts[h] || 0) + 1;
    }
    return counts;
  }

  function addDerivedCabinet(c, db, add, warnings, label, width, depth, opts) {
    const key = c.h + 'x' + width + 'x' + depth;
    const frame = db?.frames?.[key];
    const suffix = ' · добавочный: ' + label;
    if (!frame) {
      warnings.push('Для добавочного шкафа «' + label + '» нет каркаса ' + key + '.');
      return;
    }
    add('added', frame.roof_base, 1, suffix);
    add('added', frame.posts, 1, suffix);
    if (opts.door) add('added', frame.door, 1, suffix);
    if (opts.rear) add('added', frame.rear_panel, 1, suffix);
    if (opts.sides) add('added', frame.side_panels, 1, suffix);
    if (String(c.plinth) !== '0') {
      add('added', db.plinth?.corners?.[c.plinth], 1, suffix);
      if (opts.plinthFrontBack) add('added', db.plinth?.['panels_' + c.plinth]?.[width], 1, suffix);
      if (opts.plinthSides) add('added', db.plinth?.['panels_' + c.plinth]?.[depth], 1, suffix);
    }
    add('added', db.accessories?.eyebolts, 1, suffix);
    add('added', db.accessories?.baying_kit, opts.bayingQty || 1, suffix);
  }

  function addSectioningItems(c, db, sections, add, warnings) {
    if (c.mode !== 'pro') return;
    const counts = getSectioningCounts(c);
    const totalBlocks = Object.values(counts).reduce((sum, qty) => sum + qty, 0);
    const high = SECTIONING_HIGH.includes(c.sectioningForm);
    const is2x = c.sectioningService === 'both';
    const hasSecond = is2x && [400, 600, 800].includes(c.secondCabinetDepth);
    const busSelected = !is2x && c.busCabinetWidth > 0;
    const cableSelected = !is2x && c.cableCabinetWidth > 0;
    const sec = db.sectioning || {};
    const suffix = ' · секционирование';

    if (high && totalBlocks === 0) {
      warnings.push('Для выбранной степени секционирования добавьте функциональные блоки: разделители и ограждения не рассчитаны.');
    }

    if (high) {
      if (!is2x) {
        const mountDepth = c.d - c.fbDepth + 50;
        let mountMissing = false;
        let compAdded = false;
        for (const [height, qty] of Object.entries(counts)) {
          const map = sec.mountingGuards?.[height + '|' + mountDepth];
          if (!map) {
            mountMissing = true;
            continue;
          }
          add('sectioning', map.side, qty, suffix);
          if (!compAdded && map.comp) {
            add('sectioning', map.comp, 1, suffix);
            compAdded = true;
          }
        }
        const comp = Object.entries(sec.mountingGuards || {})
          .find(([key]) => key.endsWith('|' + mountDepth))?.[1]?.comp;
        if (!compAdded && comp) add('sectioning', comp, 1, suffix);
        if (mountMissing) {
          warnings.push('Для части ярусов нет монтажного ограждения сборной шины под выбранные глубины.');
        }
      } else if (hasSecond) {
        let guardMissing = false;
        let compAdded = false;
        for (const [height, qty] of Object.entries(counts)) {
          const map = sec.busbarGuards?.[height + '|' + c.secondCabinetDepth];
          if (!map) {
            guardMissing = true;
            continue;
          }
          add('sectioning', map.side, qty, suffix);
          add('sectioning', map.telescopic, qty, suffix);
          if (!compAdded && map.comp) {
            add('sectioning', map.comp, 1, suffix);
            compAdded = true;
          }
        }
        const comp = Object.entries(sec.busbarGuards || {})
          .find(([key]) => key.endsWith('|' + c.secondCabinetDepth))?.[1]?.comp;
        if (!compAdded && comp) add('sectioning', comp, 1, suffix);
        if (guardMissing) {
          warnings.push('Для части ярусов нет бокового ограждения сборной шины под выбранную глубину второго шкафа.');
        }
        if (totalBlocks > 0) add('sectioning', SINGLE_ROW_POST[c.h], 1, suffix);
        if (c.acb) add('added', db.cross_rails?.[c.d], 3, ' · второй шкаф');
      }

      if (c.sectioningForm === '4b') {
        const boxes = sec.terminalBoxes?.[is2x ? 'rear' : 'side'] || {};
        for (const [height, qty] of Object.entries(counts)) {
          const art = boxes[height];
          if (art) add('sectioning', art, qty, suffix);
          else if (Number(height) <= 400) warnings.push('Для яруса ' + height + ' мм нет коммутационной коробки.');
        }
      }
    }

    if (hasSecond) {
      if (totalBlocks === 0) {
        warnings.push('Двустороннее обслуживание: второй шкаф добавлен без функциональных блоков — проверьте, нужен ли он пустым.');
      }
      addDerivedCabinet(c, db, add, warnings, 'второй шкаф', c.w, c.secondCabinetDepth, {
        door: false, rear: false, sides: false, plinthFrontBack: false, plinthSides: false, bayingQty: 1
      });
    }
    if (busSelected) {
      addDerivedCabinet(c, db, add, warnings, 'шинный шкаф', c.busCabinetWidth, c.d, {
        door: true, rear: true, sides: false, plinthFrontBack: true, plinthSides: false, bayingQty: 1
      });
    }
    if (cableSelected) {
      addDerivedCabinet(c, db, add, warnings, 'кабельный шкаф', c.cableCabinetWidth, c.d, {
        door: true, rear: true, sides: false, plinthFrontBack: true, plinthSides: false, bayingQty: 1
      });
    }
  }

  function buildBom(input, db) {
    const c = normalizeConfig(input);
    const sections = { base: [], mounting: [], plinth: [], accessories: [], sectioning: [], added: [] };
    const check = getConfigErrors(c, db);
    const warnings = check.warnings.slice();
    const errors = check.errors.slice();
    const effectiveWidth = check.meta.effectiveWidth;
    const external = check.meta.external;
    const capacity = check.meta.capacity;
    const frame = db?.frames?.[frameKey(c)];

    if (!db || !frame) {
      return { sections: sections, warnings: warnings, errors: errors, meta: { effectiveWidth: effectiveWidth, fbDepth: c.fbDepth, external: external, capacity: capacity } };
    }

    function getName(art) {
      if (!art) return '';
      if (db.catalog?.[art]) return db.catalog[art];
      warnings.push('Артикул ' + art + ' отсутствует в каталоге данных.');
      return 'Элемент OptiBox M (арт. ' + art + ')';
    }

    function add(section, art, qty, suffix) {
      if (!art) return;
      const name = getName(art) + (suffix || '');
      sections[section].push({ art: String(art), name: name, qty: Number(qty) || 1 });
    }

    function addMerged(map, art, qty) {
      if (!art) return;
      if (!map.has(art)) {
        map.set(art, { art: String(art), name: getName(art), qty: 0 });
      }
      map.get(art).qty += Number(qty) || 1;
    }

    // ---------- Каркас ----------
    add('base', frame.posts);
    add('base', frame.roof_base);

    let doorArt = frame.door;
    if (c.mode === 'pro') {
      const dt = c.doorType;
      if (dt === 'none' || dt === 'front_panels' || dt === 'sectional') {
        doorArt = null;
        if (dt === 'front_panels' || dt === 'sectional') {
          const compArt = c.compType === 'perf'
            ? db.external_facades?.comp_front_perf?.[c.w]
            : db.external_facades?.comp_front_blind?.[c.w];
          add('base', compArt);
          add('base', db.external_facades?.busbar_facade_200?.[c.w]);
        }
      } else if (c.w === 1200 || dt === 'double') {
        doorArt = db.doors?.double?.[c.w]?.[c.h] || frame.door;
      } else if (dt === 'glass') {
        doorArt = db.doors?.glass?.[c.w]?.[c.h] || frame.door;
      } else if (dt === 'part_glass') {
        doorArt = db.doors?.part_glass?.[c.w]?.[c.h] || frame.door;
      }
    }
    if (doorArt && !(c.mode === 'pro' && c.mountingType === 'modular' && c.cableWidth > 0)) add('base', doorArt);
    add('base', frame.rear_panel);

    // ---------- Боковины / соединительный комплект ----------
    const lineup = getLineup(c);
    if (lineup.exposedSides) {
      add('mounting', frame.side_panels, lineup.exposedSides);
    }
    if (lineup.connectors) {
      add('mounting', db.accessories?.baying_kit, lineup.connectors);
      if (c.interMp) add('mounting', db.inter_cabinet?.intermediate_mp?.[c.h], lineup.connectors);
    }

    // ---------- Базовый режим ----------
    if (c.mode === 'basic') {
      if (c.basicMounting === 'mp') {
        if (c.w !== 300) {
          const mpArt = db.mounting_plates?.[c.h + 'x' + c.w];
          if (mpArt) {
            add('mounting', mpArt);
            add('mounting', db.internal_mounting?.traverses?.[c.d]);
            add('mounting', db.accessories?.plate_brackets);
          }
        }
      } else if (c.basicMounting === 'rails') {
        const sideMap = c.railProfile === '74' ? BASIC_SIDE_RAILS_74 : BASIC_SIDE_RAILS_49;
        const crossMap = c.railProfile === '74' ? BASIC_CROSS_RAILS_74 : BASIC_CROSS_RAILS_49;
        if (c.basicSideRailsQty > 0) add('mounting', sideMap[c.d], c.basicSideRailsQty);
        if (c.basicCrossRailsQty > 0) add('mounting', crossMap[c.w], c.basicCrossRailsQty);
        if (c.basicAcbShelf && c.w >= 600 && c.d >= 600) {
          add('mounting', db.internal_mounting?.acb?.shelf?.[c.w]);
          add('mounting', db.cross_rails?.[c.d], 2);
        }
      }
    } else {
      // ---------- Продвинутый режим ----------
      const isAcb = c.acb;
      const acbH = c.acbHeight;

      if (isAcb) {
        add('mounting', db.internal_mounting?.acb?.shelf?.[c.w]);
        if (acbH === 450) {
          add('mounting', c.w === 600 ? '419989' : (c.w === 800 ? '419990' : null));
        } else {
          add('mounting', db.internal_mounting?.acb?.zoning?.[c.w]);
        }
        const acbDepth = c.fbDepth;
        const acbSide = ACB_SIDE_PANELS[acbH]?.[acbDepth] || ACB_SIDE_PANELS[acbH]?.[600];
        add('mounting', acbSide);
        if (c.mountingType !== 'modular' && c.d > 400) {
          add('mounting', db.internal_mounting?.acb?.posts?.[c.h]);
        }
        // Полка/зонирование ACB требуют комплект поперечных реек 400 мм.
        add('mounting', db.cross_rails?.[400], 2);

        // Верхнее ограждение ФБ для отсека ACB (в дополнение к общему).
        add('mounting', getGuard(db, 'upper', c.w, c.fbDepth));

        // Ограждение отсека ACB для одностороннего/двустороннего обслуживания.
        if (!SECTIONING_HIGH.includes(c.sectioningForm)) {
          // Для степеней до 2b отдельного ограждения ACB нет.
        } else if (c.serviceSide === 'both') {
          const guard = db.internal_mounting?.acb?.guards_two?.[[acbH, c.w, 400, c.serviceCable].join('|')];
          if (guard) {
            add('mounting', guard);
          } else {
            warnings.push('Для двустороннего обслуживания ACB нет комплекта ограждения под выбранные габариты.');
          }
        } else if (c.sectioningService === 'both') {
          // Для 2x одностороннее ограждение ACB не добавляем.
        } else {
          const guard = db.internal_mounting?.acb?.guards_one?.[[acbH, c.w, c.d, c.serviceCable].join('|')];
          if (guard) {
            add('mounting', guard);
          } else {
            warnings.push('Для одностороннего обслуживания ACB нет комплекта ограждения под выбранные габариты.');
          }
        }
      }

      if (isAcb && external) {
        add('mounting', db.external_facades?.sectional_doors?.[c.w]?.[acbH]);
      }

      if (c.mountingType === 'mp_2mm' || c.mountingType === 'mp_3mm') {
        if (isAcb) {
          const remH = Math.max(c.h - acbH, 0);
          const partials = getPartialPlatesForHeight(remH, c.w, db);
          partials.forEach(p => add('mounting', p.art, p.qty));
        } else if (c.mountingType === 'mp_2mm' && c.w !== 300) {
          const mpArt = db.mounting_plates?.[c.h + 'x' + c.w];
          if (mpArt) {
            add('mounting', mpArt);
            add('mounting', db.accessories?.plate_brackets);
          }
        } else if (c.mountingType === 'mp_3mm') {
          const mpArt = db.internal_mounting?.mp_3mm?.[c.h]?.[c.w];
          if (mpArt) {
            add('mounting', mpArt);
            add('mounting', db.accessories?.plate_brackets);
          }
        }
        if (c.mpTraverses) {
          add('mounting', db.internal_mounting?.traverses?.[c.d]);
          add('mounting', db.internal_mounting?.mp_fixator);
        }
      } else if (c.mountingType === 'modular') {
        // Внутренняя пластронная система: обязательные стойки/компенсаторы/доборы.
        if (!external) {
          add('mounting', db.internal_mounting?.plastron_posts?.[c.h]);
          add('mounting', c.compType === 'blind'
            ? db.internal_mounting?.comp_blind?.[effectiveWidth]
            : db.internal_mounting?.comp_perf?.[effectiveWidth]);
          add('mounting', db.internal_mounting?.dobors?.[effectiveWidth]);
          add('mounting', db.internal_mounting?.busbar_plastron_200?.[effectiveWidth]);
        }

        // Рейка под стойку ФБ нужна всегда, когда шкаф глубже блока.
        // Сама стойка — только если есть блоки, кроме DIN (как в Excel).
        if (c.d > c.fbDepth) {
          add('mounting', db.cross_rails?.[c.d]);
          const hasPost = c.tiers.some(t => t.type !== 'din150' && t.type !== 'din200');
          if (hasPost) add('mounting', capacity.postArt);
        }

        const upperGuardDepth = SECTIONING_HIGH.includes(c.sectioningForm) ? c.d : c.fbDepth;
        add('mounting', getGuard(db, 'upper', effectiveWidth, upperGuardDepth));

        const tierMap = new Map();
        const fbSideMap = new Map();
        let sectionalDoorCount = 0;
        let fbBlocksCount = 0;

        for (const tier of c.tiers) {
          if (tier.type === 'acb') continue;
          let art = null;
          let sideArt = null;
          let mpArt = null;

          if (tier.type === 'din150' || tier.type === 'din200') {
            const kitH = tier.type === 'din150' ? '150' : '200';
            art = db.internal_mounting?.din_kits?.[kitH]?.[effectiveWidth];
            addMerged(tierMap, '234389', 1);
            mpArt = db.partial_mounting_plates?.[effectiveWidth]?.[kitH];
            sideArt = getFbSidePanel(tier.height, c.fbDepth);
            fbBlocksCount++;
          } else if (tier.type === 'blind' || tier.type === 'perf') {
            if (external) {
              const frontMap = tier.type === 'perf'
                ? db.external_front_panels_perf
                : db.external_front_panels;
              art = frontMap?.[c.w]?.[tier.height];
            } else {
              const frontMap = tier.type === 'perf'
                ? db.perf_plastrons
                : db.blind_plastrons;
              art = frontMap?.[effectiveWidth]?.[tier.height];
            }
            mpArt = db.partial_mounting_plates?.[effectiveWidth]?.[tier.height];
            sideArt = getFbSidePanel(tier.height, c.fbDepth);
            fbBlocksCount++;
          } else if (tier.type === 'sectional_door') {
            art = db.external_facades?.sectional_doors?.[c.w]?.[tier.height];
            mpArt = db.partial_mounting_plates?.[effectiveWidth]?.[tier.height];
            sideArt = getFbSidePanel(tier.height, c.fbDepth);
            sectionalDoorCount++;
            fbBlocksCount++;
          } else if (tier.type === 'partial_mp') {
            art = db.partial_mounting_plates?.[effectiveWidth]?.[tier.height];
            sideArt = getFbSidePanel(tier.height, c.fbDepth);
            fbBlocksCount++;
          }

          if (!art && !mpArt && !sideArt) {
            if (tier.type === 'sectional_door') sectionalDoorCount--;
            fbBlocksCount--;
            warnings.push('Для яруса «' + tier.type + ' ' + tier.height + ' мм» нет артикула в каталоге данных.');
            continue;
          }
          addMerged(tierMap, art, 1);
          addMerged(tierMap, mpArt, 1);
          addMerged(fbSideMap, sideArt, 1);
        }

        if (external) {
          const doorCount = sectionalDoorCount + (c.acb ? 1 : 0);
          addMerged(tierMap, db.external_facades?.sectional_baffle?.[c.w], sectionalBaffleQty(doorCount));
        }
        if (fbBlocksCount > 0) {
          const lowerGuard = getGuard(db, 'lower', effectiveWidth, c.fbDepth);
          const perBlock = (fbBlocksCount > 4 || c.acb) ? 1 : 2;
          for (let i = 1; i <= fbBlocksCount; i += 1) {
            add('sectioning', lowerGuard, perBlock, ' · разделитель блоков (блок ' + i + ')');
          }
        }

        for (const item of tierMap.values()) sections.mounting.push(item);
        for (const item of fbSideMap.values()) sections.mounting.push(item);

        if (c.cableWidth > 0) {
          const postArt = db.cable_compartment?.posts?.[c.h]?.[c.d] || db.cable_compartment?.posts?.[c.h]?.['600'];
          if (!db.cable_compartment?.posts?.[c.h]?.[c.d] && postArt) {
            warnings.push('Для глубины ' + c.d + ' мм нет отдельной стойки кабельного отсека, использована стойка 600 мм.');
          }
          add('mounting', postArt);
          if ([200, 400, 600].includes(effectiveWidth)) {
            add('mounting', db.cable_compartment?.doors?.[c.h]?.[c.cableWidth]);
            add('mounting', db.cable_compartment?.doors?.[c.h]?.[effectiveWidth]);
          }
        }
      }

      if (c.dividerShelf) {
        add('mounting', db.divider_shelves?.[c.w]?.[c.d]);
      }
    }

    // ---------- Цоколь ----------
    const seismicPlinth = c.mode === 'pro' && c.seismicPlinth && c.plinth === '100';
    if (seismicPlinth) {
      add('plinth', db.seismic?.corners);
      add('plinth', db.seismic?.panels?.[c.w], 1, ' (передняя + задняя)');
      if (lineup.plinthSides) add('plinth', db.seismic?.panels?.[c.d], 1, ' (боковые)');
    } else if (c.plinth !== '0') {
      add('plinth', db.plinth?.corners?.[c.plinth]);
      add('plinth', db.plinth?.['panels_' + c.plinth]?.[c.w], 1, ' (передняя + задняя)');
      if (lineup.plinthSides) add('plinth', db.plinth?.['panels_' + c.plinth]?.[c.d], 1, ' (боковые)');
    }

    // ---------- Аксессуары ----------
    add('accessories', db.accessories?.eyebolts);
    if (c.interTransport && lineup.connectors) {
      add('accessories', db.inter_cabinet?.transport_brackets, lineup.connectors);
    }

    if (c.mode === 'pro') {
      if (c.h === 2000 && c.seismicAmp) {
        add('accessories', db.seismic?.amplifiers?.[c.d]);
      }
      if (c.cableEntry === 'brush') {
        add('accessories', db.cable_and_service?.brush?.[c.w]);
      } else if (c.cableEntry === 'gland') {
        add('accessories', db.cable_and_service?.gland_panel?.[c.w]);
        add('accessories', db.glands?.[c.glandType]);
      }
      if (c.cableTray) add('accessories', db.cable_and_service?.tray?.[c.h]);
      if (c.emcRail) {
        add('accessories', db.cable_and_service?.emc_rail?.[c.w]);
        add('accessories', db.cable_and_service?.emc_holder);
      }
      if (c.busbarRails) {
        add('accessories', db.busbar_support_rails?.[c.d] || db.busbar_support_rails?.rails?.[c.d]);
        add('accessories', db.busbar_support_rails?.holder);
      }
      if (c.peBus) add('accessories', '422611');
      if (c.groundPoint) add('accessories', '419874');
      if (c.docPocket === 'plastic') {
        add('accessories', db.cable_and_service?.pockets?.plastic);
      } else if (c.docPocket === 'metal') {
        add('accessories', getMetalPocket(db, c));
      }
      if (c.handle) add('accessories', db.cable_and_service?.handle);
      if (c.limiter) add('accessories', db.cable_and_service?.limiter);
      if (c.doorRails) add('accessories', db.cable_and_service?.door_rails?.[c.w]);
    }

    addSectioningItems(c, db, sections, add, warnings);

    ['base', 'mounting', 'plinth', 'accessories', 'sectioning', 'added'].forEach(section => {
      sections[section] = mergeIdentical(sections[section]);
    });

    return {
      sections: sections,
      warnings: warnings,
      errors: errors,
      meta: {
        effectiveWidth: effectiveWidth,
        fbDepth: c.fbDepth,
        external: external,
        capacity: capacity
      }
    };
  }

  function mergeIdentical(items) {
    const map = new Map();
    for (const item of items) {
      const key = item.art + '\u0000' + item.name;
      if (!map.has(key)) map.set(key, { art: item.art, name: item.name, qty: 0 });
      map.get(key).qty += item.qty;
    }
    return Array.from(map.values());
  }

  function getPartialPlatesForHeight(remainingH, width, db) {
    const plates = db?.partial_mounting_plates?.[width];
    if (!plates || remainingH < 150) return [];
    const available = Object.keys(plates).map(Number).sort((a, b) => b - a);
    const result = [];
    let rem = remainingH;
    for (const size of available) {
      while (rem >= size) {
        result.push({ art: plates[size], qty: 1 });
        rem -= size;
      }
    }
    return result;
  }

  function getFbSidePanel(height, fbDepth) {
    const depth = fbDepth === 600 ? 600 : 400;
    if (height <= 400) return FB_SIDE_PANELS[height]?.[depth] || FB_SIDE_PANELS[height]?.[400];
    return RELAY_SIDE_PANELS[height]?.[depth] || RELAY_SIDE_PANELS[height]?.[600];
  }

  function getGuard(db, kind, width, depth) {
    const map = db?.internal_mounting?.fb_guards?.[kind];
    if (!map) return null;
    return map?.[width]?.[depth] || map?.[width]?.[400] || null;
  }

  function getMetalPocket(db, c) {
    const map = db?.cable_and_service?.pockets?.metal;
    if (!map) return null;
    if (c.w === 800) {
      return c.doorType === 'double' ? '419768' : '419771';
    }
    return map?.[c.w] || null;
  }

  function mergeBomItems(target, items) {
    const map = new Map();
    for (const item of target) {
      if (!map.has(item.art)) map.set(item.art, { art: item.art, name: item.name, qty: item.qty });
      else map.get(item.art).qty += item.qty;
    }
    for (const item of items) {
      if (!map.has(item.art)) map.set(item.art, { art: item.art, name: item.name, qty: 0 });
      map.get(item.art).qty += item.qty;
    }
    target.length = 0;
    target.push(...map.values());
    return target;
  }

  return {
    buildBom: buildBom,
    validateConfig: getConfigErrors,
    getTierCapacity: getTierCapacity,
    getEffectiveWidth: getEffectiveWidth,
    defaultFbDepth: defaultFbDepth,
    normalizeConfig: normalizeConfig,
    mergeBomItems: mergeBomItems
  };
});
