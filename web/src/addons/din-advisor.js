/* addons/din-advisor.js — QoL-подбор DIN-щита внутри COPY.
 * Лениво грузит web/DIN/{data,modular_catalog,prices}.json и использует
 * window.DinCalc / window.DinFormat. Обычный COPY работает без этого модуля.
 */
(function () {
  const GROUP_LABELS = {
    input: 'Ввод',
    outgoing: 'Отходящие линии',
    protection: 'Защита',
    vm125: 'ВМ125 / ВА47-100',
    mk100: 'MK-100',
    other: 'Прочее',
  };

  const state = {
    open: false,
    loading: null,
    loaded: false,
    loadError: '',
    data: null,
    modular: null,
    prices: {},
    input: {
      inputCurrent: 63,
      reservePct: 20,
      npMode: 'bar_with_insulators',
      branch: 'shrn_ip41',
    },
    assignments: new Map(),
    connectorChecked: false,
    connectorQty: 1,
    shieldAdded: false,
    openTreeGroups: new Set(),
    ctx: null,
  };

  let mount = null;
  let toggleBtn = null;
  let bound = false;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function appVersion() {
    return document.documentElement.getAttribute('data-app-version') || '';
  }

  async function fetchJson(url) {
    const resp = await fetch(url, { cache: 'force-cache' });
    if (!resp.ok) throw new Error(`${url}: HTTP ${resp.status}`);
    return resp.json();
  }

  function syncButton() {
    if (!toggleBtn) return;
    toggleBtn.classList.toggle('is-active', state.open);
    toggleBtn.textContent = state.open ? 'Скрыть подбор' : 'Подобрать щит';
    toggleBtn.setAttribute('aria-expanded', String(state.open));
  }

  function canonicalName(article, fallback) {
    const row = state.prices && state.prices[article];
    if (row && row.name) return row.name;
    return (state.data && state.data.catalog && state.data.catalog[article]) || fallback || String(article || '');
  }

  function apparatusById() {
    const map = new Map();
    for (const a of (state.data && state.data.apparatus) || []) map.set(a.id, a);
    return map;
  }

  function defaultAssignment(item) {
    const mod = state.modular && state.modular.articles ? state.modular.articles[item.sku] : null;
    return mod && mod.category ? mod.category : '';
  }

  function effectiveCategory(item, appById) {
    let category;
    if (state.assignments.has(item.key)) category = state.assignments.get(item.key) || '';
    else category = defaultAssignment(item);
    return category && appById.has(category) ? category : '';
  }

  function buildGeneratedItems(result) {
    const items = [];
    for (const it of (result && result.items) || []) {
      items.push({
        role: it.role,
        group: it.group,
        article: it.article,
        sku: it.article,
        name: canonicalName(it.article, it.name),
        qty: it.qty,
      });
    }
    if (result && result.multiBox && state.connectorChecked) {
      const c = result.multiBox.connector;
      const qty = Math.max(c.minQty, Math.min(c.maxQty, parseInt(state.connectorQty, 10) || 1));
      items.push({
        role: 'connector',
        group: 'accessories',
        article: c.article,
        sku: c.article,
        name: canonicalName(c.article, c.name),
        qty,
      });
    }
    return items;
  }

  function buildHint(classify, result) {
    const separate = classify.filter(c => !c.category);
    const parts = [];
    if (separate.length) {
      const names = separate.slice(0, 3).map(c => `${c.item.name} (${c.item.sku})`).join(', ');
      const tail = separate.length > 3 ? ` и ещё ${separate.length - 3}` : '';
      parts.push(`Отдельно (не входит в щит): ${names}${tail}`);
    }
    if (result && result.multiBox) {
      parts.push(`${result.multiBox.count} × OptiBox PRO 60 модулей`);
    }
    if (result && result.warnings && result.warnings.some(w => w.code === 'no_enclosure')) {
      parts.push('Щит не подобран: сборка не помещается');
    }
    return parts.join(' · ');
  }

  function computeContext() {
    const items = window.CopyMode ? window.CopyMode.getItems() : [];
    const manual = items.filter(i => i.source !== 'shield');
    const appById = apparatusById();
    const classify = [];

    for (const item of manual) {
      const mod = state.modular && state.modular.articles ? state.modular.articles[item.sku] : null;
      const category = effectiveCategory(item, appById);
      classify.push({ item, mod, category });
    }

    if (window.CopyMode && typeof window.CopyMode.setStatuses === 'function') {
      const statuses = {};
      for (const c of classify) statuses[c.item.key] = c.category ? 'in' : 'separate';
      window.CopyMode.setStatuses(statuses);
    }

    if (!manual.length) {
      if (state.shieldAdded && window.CopyMode) {
        window.CopyMode.replaceShieldItems([], { emit: false });
        state.shieldAdded = false;
      }
      if (window.CopyMode) window.CopyMode.setCopyHint('');
      return { items, manual, classify, counts: {}, result: null, generated: [], separate: [] };
    }

    const counts = {};
    for (const c of classify) {
      if (!c.category) continue;
      counts[c.category] = (counts[c.category] || 0) + c.item.qty;
    }

    let result = null;
    if (window.DinCalc && typeof window.DinCalc.calculate === 'function') {
      result = window.DinCalc.calculate({
        apparatus: counts,
        inputCurrent: state.input.inputCurrent,
        reservePct: state.input.reservePct,
        npMode: state.input.npMode,
        enclosureBranch: state.input.branch,
      }, state.data);
    }

    const generated = buildGeneratedItems(result);
    if (state.shieldAdded && window.CopyMode) {
      if (generated.length) {
        window.CopyMode.replaceShieldItems(generated, { emit: false });
      } else {
        window.CopyMode.replaceShieldItems([], { emit: false });
        state.shieldAdded = false;
      }
    }
    if (window.CopyMode) window.CopyMode.setCopyHint(buildHint(classify, result));

    return {
      items,
      manual,
      classify,
      counts,
      result,
      generated,
      separate: classify.filter(c => !c.category),
    };
  }

  function refresh(opts) {
    if (!state.data) {
      if (state.open) render();
      return;
    }
    state.ctx = computeContext();
    if (state.open && !(opts && opts.renderUi === false)) render();
  }

  function treeRoots() {
    return ((state.data && state.data.enclosureTree) || []).filter(n => n && n.id !== 'auto');
  }

  function leavesUnder(node) {
    const out = [];
    const walk = n => {
      if (!n) return;
      if (Array.isArray(n.children) && n.children.length) n.children.forEach(walk);
      else if (n.id) out.push(n);
    };
    walk(node);
    return out;
  }

  function findTreePath(node, leafId, trail) {
    if (!node) return null;
    const path = [...(trail || []), node];
    if (Array.isArray(node.children) && node.children.length) {
      for (const child of node.children) {
        const found = findTreePath(child, leafId, path);
        if (found) return found;
      }
      return null;
    }
    return node.id === leafId ? path : null;
  }

  function findTreeNode(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const child of node.children || []) {
      const found = findTreeNode(child, id);
      if (found) return found;
    }
    return null;
  }

  function renderTreePills() {
    const roots = treeRoots();
    if (!roots.length) return '';
    const branch = state.input.branch;
    let activeRoot = roots.find(r => findTreePath(r, branch)) || roots[0];
    const path = findTreePath(activeRoot, branch) || [activeRoot];
    const top = `<div class="din-tree-top">${roots.map(root => (
      `<button type="button" class="din-tree-pill din-tree-pill--group${root === activeRoot ? ' is-active' : ''}" data-tree-root="${esc(root.id)}">${esc(root.label)}</button>`
    )).join('')}</div>`;
    const children = activeRoot.children || [];
    const nested = children.some(c => Array.isArray(c.children) && c.children.length);
    let sub = '';
    if (nested) {
      const activeBranchNode = path[1] && children.includes(path[1]) ? path[1] : children[0];
      const mountBtns = children.map(child => (
        `<button type="button" class="din-tree-pill din-tree-pill--leaf${child === activeBranchNode ? ' is-selected' : ''}" data-tree-branch="${esc(child.id)}">${esc(child.label)}</button>`
      )).join('');
      const leafBtns = leavesUnder(activeBranchNode).map(leaf => (
        `<button type="button" class="din-tree-pill din-tree-pill--leaf${branch === leaf.id ? ' is-selected' : ''}" data-tree-leaf="${esc(leaf.id)}">${esc(leaf.label)}</button>`
      )).join('');
      sub = `<div class="din-tree-sub"><span class="din-tree-sub-label">Монтаж</span>${mountBtns}<span class="din-tree-sub-label">Дверца</span>${leafBtns}</div>`;
    } else if (children.length > 1) {
      const leafBtns = children.map(leaf => (
        `<button type="button" class="din-tree-pill din-tree-pill--leaf${branch === leaf.id ? ' is-selected' : ''}" data-tree-leaf="${esc(leaf.id)}">${esc(leaf.label)}</button>`
      )).join('');
      const label = activeRoot.id === 'shrn' || activeRoot.id === 'shmp' ? 'IP' : 'Исполнение';
      sub = `<div class="din-tree-sub"><span class="din-tree-sub-label">${esc(label)}</span>${leafBtns}</div>`;
    }
    return top + sub;
  }

  function renderCategorySelect(item, category, appById) {
    const groups = new Map();
    for (const app of (state.data && state.data.apparatus) || []) {
      const g = app.group || 'other';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(app);
    }
    let options = `<option value=""${category ? '' : ' selected'}>Не учитывать (отдельно)</option>`;
    for (const [group, list] of groups) {
      options += `<optgroup label="${esc(GROUP_LABELS[group] || group)}">`;
      for (const app of list) {
        const sel = category === app.id ? ' selected' : '';
        options += `<option value="${esc(app.id)}"${sel}>${esc(app.label)}</option>`;
      }
      options += '</optgroup>';
    }
    const mod = state.modular && state.modular.articles ? state.modular.articles[item.sku] : null;
    let meta = '';
    if (mod) {
      const parts = [];
      if (mod.kind) parts.push(mod.kind);
      if (mod.poles != null) parts.push(`${mod.poles}P`);
      if (mod.modules != null) parts.push(`${mod.modules} мод.`);
      meta = `<div class="din-classify-meta">${esc(parts.join(' · '))}</div>`;
    } else {
      meta = '<div class="din-classify-meta din-classify-meta--unknown">Не распознано по характеристикам — выберите категорию вручную</div>';
    }
    return `
      <div class="din-classify-row" data-key="${esc(item.key)}">
        <div class="din-classify-main">
          <div class="din-classify-name">${esc(item.name)}</div>
          <div class="din-classify-sub">
            <span class="din-classify-art">${esc(item.sku)}</span>
            <span class="din-classify-qty">× ${esc(item.qty)}</span>
          </div>
          ${meta}
        </div>
        <select class="din-category-select" data-key="${esc(item.key)}" aria-label="Категория для ${esc(item.name)}">
          ${options}
        </select>
      </div>`;
  }

  function renderContext(ctx) {
    const { classify, manual, result, generated, separate, items } = ctx;
    const appById = apparatusById();
    const parts = [];
    const totalQty = items.reduce((s, i) => s + (Number(i.qty) || 1), 0);

    parts.push('<div class="din-advisor">');

    // Верхняя сводка
    parts.push('<div class="din-advisor__head">');
    parts.push('<div class="din-advisor__title">Подбор DIN-щита</div>');
    if (result && result.totals) {
      parts.push(`<div class="din-advisor__totals">
        <span>Модулей: <b>${esc(result.totals.modules)}</b></span>
        <span>С запасом: <b>${esc(result.totals.requiredModules)}</b></span>
        <span>N/PE: <b>${esc(result.totals.nSlots)}/${esc(result.totals.peSlots)}</b></span>
      </div>`);
    }
    parts.push('</div>');

    // Классификация
    parts.push('<section class="din-section din-classify">');
    parts.push('<div class="din-section__title">Что учитываем в щите</div>');
    parts.push('<div class="din-section__hint">Тип, полюса и модули определены по характеристикам. Можно поправить категорию или выбрать «Не учитывать».</div>');
    if (classify.length) {
      parts.push('<div class="din-classify-list">');
      for (const c of classify) parts.push(renderCategorySelect(c.item, c.category, appById));
      parts.push('</div>');
    } else {
      parts.push('<div class="din-empty">Выберите аппараты в результатах поиска — они появятся здесь.</div>');
    }
    parts.push('</section>');

    // Параметры и дерево корпусов
    parts.push('<section class="din-section din-params">');
    parts.push('<div class="din-section__title">Параметры подбора</div>');
    const currents = (state.data.inputCurrents || [63, 100, 125]);
    let curOpts = '';
    for (const c of currents) {
      curOpts += `<option value="${esc(c)}"${Number(state.input.inputCurrent) === Number(c) ? ' selected' : ''}>${esc(c)} А</option>`;
    }
    let modeOpts = '';
    for (const m of (state.data.npModes || [])) {
      modeOpts += `<option value="${esc(m.id)}"${state.input.npMode === m.id ? ' selected' : ''}>${esc(m.label)}</option>`;
    }
    parts.push(`<div class="din-params-grid">
      <label class="din-field">
        <span>Номинал ввода</span>
        <select data-din-field="inputCurrent">${curOpts}</select>
      </label>
      <label class="din-field">
        <span>Запас пространства, %</span>
        <input type="number" data-din-field="reservePct" min="0" max="100" step="1" value="${esc(state.input.reservePct)}">
      </label>
      <label class="din-field din-field--wide">
        <span>Система N/PE</span>
        <select data-din-field="npMode">${modeOpts}</select>
      </label>
    </div>`);

    parts.push('<div class="din-tree-block">');
    parts.push('<div class="din-field__label">Тип корпуса</div>');
    parts.push(`<div class="din-tree din-tree--compact">${renderTreePills()}</div></div>`);
    parts.push('</section>');

    // Результат
    parts.push('<section class="din-section din-result">');
    parts.push('<div class="din-section__title">Результат</div>');

    if (result && result.errors && result.errors.length) {
      parts.push(`<div class="din-alert din-alert--error">${esc(result.errors.map(e => e.message).join('; '))}</div>`);
    }
    if (result && result.warnings && result.warnings.length) {
      for (const w of result.warnings) {
        parts.push(`<div class="din-alert din-alert--warning">${esc(w.message)}</div>`);
      }
    }

    const enc = result && result.enclosure;
    const multi = result && result.multiBox;

    if (enc) {
      parts.push(`<div class="din-card din-card--enclosure">
        <div class="din-card__head">
          <span class="din-card__kicker">${esc(enc.lineLabel || enc.line || '')}${enc.ip ? ' · ' + esc(enc.ip) : ''}</span>
          <span class="din-card__badge">${esc(enc.capacity)} мод.</span>
        </div>
        <div class="din-card__name">${esc(enc.name)}</div>
        <div class="din-card__art">Артикул: <b>${esc(enc.article)}</b></div>
        <div class="din-card__stats">
          <span>Занято: <b>${esc(result.totals.requiredModules)}</b> из ${esc(enc.capacity)}</span>
          <span>Свободно: <b>${esc(enc.freeModules)}</b></span>
        </div>
      </div>`);
    } else if (multi) {
      const c = multi.connector;
      const qtyOpts = [];
      for (let q = c.minQty; q <= c.maxQty; q += 1) {
        qtyOpts.push(`<option value="${q}"${Number(state.connectorQty) === q ? ' selected' : ''}>${q} шт.</option>`);
      }
      parts.push(`<div class="din-card din-card--multi">
        <div class="din-card__head">
          <span class="din-card__kicker">OptiBox PRO · ${esc(multi.mount || '')} · ${esc(multi.ip || '')}</span>
          <span class="din-card__badge">${esc(multi.count)} × ${esc(multi.capacityPerBox)} мод.</span>
        </div>
        <div class="din-card__name">${esc(multi.count)} × ${esc(multi.name)}</div>
        <div class="din-card__art">Артикул: <b>${esc(multi.article)}</b></div>
        <div class="din-card__stats">
          <span>Занято: <b>${esc(multi.requiredModules)}</b> из ${esc(multi.totalCapacity)}</span>
          <span>Свободно: <b>${esc(multi.freeModules)}</b></span>
        </div>
        <div class="din-card__note">Корпуса стыкуются по горизонтали и вертикали.</div>
        <div class="din-connector">
          <label class="din-connector__check">
            <input type="checkbox" class="din-choice" id="dinConnectorChk"${state.connectorChecked ? ' checked' : ''}>
            <span>Добавить: ${esc(canonicalName(c.article, c.name))} (${esc(c.article)})</span>
          </label>
          <select id="dinConnectorQty" aria-label="Количество коннекторов"${state.connectorChecked ? '' : ' disabled'}>
            ${qtyOpts.join('')}
          </select>
        </div>
      </div>`);
    } else if (!(result && result.errors && result.errors.length)) {
      parts.push('<div class="din-alert din-alert--warning">Оболочка не подобрана: сборка не помещается в модульный щит.</div>');
    }

    if (result && result.indicators) {
      const chips = [];
      if (result.indicators.crossModule) chips.push('кросс-модуль');
      if (result.indicators.insulatedBusbar) chips.push('шина в изоляции');
      if (result.indicators.standaloneBusbar) chips.push('шина с изоляторами');
      if (chips.length) {
        parts.push(`<div class="din-chips">${chips.map(c => `<span class="din-chip">${esc(c)}</span>`).join('')}</div>`);
      }
    }

    if (generated.length) {
      parts.push('<div class="din-bom-block">');
      parts.push('<div class="din-bom-title">Комплектация щита</div>');
      parts.push('<div class="din-bom-list">');
      for (const it of generated) {
        parts.push(`<div class="din-bom-row">
          <span class="din-bom-name">${esc(it.name)}</span>
          <span class="din-bom-art">${esc(it.article)}</span>
          <span class="din-bom-qty">× ${esc(it.qty)}</span>
        </div>`);
      }
      parts.push('</div>');
      parts.push('<div class="din-bom-actions">');
      parts.push('<button type="button" id="dinCopyBtn" class="btn din-copy-btn">Скопировать</button>');
      parts.push(`<button type="button" id="dinAddBtn" class="btn din-add-btn">${state.shieldAdded ? 'Обновить в выборе' : 'Добавить в выбор'}</button>`);
      parts.push('</div>');
      parts.push('</div>');
    }

    if (separate.length) {
      parts.push('<div class="din-separate-block">');
      parts.push('<div class="din-bom-title">Отдельно (не входит в щит)</div>');
      parts.push('<div class="din-separate-list">');
      for (const c of separate) {
        parts.push(`<div class="din-bom-row din-bom-row--separate">
          <span class="din-bom-name">${esc(c.item.name)}</span>
          <span class="din-bom-art">${esc(c.item.sku)}</span>
          <span class="din-bom-qty">× ${esc(c.item.qty)}</span>
        </div>`);
      }
      parts.push('</div></div>');
    }

    if (state.shieldAdded && generated.length) {
      parts.push(`<div class="din-added-note">Позиции добавлены в «Выбрано» — их можно поправить или снять перед копированием.</div>`);
    }
    parts.push('</section>');
    parts.push('</div>');

    return parts.join('');
  }

  function render() {
    if (!mount) return;
    if (!state.open) {
      mount.hidden = true;
      mount.innerHTML = '';
      return;
    }
    mount.hidden = false;

    if (state.loadError) {
      mount.innerHTML = `<div class="din-advisor din-advisor--error">
        <div class="din-alert din-alert--error">Не удалось загрузить данные подбора: ${esc(state.loadError)}</div>
        <button type="button" id="dinRetryBtn" class="btn">Повторить</button>
      </div>`;
      return;
    }
    if (!state.loaded || (state.loading && !state.data)) {
      mount.innerHTML = '<div class="din-advisor din-advisor--loading"><div class="din-loading">Загружаем данные подбора…</div></div>';
      return;
    }

    const ctx = state.ctx || computeContext();
    state.ctx = ctx;
    mount.innerHTML = renderContext(ctx);
  }

  async function ensureLoaded() {
    if (state.loaded) return;
    if (state.loading) return state.loading;
    state.loadError = '';
    // Отдельная версия ассетов DIN, чтобы не зависеть от кеша app-version.
    const q = '?v=4';
    state.loading = (async () => {
      const [data, modular, prices] = await Promise.all([
        fetchJson(`DIN/data.json${q}`),
        fetchJson(`DIN/modular_catalog.json${q}`),
        fetchJson(`DIN/prices.json${q}`),
      ]);
      state.data = data;
      state.modular = modular;
      state.prices = prices || {};
      state.input.inputCurrent = data.defaults?.inputCurrent ?? 63;
      state.input.reservePct = data.defaults?.reservePct ?? 20;
      state.input.npMode = data.defaults?.npMode || 'bar_with_insulators';
      state.input.branch = data.defaults?.enclosureBranch || 'shrn_ip41';
      state.loaded = true;
      state.loading = null;
    })().catch(err => {
      state.loadError = err && err.message ? err.message : String(err);
      state.loading = null;
      throw err;
    });
    try {
      await state.loading;
    } catch (_) {
      // ошибка уже сохранена в state.loadError
    }
  }

  function onToggleClick() {
    if (!window.CopyMode || !window.CopyMode.isOn()) return;
    window.CopyMode.expand();
    if (!state.open) {
      state.open = true;
      syncButton();
      render();
      if (!state.loaded) {
        ensureLoaded().then(() => {
          if (state.open) {
            if (state.loaded) state.ctx = computeContext();
            render();
          }
        });
      } else {
        state.ctx = computeContext();
        render();
      }
    } else {
      state.open = false;
      syncButton();
      render();
    }
  }

  function onMountChange(e) {
    const target = e.target;
    if (!target) return;
    if (target.name === 'din-branch' && target.type === 'radio') {
      state.input.branch = target.value || (state.data?.defaults?.enclosureBranch || 'shrn_ip41');
      refresh();
      return;
    }
    if (target.matches && target.matches('[data-din-field]')) {
      const field = target.getAttribute('data-din-field');
      if (field === 'inputCurrent') state.input.inputCurrent = Number(target.value);
      else if (field === 'reservePct') {
        const n = Number(target.value);
        state.input.reservePct = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 20;
      } else if (field === 'npMode') state.input.npMode = target.value;
      refresh();
      return;
    }
    if (target.matches && target.matches('.din-category-select')) {
      const key = target.getAttribute('data-key');
      if (key) state.assignments.set(key, target.value || '');
      refresh();
      return;
    }
    if (target.id === 'dinConnectorChk') {
      state.connectorChecked = !!target.checked;
      refresh();
      return;
    }
    if (target.id === 'dinConnectorQty') {
      state.connectorQty = parseInt(target.value, 10) || 1;
      refresh();
    }
  }

  function onMountClick(e) {
    const target = e.target;
    if (!target || !target.closest) return;
    const rootBtn = target.closest('[data-tree-root]');
    if (rootBtn) {
      const root = treeRoots().find(r => r.id === rootBtn.getAttribute('data-tree-root'));
      if (root) {
        const leaves = leavesUnder(root);
        if (leaves.length && !leaves.some(l => l.id === state.input.branch)) {
          state.input.branch = leaves[0].id;
        }
        refresh();
      }
      return;
    }
    const branchBtn = target.closest('[data-tree-branch]');
    if (branchBtn) {
      const root = treeRoots().find(r => findTreePath(r, state.input.branch)) || treeRoots()[0];
      const node = findTreeNode(root, branchBtn.getAttribute('data-tree-branch'));
      if (node) {
        const leaves = leavesUnder(node);
        const opaque = String(state.input.branch || '').endsWith('_opaque');
        const leaf = leaves.find(l => opaque ? l.id.endsWith('_opaque') : l.id.endsWith('_transparent')) || leaves[0];
        if (leaf) state.input.branch = leaf.id;
        refresh();
      }
      return;
    }
    const leafBtn = target.closest('[data-tree-leaf]');
    if (leafBtn) {
      state.input.branch = leafBtn.getAttribute('data-tree-leaf') || state.input.branch;
      refresh();
      return;
    }
    if (target.closest('#dinCopyBtn')) {
      const items = state.ctx && state.ctx.generated ? state.ctx.generated : [];
      if (items.length && window.CopyMode && typeof window.CopyMode.copyWithShield === 'function') {
        window.CopyMode.copyWithShield(items);
      }
      return;
    }
    if (target.closest('#dinAddBtn')) {
      state.shieldAdded = true;
      refresh();
      return;
    }
    if (target.closest('#dinRetryBtn')) {
      state.loadError = '';
      render();
      ensureLoaded().then(() => {
        if (state.open) {
          if (state.loaded) state.ctx = computeContext();
          render();
        }
      });
    }
  }

  function onCopyChanged(e) {
    const reason = e && e.detail ? e.detail.reason : '';
    if (reason === 'off') {
      state.open = false;
      state.assignments.clear();
      state.shieldAdded = false;
      state.connectorChecked = false;
      state.connectorQty = 1;
      state.openTreeGroups.clear();
      state.input.branch = state.data?.defaults?.enclosureBranch || 'shrn_ip41';
      state.ctx = null;
      syncButton();
      render();
      if (window.CopyMode) window.CopyMode.setCopyHint('');
      return;
    }
    if (reason === 'clear') {
      state.assignments.clear();
      state.shieldAdded = false;
      state.connectorChecked = false;
      state.connectorQty = 1;
      state.openTreeGroups.clear();
      state.input.branch = state.data?.defaults?.enclosureBranch || 'shrn_ip41';
      if (state.loaded) refresh({ renderUi: state.open });
      else if (state.open) render();
      return;
    }
    if (reason === 'shield-items') return;
    if (!state.loaded) return;
    if (state.open) {
      refresh();
    } else {
      // Подсказка/статусы в COPY обновляются и при закрытой панели.
      refresh({ renderUi: false });
    }
  }

  function bind() {
    if (bound) return;
    mount = document.getElementById('dinAdvisorMount');
    toggleBtn = document.getElementById('copyDIN');
    if (!mount || !toggleBtn) return;
    bound = true;
    toggleBtn.addEventListener('click', onToggleClick);
    mount.addEventListener('change', onMountChange);
    mount.addEventListener('click', onMountClick);
    document.addEventListener('copy:changed', onCopyChanged);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
