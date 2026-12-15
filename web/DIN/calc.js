// Чистый расчёт подбора DIN-щита.
// Модуль не читает DOM: вход — вопросник/количество аппаратов + data.json,
// выход — корпус (или multi OptiBox PRO), спецификация и предупреждения.
// Используется браузером (window.DinCalc) и node-тестами (module.exports).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DinCalc = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function roundUp(value) {
    // Excel ROUNDUP(...,0) без плавающей погрешности вроде 30.000000000000004.
    return Math.ceil(Number(Number(value).toFixed(9)));
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function num(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function nonNegative(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function collectFamilyOrder(tree, families) {
    const order = [];
    const seen = new Set();
    function walk(node) {
      if (!node) return;
      if (Array.isArray(node.children) && node.children.length) {
        node.children.forEach(walk);
        return;
      }
      if (node.id && families[node.id] && !seen.has(node.id)) {
        seen.add(node.id);
        order.push(node.id);
      }
    }
    (tree || []).forEach(walk);
    for (const id of Object.keys(families || {})) {
      if (!seen.has(id)) order.push(id);
    }
    return order;
  }

  function findTreeNode(tree, id) {
    let found = null;
    function walk(node) {
      if (!node || found) return;
      if (node.id === id) {
        found = node;
        return;
      }
      (node.children || []).forEach(walk);
    }
    (tree || []).forEach(walk);
    return found;
  }

  function leafIdsUnder(node, families) {
    const result = [];
    function walk(current) {
      if (!current) return;
      if (Array.isArray(current.children) && current.children.length) {
        current.children.forEach(walk);
        return;
      }
      if (current.id && families[current.id]) result.push(current.id);
    }
    walk(node);
    return result;
  }

  function resolveAllowedFamilies(selection, data, familyOrder, families) {
    const tree = data.enclosureTree || [];
    if (families[selection]) return [selection];
    const node = findTreeNode(tree, selection);
    if (node) {
      const leaves = leafIdsUnder(node, families);
      if (leaves.length) return leaves;
    }
    return null;
  }

  function apparatusTotals(input, data, errors) {
    const list = data.apparatus || [];
    const byId = new Map(list.map(a => [a.id, a]));
    const raw = input.apparatus;
    const counts = new Map();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || !item.id) continue;
        counts.set(item.id, (counts.get(item.id) || 0) + nonNegative(item.qty));
      }
    } else if (raw && typeof raw === 'object') {
      for (const [id, qty] of Object.entries(raw)) {
        counts.set(id, nonNegative(qty));
      }
    }

    const overrides = input && input.moduleOverrides && typeof input.moduleOverrides === 'object'
      ? input.moduleOverrides
      : {};
    let modules = 0;
    let nSlots = 0;
    let peSlots = 0;
    const byIdModules = new Map();
    for (const [id, qty] of counts) {
      const app = byId.get(id);
      if (!app) {
        errors.push({ code: 'unknown_apparatus', message: `Неизвестный аппарат: ${id}` });
        continue;
      }
      if (!Number.isFinite(Number(qty)) || Number(qty) < 0) {
        errors.push({ code: 'bad_qty', message: `Некорректное количество для ${id}` });
        continue;
      }
      if (!qty) continue;
      const hasOverride = Object.prototype.hasOwnProperty.call(overrides, id);
      const overrideValue = hasOverride ? Number(overrides[id]) : NaN;
      const appModules = hasOverride && Number.isFinite(overrideValue) && overrideValue >= 0
        ? overrideValue
        : app.modules * qty;
      byIdModules.set(id, appModules);
      modules += appModules;
      nSlots += app.nSlots * qty;
      peSlots += app.peSlots * qty;
    }
    return { modules, nSlots, peSlots, byIdModules };
  }

  function selectCrossModule(data, nSlots, peSlots, inputCurrent) {
    let minFree = Infinity;
    const candidates = [];
    for (const entry of data.crossModules || []) {
      const freeN = entry.nSlots - nSlots;
      const freePe = entry.peSlots - peSlots;
      const currentOk = num(entry.current, 0) >= inputCurrent;
      if (freeN >= 0 && freePe >= 0 && currentOk) {
        const free = freeN + freePe;
        candidates.push({ entry, free });
        if (free < minFree) minFree = free;
      }
    }
    if (!candidates.length) return { entry: null, extraModules: 0, free: null };
    const chosen = candidates.find(c => c.free === minFree);
    if (!chosen) return { entry: null, extraModules: 0, free: null };
    return {
      entry: chosen.entry,
      extraModules: chosen.entry.modules * (data.rules?.crossModuleMultiplier ?? 2),
      free: chosen.free,
    };
  }

  function selectInsulatedBusbar(entries, polarity, totalSlots, inputCurrent) {
    let minFree = Infinity;
    const candidates = [];
    for (const entry of entries || []) {
      if (entry.polarity !== polarity) continue;
      const free = entry.ways - totalSlots;
      const currentOk = num(entry.current, 0) >= inputCurrent;
      if (free >= 0 && currentOk) {
        candidates.push({ entry, free });
        if (free < minFree) minFree = free;
      }
    }
    if (!candidates.length) return null;
    const chosen = candidates.find(c => c.free === minFree);
    return chosen ? chosen.entry : null;
  }

  function selectStandaloneBusbar(entries, polarity, totalSlots, inputCurrent, largeEnclosure) {
    let minFree = Infinity;
    const candidates = [];
    for (const entry of entries || []) {
      if (entry.polarity !== polarity) continue;
      const large = largeEnclosure || totalSlots > 24;
      const free = large
        ? ((entry.ways * 2) - totalSlots) - 2
        : entry.ways - totalSlots;
      const currentOk = num(entry.current, 0) >= inputCurrent;
      if (free >= 0 && currentOk) {
        candidates.push({ entry, free });
        if (free < minFree) minFree = free;
      }
    }
    if (!candidates.length) return null;
    const currentAllowed = entry => {
      const current = num(entry.current, 0);
      return current === inputCurrent || current === inputCurrent + 37;
    };
    const chosen = candidates.find(c => c.free === minFree && currentAllowed(c.entry));
    return chosen ? chosen.entry : null;
  }

  function maxRailLength(data, enclosure) {
    if (!enclosure) return 0;
    if (enclosure.line === 'shmp') return data.rules?.railLengthMm?.shmp ?? 2000;
    if (String(enclosure.name || '').includes('90 мод')) return data.rules?.railLengthMm?.twoDoor ?? 544;
    return data.rules?.railLengthMm?.default ?? 272;
  }

  function catalogName(data, article, fallback) {
    return (data.catalog && data.catalog[article]) || fallback || String(article || '');
  }

  function makeItem(data, role, group, article, name, qty) {
    const n = Number(qty);
    if (!article || !Number.isFinite(n) || n <= 0) return null;
    return {
      role,
      group,
      article: String(article),
      name: catalogName(data, article, name),
      qty: n,
    };
  }

  function pushItem(items, data, role, group, article, name, qty) {
    const item = makeItem(data, role, group, article, name, qty);
    if (item) items.push(item);
  }

  function calculate(input, data) {
    const raw = input || {};
    const errors = [];
    const warnings = [];

    if (!data || typeof data !== 'object') {
      return {
        errors: [{ code: 'no_data', message: 'Не переданы данные подбора' }],
        warnings: [],
        items: [],
        enclosure: null,
        multiBox: null,
      };
    }

    const defaults = data.defaults || {};
    const inputCurrent = raw.inputCurrent == null ? num(defaults.inputCurrent, 63) : Number(raw.inputCurrent);
    const reservePct = raw.reservePct == null ? num(defaults.reservePct, 20) : Number(raw.reservePct);
    const npMode = raw.npMode == null ? (defaults.npMode || 'bar_with_insulators') : String(raw.npMode);
    const requestedBranch = raw.enclosureBranch == null
      ? raw.enclosure
      : raw.enclosureBranch;
    const branchSelection = (requestedBranch == null || requestedBranch === '' || requestedBranch === 'auto')
      ? (defaults.enclosureBranch || 'shrn_ip41')
      : String(requestedBranch);

    const allowedCurrents = (data.inputCurrents || [63, 100, 125]).map(Number);
    if (!allowedCurrents.includes(inputCurrent)) {
      errors.push({ code: 'bad_input_current', message: `Недопустимый номинал ввода: ${inputCurrent}` });
    }
    if (!isFiniteNumber(reservePct) || reservePct < 0) {
      errors.push({ code: 'bad_reserve', message: 'Некорректный запас пространства' });
    }
    const modeIds = (data.npModes || []).map(m => m.id);
    if (modeIds.length && !modeIds.includes(npMode)) {
      errors.push({ code: 'bad_np_mode', message: `Неизвестный режим N/PE: ${npMode}` });
    }

    const families = data.enclosureFamilies || {};
    const familyOrder = collectFamilyOrder(data.enclosureTree, families);
    const allowedFamilyIds = resolveAllowedFamilies(branchSelection, data, familyOrder, families);
    if (!allowedFamilyIds) {
      errors.push({ code: 'bad_branch', message: `Неизвестная ветка корпуса: ${branchSelection}` });
    }

    const totals = apparatusTotals(raw, data, errors);
    const { modules, nSlots, peSlots, byIdModules } = totals;
    const h30 = (byIdModules.get('outgoing_3p') || 0) + (byIdModules.get('outgoing_1p') || 0);
    const twoPoleRowModules = (byIdModules.get('outgoing_2p') || 0) + (byIdModules.get('rcbo_rcd_2p') || 0);

    const crossChoice = selectCrossModule(data, nSlots, peSlots, inputCurrent);
    const baseRequired = modules > 0 ? roundUp(modules * (1 + Math.max(reservePct, 0) / 100)) : 0;
    const crossRequired = crossChoice.entry
      ? roundUp((modules + crossChoice.extraModules) * (1 + Math.max(reservePct, 0) / 100))
      : baseRequired;

    const emptyResult = {
      errors,
      warnings,
      input: { inputCurrent, reservePct, npMode, enclosureBranch: branchSelection },
      totals: {
        modules,
        nSlots,
        peSlots,
        h30,
        twoPoleRowModules,
        requiredModules: 0,
        widthMm: 0,
        widthMmWithoutReserve: modules * 18,
      },
      enclosure: null,
      multiBox: null,
      items: [],
      indicators: { crossModule: false, insulatedBusbar: false, standaloneBusbar: false },
    };

    if (errors.some(e => e.code === 'bad_branch')) return emptyResult;
    if (errors.length && modules <= 0) return emptyResult;
    if (modules <= 0) {
      errors.push({ code: 'no_apparatus', message: 'Не выбрано ни одного аппарата' });
      return emptyResult;
    }

    // Подбор одиночного корпуса. В режиме «Авто» для металла учитываем
    // кросс-модуль, для пластика — нет (как в Excel: A59=0 только для металла).
    const singleCandidates = [];
    for (const familyId of allowedFamilyIds || []) {
      const family = families[familyId];
      if (!family) continue;
      const isMetal = family.material === 'metal';
      const useCross = isMetal && npMode === 'cross_module' && !!crossChoice.entry;
      const required = useCross ? crossRequired : baseRequired;
      const enclosures = (family.enclosures || []).slice().sort((a, b) => a.capacity - b.capacity);
      for (const enc of enclosures) {
        if (enc.capacity >= required) {
          singleCandidates.push({ familyId, family, enclosure: enc, required, useCross });
          break;
        }
      }
    }

    let chosen = null;
    for (const candidate of singleCandidates) {
      if (
        !chosen ||
        candidate.enclosure.capacity < chosen.enclosure.capacity ||
        (candidate.enclosure.capacity === chosen.enclosure.capacity &&
          familyOrder.indexOf(candidate.familyId) < familyOrder.indexOf(chosen.familyId))
      ) {
        chosen = candidate;
      }
    }

    // Multi OptiBox PRO: только 60-ки, 2..4 корпуса, только если один
    // корпус не выбран, и либо выбранная ветка ведёт в PRO, либо это «Авто»
    // (в «Авто» multi-PRO предлагаем только когда одиночный корпус не влезает).
    let multiBox = null;
    if (!chosen) {
      const proLeafIds = allowedFamilyIds
        ? allowedFamilyIds.filter(id => families[id] && families[id].line === 'optibox_pro')
        : [];
      const proCapacity = data.rules?.optiboxProBoxCapacity ?? 60;
      const boxCount = roundUp(baseRequired / proCapacity);
      const maxBoxes = data.rules?.maxOptiboxProBoxes ?? 4;
      // Сюда мы попадаем только если одиночный корпус в допустимых ветках
      // не найден: в «Авто» multi-PRO предлагаем только когда single не влез.
      const allowMulti = proLeafIds.length > 0 && boxCount >= 2 && boxCount <= maxBoxes;
      if (allowMulti) {
        const familyId = proLeafIds[0];
        const family = families[familyId];
        const box = (family.enclosures || []).find(e => e.capacity === proCapacity) ||
          (family.enclosures || []).slice().sort((a, b) => b.capacity - a.capacity)[0];
        if (box) {
          const totalCapacity = box.capacity * boxCount;
          const connArticle = data.rules?.optiboxProConnectorArticle || '379844';
          multiBox = {
            type: 'optibox_pro_multi',
            familyId,
            line: family.line,
            lineLabel: family.lineLabel,
            ip: family.ip,
            mount: family.mount,
            door: family.door,
            material: family.material,
            article: box.article,
            name: catalogName(data, box.article, box.name),
            capacityPerBox: box.capacity,
            count: boxCount,
            totalCapacity,
            freeModules: totalCapacity - baseRequired,
            requiredModules: baseRequired,
            familyOptions: proLeafIds.slice(),
            connector: {
              article: connArticle,
              name: catalogName(data, connArticle, data.rules?.optiboxProConnectorName || ''),
              optional: true,
              minQty: 1,
              maxQty: data.rules?.optiboxProConnectorMaxQty ?? 3,
              suggestedQty: Math.min(data.rules?.optiboxProConnectorMaxQty ?? 3, boxCount - 1),
            },
            _box: box,
          };
        }
      }
    }

    const items = [];
    const indicators = { crossModule: false, insulatedBusbar: false, standaloneBusbar: false };

    if (!chosen && !multiBox) {
      warnings.push({
        code: 'no_enclosure',
        message: `Не помещается в модульный щит: нужно ${baseRequired} модулей`,
      });
      emptyResult.totals.requiredModules = baseRequired;
      emptyResult.totals.widthMm = baseRequired * 18;
      return emptyResult;
    }

    if (multiBox) {
      const box = multiBox._box;
      const n = multiBox.count;
      const required = multiBox.requiredModules;
      pushItem(items, data, 'enclosure', 'enclosure', box.article, box.name, n);
      if (box.busbar && box.busbar.article && box.busbar.qty > 0) {
        pushItem(items, data, 'busbar', 'busbar', box.busbar.article, box.busbar.name, box.busbar.qty * n);
      }
      if (box.blanks && box.blanks.article && box.blanks.qty > 0) {
        pushItem(items, data, 'blanks', 'busbar', box.blanks.article, box.blanks.name, box.blanks.qty * n);
      }
      if (twoPoleRowModules > (data.rules?.twoPoleRowThresholdModules ?? 28)) {
        const b = data.twoPoleBundle || {};
        pushItem(items, data, 'two_pole_busbar', 'busbar', b.busbar?.article, b.busbar?.name, b.busbar?.qty ?? 1);
        pushItem(items, data, 'two_pole_blanks', 'busbar', b.blanks?.article, b.blanks?.name, b.blanks?.qty ?? 2);
      }
      const resultMulti = {
        ...emptyResult,
        totals: {
          ...emptyResult.totals,
          requiredModules: required,
          widthMm: required * 18,
          widthMmWithoutReserve: modules * 18,
        },
        multiBox,
        items,
        indicators,
      };
      delete resultMulti.multiBox._box;
      return resultMulti;
    }

    // Одиночный корпус.
    const family = chosen.family;
    const enc = chosen.enclosure;
    const requiredModules = chosen.required;
    const isMetal = family.material === 'metal';
    const enclosureInfo = {
      familyId: chosen.familyId,
      line: family.line,
      lineLabel: family.lineLabel,
      ip: family.ip,
      mount: family.mount,
      door: family.door,
      material: family.material,
      label: family.label,
      article: enc.article,
      name: catalogName(data, enc.article, enc.name),
      capacity: enc.capacity,
      freeModules: enc.capacity - requiredModules,
    };

    pushItem(items, data, 'enclosure', 'enclosure', enc.article, enc.name, 1);

    // Соединительная шина и заглушки: как в Лист1 H11/K11, H12/K12.
    const smallThreshold = data.rules?.smallBusbarThresholdModules ?? 13;
    if (h30 >= 1) {
      if (h30 < smallThreshold) {
        const sb = data.smallBundle || {};
        pushItem(items, data, 'busbar', 'busbar', sb.busbar?.article, sb.busbar?.name, sb.busbar?.qty ?? 1);
        pushItem(items, data, 'blanks', 'busbar', sb.blanks?.article, sb.blanks?.name, sb.blanks?.qty ?? 2);
      } else {
        const busbar = enc.busbar || {};
        const blanks = enc.blanks || {};
        // Короткая шина 0,22 м (350571/350569) — максимум 12 полюсов,
        // длинная 1 м — 55 модулей (по каталогу PIN/FORK: 54/56 подкл.
        // устройств, в книге используется порог 55).
        const isShortBar = busbar.article === '350571' || busbar.article === '350569' ||
          /0[.,]22\s*м/.test(String(busbar.name || ''));
        const perBar = isShortBar
          ? (data.rules?.shortBusbarModuleCapacity ?? 12)
          : (data.rules?.busbarModulesPerBar ?? 55);
        const barQty = roundUp(h30 / perBar);
        pushItem(items, data, 'busbar', 'busbar', busbar.article, busbar.name, barQty);
        pushItem(items, data, 'blanks', 'busbar', blanks.article, blanks.name, blanks.qty);
      }
    }

    // Доп. шина/заглушка для ряда 2Р (Лист1 H15/H16).
    if (twoPoleRowModules > (data.rules?.twoPoleRowThresholdModules ?? 28)) {
      const b = data.twoPoleBundle || {};
      pushItem(items, data, 'two_pole_busbar', 'busbar', b.busbar?.article, b.busbar?.name, b.busbar?.qty ?? 1);
      pushItem(items, data, 'two_pole_blanks', 'busbar', b.blanks?.article, b.blanks?.name, b.blanks?.qty ?? 2);
    }

    // DIN-рейка для ЩМП (Лист1 H17/K17).
    if (family.line === 'shmp') {
      const widthWithReserve = requiredModules * 18;
      const rails = data.dinRails || {};
      const railKey = widthWithReserve < 300 ? '300' : '1000';
      const rail = rails[railKey];
      if (rail) {
        const railQty = roundUp(widthWithReserve / 1000);
        pushItem(items, data, 'din_rail', 'busbar', rail.article, rail.name, railQty);
      }
    }

    // N/PE-шины и кросс-модуль — только для металлических корпусов (A59=0).
    let selectedNpe = null;
    if (isMetal) {
      const railMax = maxRailLength(data, enclosureInfo);
      const insN = selectInsulatedBusbar(data.insulatedBusbars, 'N', nSlots, inputCurrent);
      const insPe = selectInsulatedBusbar(data.insulatedBusbars, 'PE', peSlots, inputCurrent);
      const insLen = (insN?.lengthMm || 0) + (insPe?.lengthMm || 0);
      const insValid = !!insN && !!insPe && insLen < railMax;

      const largeName = /90\s+мод/.test(enc.name || '');
      const standN = selectStandaloneBusbar(data.standaloneBusbars, 'N', nSlots, inputCurrent, largeName);
      const standPe = selectStandaloneBusbar(data.standaloneBusbars, 'PE', peSlots, inputCurrent, largeName);
      const standLen = (standN?.lengthMm || 0) + (standPe?.lengthMm || 0);
      const standValid = !!standN && !!standPe && standLen < railMax;

      indicators.crossModule = !!crossChoice.entry;
      indicators.insulatedBusbar = insValid;
      indicators.standaloneBusbar = standValid;

      const qtyN = ((nSlots > 15 && peSlots > 28) || peSlots > 41 ||
        enc.article === '367456' || enc.article === '367464' || nSlots > 24) ? 2 : 1;
      const qtyPe = ((nSlots > 15 && peSlots > 28) || peSlots > 41 ||
        enc.article === '367456' || enc.article === '367464' || peSlots > 24) ? 2 : 1;

      if (npMode === 'cross_module') {
        if (crossChoice.entry) {
          selectedNpe = { kind: 'cross_module', entry: crossChoice.entry };
          pushItem(items, data, 'cross_module', 'npe', crossChoice.entry.article, crossChoice.entry.name, qtyN);
        } else {
          warnings.push({
            code: 'no_npe',
            message: 'Недостаточно слотов N/PE или места в щите',
          });
        }
      } else if (npMode === 'insulated_busbar') {
        if (insValid) {
          selectedNpe = { kind: 'insulated', n: insN, pe: insPe, lengthMm: insLen };
          pushItem(items, data, 'n_busbar', 'npe', insN.article, insN.name, qtyN);
          pushItem(items, data, 'pe_busbar', 'npe', insPe.article, insPe.name, qtyPe);
        } else {
          warnings.push({
            code: 'no_npe',
            message: 'Недостаточно слотов N/PE или места в щите',
          });
        }
      } else if (npMode === 'bar_with_insulators') {
        if (standValid) {
          selectedNpe = { kind: 'standalone', n: standN, pe: standPe, lengthMm: standLen };
          pushItem(items, data, 'n_busbar', 'npe', standN.article, standN.name, qtyN);
          pushItem(items, data, 'pe_busbar', 'npe', standPe.article, standPe.name, qtyPe);
        } else {
          warnings.push({
            code: 'no_npe',
            message: 'Недостаточно слотов N/PE или места в щите',
          });
        }
      }
    }

    const result = {
      ...emptyResult,
      totals: {
        ...emptyResult.totals,
        requiredModules,
        widthMm: requiredModules * 18,
        widthMmWithoutReserve: modules * 18,
      },
      enclosure: enclosureInfo,
      multiBox: null,
      items,
      indicators,
      npe: selectedNpe ? {
        kind: selectedNpe.kind,
        lengthMm: selectedNpe.lengthMm ?? null,
      } : null,
    };
    return result;
  }

  return { calculate };
});
