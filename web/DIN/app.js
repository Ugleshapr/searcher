// Отдельная страница /DIN/: подбор по параметрам, быстрый расчёт по категориям и поиск.
(function () {
  const GROUP_ORDER = ['input', 'outgoing', 'protection', 'vm125', 'mk100', 'other'];
  const GROUP_LABELS = {
    input: 'Ввод',
    outgoing: 'Отходящие линии',
    protection: 'Защита',
    vm125: 'ВМ125 / ВА47-100',
    mk100: 'MK-100',
    other: 'Прочее',
  };

  const KIND_LABELS = {
    breaker: 'Автоматический выключатель',
    rcd: 'УЗО (ВДТ)',
    rcbo: 'АВДТ',
    afdd: 'УЗДП',
    contactor: 'Контактор',
    load_switch: 'Выключатель нагрузки',
    relay: 'Реле',
    spd: 'ОПН',
    socket: 'Розетка',
    signal_lamp: 'Лампа сигнальная',
    starter: 'Пускатель',
    motor_drive: 'Привод моторный',
    aux_contacts: 'Вспомогательные контакты',
    button: 'Кнопка управления',
    current_limiter: 'Ограничитель тока',
  };

  const PARAM_MODES = [
    {
      id: 'breaker',
      label: 'Автоматы',
      kinds: ['breaker'],
      filters: [
        { key: 'nominalA', label: 'Номинал, А' },
        { key: 'poles', label: 'Полюса' },
        { key: 'characteristic', label: 'Характеристика' },
        { key: 'breakingCapacityKa', label: 'ПКС, кА' },
      ],
    },
    {
      id: 'rcd',
      label: 'УЗО',
      kinds: ['rcd'],
      filters: [
        { key: 'nominalA', label: 'Номинал, А' },
        { key: 'poles', label: 'Полюса' },
        { key: 'shortCircuitWithstandA', label: 'Ток стойкости к КЗ, А' },
        { key: 'leakageMa', label: 'Ток утечки, мА' },
      ],
    },
    {
      id: 'rcbo',
      label: 'АВДТ',
      kinds: ['rcbo'],
      filters: [
        { key: 'nominalA', label: 'Номинал, А' },
        { key: 'poles', label: 'Полюса' },
        { key: 'breakingCapacityKa', label: 'ПКС, кА' },
        { key: 'characteristic', label: 'Характеристика' },
        { key: 'leakageMa', label: 'Ток утечки, мА' },
      ],
    },
    {
      id: 'afdd',
      label: 'УЗДП',
      kinds: ['afdd'],
      filters: [
        { key: 'nominalA', label: 'Номинал, А' },
        { key: 'characteristic', label: 'Характеристика' },
      ],
    },
    {
      id: 'contactor',
      label: 'Контакторы',
      kinds: ['contactor'],
      subtype: 'Контактор модульный',
      filters: [
        { key: 'contacts', label: 'Комбинация контактов' },
        { key: 'nominalA', label: 'Номинал, А' },
      ],
    },
    {
      id: 'load_switch',
      label: 'Выключатели нагрузки',
      kinds: ['load_switch'],
      filters: [
        { key: 'nominalA', label: 'Номинал, А' },
        { key: 'poles', label: 'Полюса' },
      ],
    },
  ];

  const MODE_HINTS = {
    params: 'Выберите тип аппарата и параметры — покажем подходящие артикулы. Нажмите «+», чтобы добавить позицию в расчёт.',
    quick: 'Отметьте количество аппаратов по категориям — как в исходной книге. Оболочка подбирается по суммарным модулям и слотам N/PE.',
    search: 'Поиск по всем товарам прайса. Модульные аппараты попадут в расчёт, немодульные — в блок «Отдельно».',
  };

  const state = {
    data: null,
    prices: {},
    products: {},
    productsLoaded: false,
    searchIndex: null,
    searchLoading: false,
    searchError: '',
    counts: new Map(),
    selected: new Map(),
    mode: 'params',
    kindMode: 'breaker',
    filters: {},
    searchQuery: '',
    inputCurrent: 63,
    reservePct: 20,
    npMode: 'bar_with_insulators',
    branch: 'shrn_ip41',
    openTreeGroups: new Set(),
    connectorChecked: false,
    connectorQty: 1,
    lastItems: [],
  };

  const els = {};

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function canonicalName(article, fallback) {
    const row = state.prices && state.prices[article];
    if (row && row.name) return row.name;
    const product = state.products && state.products[article];
    if (product && product.name) return product.name;
    return (state.data && state.data.catalog && state.data.catalog[article]) || fallback || String(article || '');
  }

  function apparatusById() {
    const map = new Map();
    for (const a of (state.data && state.data.apparatus) || []) map.set(a.id, a);
    return map;
  }

  function defaultCategory(product, appById) {
    if (!product) return '';
    let cat = product.category || '';
    if (!cat && product.kind) cat = 'din_module_no_n_pe';
    return appById.has(cat) ? cat : '';
  }

  function getFilters(kindId) {
    if (!state.filters[kindId]) state.filters[kindId] = {};
    return state.filters[kindId];
  }

  function paramMode(id) {
    return PARAM_MODES.find(m => m.id === id) || PARAM_MODES[0];
  }

  function productKindLabel(kind) {
    return KIND_LABELS[kind] || kind || '';
  }

  function productMeta(product) {
    if (!product) return '';
    const bits = [];
    if (product.kind) bits.push(productKindLabel(product.kind));
    if (product.poles != null) bits.push(`${product.poles}P`);
    if (product.modules != null) bits.push(`${product.modules} мод.`);
    if (product.nominalA != null) bits.push(`${product.nominalA} А`);
    if (product.characteristic) bits.push(product.characteristic);
    if (product.breakingCapacityKa != null) bits.push(`ПКС ${product.breakingCapacityKa} кА`);
    if (product.leakageMa != null) bits.push(`${product.leakageMa} мА`);
    if (product.contacts) bits.push(product.contacts);
    return bits.join(' · ');
  }

  function showToast(text) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.classList.add('is-visible');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => els.toast.classList.remove('is-visible'), 1800);
  }

  // ---------- Быстрый расчёт по категориям ----------
  function renderQuestionnaire() {
    const byGroup = new Map();
    for (const app of state.data.apparatus || []) {
      const g = app.group || 'other';
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(app);
    }
    const groups = [...GROUP_ORDER.filter(g => byGroup.has(g)), ...Array.from(byGroup.keys()).filter(g => !GROUP_ORDER.includes(g))];
    els.questionnaire.innerHTML = groups.map(group => {
      const rows = byGroup.get(group).map(app => {
        const qty = state.counts.get(app.id) || 0;
        const meta = `${app.modules} мод. · N ${app.nSlots} · PE ${app.peSlots}`;
        return `<div class="din-apparatus-row${qty > 0 ? ' is-active' : ''}" data-row-id="${esc(app.id)}">
          <div class="din-apparatus-main">
            <span class="din-apparatus-name">${esc(app.label)}</span>
            <span class="din-apparatus-meta">${esc(meta)}</span>
          </div>
          <div class="din-stepper">
            <button type="button" data-action="dec" data-id="${esc(app.id)}" aria-label="Уменьшить">−</button>
            <input type="number" data-qty-id="${esc(app.id)}" min="0" max="999" step="1" value="${qty}" aria-label="Количество: ${esc(app.label)}">
            <button type="button" data-action="inc" data-id="${esc(app.id)}" aria-label="Увеличить">+</button>
          </div>
        </div>`;
      }).join('');
      return `<div class="din-apparatus-group" data-group="${esc(group)}">
        <div class="din-apparatus-group__title">${esc(GROUP_LABELS[group] || group)}</div>
        ${rows}
      </div>`;
    }).join('');
  }

  function setCount(id, value) {
    const n = Math.max(0, Math.min(999, parseInt(value, 10) || 0));
    if (n === 0) state.counts.delete(id); else state.counts.set(id, n);
    const row = els.questionnaire.querySelector(`[data-row-id="${CSS.escape(id)}"]`);
    if (row) {
      row.classList.toggle('is-active', n > 0);
      const input = row.querySelector('[data-qty-id]');
      if (input && String(input.value) !== String(n)) input.value = n;
    }
    if (state.mode === 'quick') renderResult();
  }

  // ---------- Параметры корпуса и дерево ----------
  function renderParams() {
    const currents = state.data.inputCurrents || [63, 100, 125];
    let curOpts = '';
    for (const c of currents) {
      curOpts += `<option value="${esc(c)}"${Number(state.inputCurrent) === Number(c) ? ' selected' : ''}>${esc(c)} А</option>`;
    }
    let modeOpts = '';
    for (const m of state.data.npModes || []) {
      modeOpts += `<option value="${esc(m.id)}"${state.npMode === m.id ? ' selected' : ''}>${esc(m.label)}</option>`;
    }
    els.params.innerHTML = `
      <label class="din-field">
        <span>Номинал ввода</span>
        <select data-din-field="inputCurrent">${curOpts}</select>
      </label>
      <label class="din-field">
        <span>Запас пространства, %</span>
        <input type="number" data-din-field="reservePct" min="0" max="100" step="1" value="${esc(state.reservePct)}">
      </label>
      <label class="din-field">
        <span>Система N/PE</span>
        <select data-din-field="npMode">${modeOpts}</select>
      </label>`;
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

  function renderTree() {
    const roots = treeRoots();
    if (!roots.length) { els.tree.innerHTML = ''; return; }
    const branch = state.branch;
    const activeRoot = roots.find(r => findTreePath(r, branch)) || roots[0];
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
    els.tree.innerHTML = top + sub;
  }

  // ---------- Подбор по параметрам ----------
  function renderKindTabs() {
    els.kindTabs.innerHTML = PARAM_MODES.map(m => `
      <button type="button" class="din-tab din-tab--kind${state.kindMode === m.id ? ' is-active' : ''}" data-kind-mode="${esc(m.id)}">${esc(m.label)}</button>
    `).join('');
  }

  function modeProducts(mode) {
    return Object.entries(state.products || {}).filter(([, p]) => {
      if (!mode.kinds.includes(p.kind)) return false;
      if (mode.subtype && p.subtype !== mode.subtype) return false;
      return true;
    });
  }

  function distinctValues(mode, key) {
    const values = new Map();
    for (const [, p] of modeProducts(mode)) {
      const v = p[key];
      if (v == null || v === '') continue;
      if (!values.has(String(v))) values.set(String(v), v);
    }
    const vals = Array.from(values.values());
    const allNumeric = vals.every(v => typeof v === 'number');
    vals.sort((a, b) => {
      if (allNumeric) return a - b;
      if (typeof a === 'number' && typeof b === 'number') return a - b;
      return String(a).localeCompare(String(b), 'ru', { numeric: true });
    });
    return vals;
  }

  function renderFilters() {
    const mode = paramMode(state.kindMode);
    const filters = getFilters(mode.id);
    els.filters.innerHTML = mode.filters.map(f => {
      const opts = distinctValues(mode, f.key);
      const selected = filters[f.key] == null ? '' : String(filters[f.key]);
      let html = `<option value="">Любой</option>`;
      for (const v of opts) {
        const val = String(v);
        const label = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
        html += `<option value="${esc(val)}"${selected === val ? ' selected' : ''}>${esc(label)}</option>`;
      }
      return `<label class="din-field din-filter-field">
        <span>${esc(f.label)}</span>
        <select data-param-filter="${esc(f.key)}">${html}</select>
      </label>`;
    }).join('');
  }

  function renderParamResults() {
    const mode = paramMode(state.kindMode);
    const filters = getFilters(mode.id);
    const all = modeProducts(mode);
    const activeFilters = Object.entries(filters).filter(([, v]) => v != null && v !== '');
    const matched = all.filter(([, p]) => activeFilters.every(([key, value]) => String(p[key] ?? '') === String(value)));
    matched.sort(([, a], [, b]) => String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }));

    const limit = 80;
    const shown = matched.slice(0, limit);
    const head = matched.length
      ? `<div class="din-results-head">Найдено: <b>${matched.length}</b>${matched.length > limit ? ` · показаны первые ${limit} — уточните параметры` : ''}</div>`
      : '<div class="din-empty">Ничего не найдено — попробуйте изменить параметры.</div>';

    const rows = shown.map(([article, p]) => {
      const sel = state.selected.get(article);
      const meta = productMeta(p);
      return `<div class="din-product-row${sel ? ' is-selected' : ''}">
        <div class="din-product-main">
          <div class="din-product-name">${esc(p.name)}</div>
          <div class="din-product-meta"><span class="din-product-art">${esc(article)}</span>${meta ? ` · ${esc(meta)}` : ''}</div>
        </div>
        <button type="button" class="din-add-product" data-add-product="${esc(article)}">+ В выбор${sel ? ` ×${sel.qty}` : ''}</button>
      </div>`;
    }).join('');

    els.paramResults.innerHTML = head + (rows ? `<div class="din-product-list">${rows}</div>` : '');
  }

  function addProduct(article, explicitProduct) {
    const appById = apparatusById();
    const product = explicitProduct || state.products[article] || null;
    if (!product) return;
    const existing = state.selected.get(article);
    if (existing) {
      existing.qty += 1;
    } else {
      state.selected.set(article, {
        article,
        name: product.name || canonicalName(article),
        qty: 1,
        product,
        category: defaultCategory(product, appById),
      });
    }
    renderSelected();
    renderResult();
    if (state.mode === 'params') renderParamResults();
    if (state.mode === 'search') renderSearchResults();
  }

  function addSearchItem(article, name) {
    const product = state.products[article] || null;
    if (product) {
      addProduct(article, product);
      return;
    }
    const existing = state.selected.get(article);
    if (existing) {
      existing.qty += 1;
    } else {
      state.selected.set(article, {
        article,
        name: name || canonicalName(article),
        qty: 1,
        product: null,
        category: '',
      });
    }
    renderSelected();
    renderResult();
    renderSearchResults();
  }

  // ---------- Поиск по всем товарам ----------
  async function ensureSearchIndex() {
    if (state.searchIndex) return;
    if (state.searchLoading) return;
    state.searchLoading = true;
    state.searchError = '';
    renderSearchResults();
    try {
      state.searchIndex = await fetchGzipJson('products_index.json.gz?v=1');
    } catch (err) {
      state.searchError = err && err.message ? err.message : String(err);
    } finally {
      state.searchLoading = false;
      renderSearchResults();
    }
  }

  function renderSearchResults() {
    if (!els.searchResults) return;
    if (state.searchLoading) {
      els.searchResults.innerHTML = '<div class="din-empty">Загружаем поиск по прайсу…</div>';
      return;
    }
    if (state.searchError) {
      els.searchResults.innerHTML = `<div class="din-alert din-alert--error">Не удалось загрузить поиск: ${esc(state.searchError)}</div>`;
      return;
    }
    if (!state.searchIndex) {
      els.searchResults.innerHTML = '';
      return;
    }
    const query = String(state.searchQuery || '').trim().toLowerCase();
    if (query.length < 2) {
      els.searchResults.innerHTML = '<div class="din-empty">Введите минимум 2 символа — например, «ВА47-29» или «318180».</div>';
      return;
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const items = state.searchIndex.items || [];
    const matched = [];
    for (const pair of items) {
      const article = String(pair[0]);
      const name = String(pair[1]);
      const lowerName = name.toLowerCase();
      const lowerArt = article.toLowerCase();
      if (!tokens.every(t => lowerName.includes(t) || lowerArt.includes(t))) continue;
      matched.push([article, name]);
      if (matched.length >= 60) break;
    }
    if (!matched.length) {
      els.searchResults.innerHTML = '<div class="din-empty">Ничего не найдено.</div>';
      return;
    }
    const rows = matched.map(([article, name]) => {
      const product = state.products[article] || null;
      const sel = state.selected.get(article);
      const badge = product
        ? `<span class="din-product-tag">${esc(productKindLabel(product.kind))}${product.modules != null ? ` · ${esc(product.modules)} мод.` : ''}</span>`
        : '<span class="din-product-tag din-product-tag--separate">вне подбора</span>';
      return `<div class="din-product-row${sel ? ' is-selected' : ''}">
        <div class="din-product-main">
          <div class="din-product-name">${esc(name)}</div>
          <div class="din-product-meta"><span class="din-product-art">${esc(article)}</span> ${badge}</div>
        </div>
        <button type="button" class="din-add-product" data-add-search="${esc(article)}" data-search-name="${esc(name)}">+ В выбор${sel ? ` ×${sel.qty}` : ''}</button>
      </div>`;
    }).join('');
    els.searchResults.innerHTML = `<div class="din-results-head">Показаны первые ${matched.length} совпадений — уточните запрос</div><div class="din-product-list">${rows}</div>`;
  }

  // ---------- Выбранные аппараты (для режимов параметров/поиска) ----------
  function categorySelectHtml(item, appById) {
    const groups = new Map();
    for (const app of state.data.apparatus || []) {
      const g = app.group || 'other';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(app);
    }
    let html = `<option value=""${item.category ? '' : ' selected'}>Не учитывать (отдельно)</option>`;
    for (const [group, list] of groups) {
      html += `<optgroup label="${esc(GROUP_LABELS[group] || group)}">`;
      for (const app of list) {
        html += `<option value="${esc(app.id)}"${item.category === app.id ? ' selected' : ''}>${esc(app.label)}</option>`;
      }
      html += '</optgroup>';
    }
    return html;
  }

  function renderSelected() {
    if (!els.selectedWrap || !els.selectedProducts) return;
    const show = state.mode !== 'quick' && state.selected.size > 0;
    els.selectedWrap.hidden = !show;
    if (!show) {
      els.selectedProducts.innerHTML = '';
      return;
    }
    const appById = apparatusById();
    const rows = [];
    for (const item of state.selected.values()) {
      const product = item.product;
      const meta = product ? productMeta(product) : 'вне подбора';
      let catSelect = '';
      if (product) {
        catSelect = `<select class="din-category-select" data-sel-cat="${esc(item.article)}" aria-label="Категория ${esc(item.name)}">${categorySelectHtml(item, appById)}</select>`;
      }
      rows.push(`<div class="din-selected-row${product ? '' : ' din-selected-row--separate'}" data-selected-article="${esc(item.article)}">
        <div class="din-selected-main">
          <div class="din-selected-name">${esc(item.name)}</div>
          <div class="din-selected-meta">
            <span class="din-product-art">${esc(item.article)}</span>
            <span>${esc(meta)}</span>
          </div>
          ${catSelect}
        </div>
        <div class="din-selected-controls">
          <div class="din-stepper">
            <button type="button" data-sel-action="dec" data-article="${esc(item.article)}" aria-label="Уменьшить">−</button>
            <input type="number" data-sel-qty="${esc(item.article)}" min="1" max="999" step="1" value="${esc(item.qty)}" aria-label="Количество">
            <button type="button" data-sel-action="inc" data-article="${esc(item.article)}" aria-label="Увеличить">+</button>
          </div>
          <button type="button" class="din-remove-btn" data-sel-remove="${esc(item.article)}" title="Убрать">×</button>
        </div>
      </div>`);
    }
    els.selectedProducts.innerHTML = rows.join('');
  }

  function changeSelectedQty(article, value) {
    const item = state.selected.get(article);
    if (!item) return;
    const qty = Math.max(1, Math.min(999, parseInt(value, 10) || 1));
    item.qty = qty;
    renderSelected();
    renderResult();
  }

  // ---------- Расчёт и результат ----------
  function computeContext() {
    if (!state.data || !window.DinCalc) return null;
    if (state.mode === 'quick') {
      const apparatus = {};
      for (const [id, qty] of state.counts) {
        if (qty > 0) apparatus[id] = qty;
      }
      const hasAny = Object.keys(apparatus).length > 0;
      const result = window.DinCalc.calculate({
        apparatus,
        inputCurrent: state.inputCurrent,
        reservePct: state.reservePct,
        npMode: state.npMode,
        enclosureBranch: state.branch,
      }, state.data);
      const generated = buildGeneratedItems(result);
      return {
        hasAny,
        result,
        generated,
        separate: [],
        manualMain: [],
        note: 'Копируется подобранная оболочка и комплектующие. Аппараты из опросника в этот буфер не входят — для полной спецификации используйте COPY в поиске.',
      };
    }

    const appById = apparatusById();
    const apparatus = {};
    const moduleOverrides = {};
    const manualMain = [];
    const separate = [];

    for (const item of state.selected.values()) {
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      if (item.product && item.category) {
        const app = appById.get(item.category);
        if (app) {
          apparatus[item.category] = (apparatus[item.category] || 0) + qty;
          const mods = Number.isFinite(item.product.modules) ? item.product.modules : app.modules;
          moduleOverrides[item.category] = (moduleOverrides[item.category] || 0) + mods * qty;
          manualMain.push({
            sku: item.article,
            article: item.article,
            name: item.name,
            qty,
            source: 'manual',
            status: 'in',
          });
        }
      } else {
        separate.push({
          sku: item.article,
          article: item.article,
          name: item.name,
          qty,
          source: 'manual',
          status: 'separate',
        });
      }
    }

    const hasAny = Object.keys(apparatus).length > 0;
    const result = window.DinCalc.calculate({
      apparatus,
      moduleOverrides,
      inputCurrent: state.inputCurrent,
      reservePct: state.reservePct,
      npMode: state.npMode,
      enclosureBranch: state.branch,
    }, state.data);
    const generated = buildGeneratedItems(result);
    return {
      hasAny,
      result,
      generated,
      separate,
      manualMain,
      note: 'Копируются выбранные аппараты, комплектация щита и позиции «Отдельно».',
    };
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
        source: 'shield',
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
        source: 'shield',
      });
    }
    return items;
  }

  function renderResult() {
    if (!state.data || !window.DinCalc) return;
    const ctx = computeContext();
    if (!ctx) return;
    const { hasAny, result, generated, separate, manualMain, note } = ctx;
    const isQuick = state.mode === 'quick';
    const hasSelection = isQuick ? hasAny : state.selected.size > 0;
    const allCopyItems = [...manualMain, ...generated, ...separate];
    state.lastItems = allCopyItems;

    if (!hasSelection) {
      const emptyText = isQuick
        ? 'Отметьте количество аппаратов в быстром расчёте слева — здесь появится подобранный корпус и комплектация.'
        : 'Выберите аппараты в подборе по параметрам или через поиск слева — здесь появится подобранный корпус и комплектация.';
      els.result.innerHTML = `<div class="din-alert din-alert--info">${esc(emptyText)}</div>`;
      return;
    }

    const parts = [];
    parts.push(`<div class="din-summary">
      <span>Модулей: <b>${esc(result.totals.modules)}</b></span>
      <span>С запасом: <b>${esc(result.totals.requiredModules)}</b></span>
      <span>N/PE: <b>${esc(result.totals.nSlots)}/${esc(result.totals.peSlots)}</b></span>
    </div>`);

    if (result.errors && result.errors.length) {
      for (const err of result.errors) {
        if (err.code === 'no_apparatus' && separate.length) continue;
        parts.push(`<div class="din-alert din-alert--error">${esc(err.message)}</div>`);
      }
    }
    if (result.warnings && result.warnings.length) {
      for (const w of result.warnings) {
        parts.push(`<div class="din-alert din-alert--warning">${esc(w.message)}</div>`);
      }
    }

    const enc = result.enclosure;
    const multi = result.multiBox;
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
      const connName = canonicalName(c.article, c.name);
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
          <label><input type="checkbox" class="din-choice" id="dinConnectorChk"${state.connectorChecked ? ' checked' : ''}><span>Добавить: ${esc(connName)} (${esc(c.article)})</span></label>
          <select id="dinConnectorQty" aria-label="Количество коннекторов"${state.connectorChecked ? '' : ' disabled'}>
            ${qtyOpts.join('')}
          </select>
        </div>
      </div>`);
    } else if (!(result.errors && result.errors.some(e => e.code !== 'no_apparatus')) && !separate.length) {
      parts.push('<div class="din-alert din-alert--warning">Оболочка не подобрана: сборка не помещается в модульный щит.</div>');
    }

    if (result.indicators) {
      const chips = [];
      if (result.indicators.crossModule) chips.push('кросс-модуль');
      if (result.indicators.insulatedBusbar) chips.push('шина в изоляции');
      if (result.indicators.standaloneBusbar) chips.push('шина с изоляторами');
      if (chips.length) {
        parts.push(`<div class="din-chips">${chips.map(c => `<span class="din-chip">${esc(c)}</span>`).join('')}</div>`);
      }
    }

    if (generated.length) {
      parts.push('<div><div class="din-bom-title">Комплектация щита</div><div class="din-bom-list">');
      for (const it of generated) {
        parts.push(`<div class="din-bom-row">
          <span class="din-bom-name">${esc(it.name)}</span>
          <span class="din-bom-art">${esc(it.article)}</span>
          <span class="din-bom-qty">× ${esc(it.qty)}</span>
        </div>`);
      }
      parts.push('</div></div>');
    }

    if (separate.length) {
      parts.push('<div><div class="din-bom-title">Отдельно (не входит в щит)</div><div class="din-bom-list">');
      for (const it of separate) {
        parts.push(`<div class="din-bom-row">
          <span class="din-bom-name">${esc(it.name)}</span>
          <span class="din-bom-art">${esc(it.article)}</span>
          <span class="din-bom-qty">× ${esc(it.qty)}</span>
        </div>`);
      }
      parts.push('</div></div>');
    }

    if (allCopyItems.length) {
      parts.push('<div class="din-copy-actions">');
      parts.push(`<button type="button" class="din-btn din-btn--primary" id="dinCopyNormal" data-copy="normal">Копировать</button>`);
      parts.push(`<button type="button" class="din-btn" id="dinCopyOpresh" data-copy="opresh">Скопировать ОПРЕШ</button>`);
      parts.push('</div>');
      parts.push(`<div class="din-hint" style="margin:8px 0 0">${esc(note)}</div>`);
    }

    els.result.innerHTML = parts.join('');
  }

  async function copyItems(opresh) {
    const items = state.lastItems || [];
    if (!items.length) return;
    const payload = items.map(i => ({
      sku: i.sku != null ? i.sku : i.article,
      name: i.name,
      qty: i.qty,
      source: i.source || 'shield',
      status: i.status || '',
    }));
    const text = window.DinFormat.formatItems(payload, { opresh: !!opresh, brand: 'КЭАЗ' });
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (_) {}
      document.body.removeChild(ta);
    }
    showToast(opresh ? 'Скопировано в формате ОПРЕШ' : 'Скопировано');
  }

  // ---------- Переключение режимов ----------
  function setMode(mode) {
    if (!['params', 'quick', 'search'].includes(mode)) return;
    state.mode = mode;
    if (els.modeHint) els.modeHint.textContent = MODE_HINTS[mode];
    document.querySelectorAll('.din-mode-tabs .din-tab').forEach(btn => {
      btn.classList.toggle('is-active', btn.getAttribute('data-din-mode') === mode);
    });
    if (els.paramsPanel) els.paramsPanel.hidden = mode !== 'params';
    if (els.quickPanel) els.quickPanel.hidden = mode !== 'quick';
    if (els.searchPanel) els.searchPanel.hidden = mode !== 'search';
    renderSelected();
    if (mode === 'search') {
      ensureSearchIndex();
      renderSearchResults();
      if (els.searchInput) setTimeout(() => els.searchInput.focus(), 0);
    }
    renderResult();
  }

  function setKindMode(kindId) {
    state.kindMode = kindId;
    renderKindTabs();
    renderFilters();
    renderParamResults();
  }

  function resetAll() {
    state.counts.clear();
    state.selected.clear();
    state.filters = {};
    state.kindMode = 'breaker';
    state.searchQuery = '';
    state.searchIndex = null;
    state.searchError = '';
    state.inputCurrent = state.data.defaults?.inputCurrent ?? 63;
    state.reservePct = state.data.defaults?.reservePct ?? 20;
    state.npMode = state.data.defaults?.npMode || 'bar_with_insulators';
    state.branch = state.data.defaults?.enclosureBranch || 'shrn_ip41';
    state.openTreeGroups.clear();
    state.connectorChecked = false;
    state.connectorQty = 1;
    if (els.searchInput) els.searchInput.value = '';
    renderQuestionnaire();
    renderParams();
    renderTree();
    renderKindTabs();
    renderFilters();
    renderParamResults();
    renderSelected();
    renderSearchResults();
    renderResult();
    showToast('Сброшено');
  }

  function updateThemeLabel() {
    if (!els.themeLabel) return;
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    els.themeLabel.textContent = dark ? 'Тёмная' : 'Светлая';
  }

  function toggleTheme() {
    const root = document.documentElement;
    const dark = root.getAttribute('data-theme') === 'dark';
    const next = dark ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    root.setAttribute('data-color-scheme', next);
    root.classList.toggle('theme-dark', next === 'dark');
    try { localStorage.setItem('plTheme', next); } catch (_) {}
    updateThemeLabel();
  }

  function bindEvents() {
    document.querySelectorAll('.din-mode-tabs [data-din-mode]').forEach(btn => {
      btn.addEventListener('click', () => setMode(btn.getAttribute('data-din-mode')));
    });

    els.kindTabs && els.kindTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-kind-mode]');
      if (!btn) return;
      setKindMode(btn.getAttribute('data-kind-mode'));
    });

    els.filters && els.filters.addEventListener('change', (e) => {
      const target = e.target;
      if (!target.matches('[data-param-filter]')) return;
      const filters = getFilters(state.kindMode);
      const key = target.getAttribute('data-param-filter');
      if (target.value === '') delete filters[key];
      else filters[key] = target.value;
      renderParamResults();
    });

    els.paramResults && els.paramResults.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add-product]');
      if (!btn) return;
      addProduct(btn.getAttribute('data-add-product'));
    });

    els.searchInput && els.searchInput.addEventListener('input', () => {
      state.searchQuery = els.searchInput.value;
      renderSearchResults();
    });
    els.searchResults && els.searchResults.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add-search]');
      if (!btn) return;
      addSearchItem(btn.getAttribute('data-add-search'), btn.getAttribute('data-search-name') || '');
    });

    els.selectedProducts && els.selectedProducts.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sel-action], [data-sel-remove]');
      if (!btn) return;
      if (btn.hasAttribute('data-sel-remove')) {
        const article = btn.getAttribute('data-sel-remove');
        state.selected.delete(article);
        renderSelected();
        renderResult();
        if (state.mode === 'params') renderParamResults();
        if (state.mode === 'search') renderSearchResults();
        return;
      }
      const article = btn.getAttribute('data-article');
      const item = state.selected.get(article);
      if (!item) return;
      const delta = btn.getAttribute('data-sel-action') === 'inc' ? 1 : -1;
      changeSelectedQty(article, item.qty + delta);
    });
    els.selectedProducts && els.selectedProducts.addEventListener('change', (e) => {
      const target = e.target;
      if (target.matches('[data-sel-qty]')) {
        changeSelectedQty(target.getAttribute('data-sel-qty'), target.value);
      } else if (target.matches('[data-sel-cat]')) {
        const article = target.getAttribute('data-sel-cat');
        const item = state.selected.get(article);
        if (item) {
          item.category = target.value || '';
          renderResult();
        }
      }
    });

    els.questionnaire.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.getAttribute('data-id');
      const cur = state.counts.get(id) || 0;
      const delta = btn.getAttribute('data-action') === 'inc' ? 1 : -1;
      setCount(id, cur + delta);
    });
    els.questionnaire.addEventListener('change', (e) => {
      const target = e.target;
      if (target.matches('[data-qty-id]')) setCount(target.getAttribute('data-qty-id'), target.value);
    });

    els.params.addEventListener('change', (e) => {
      const target = e.target;
      if (!target.matches('[data-din-field]')) return;
      const field = target.getAttribute('data-din-field');
      if (field === 'inputCurrent') state.inputCurrent = Number(target.value);
      else if (field === 'reservePct') {
        const n = Number(target.value);
        state.reservePct = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 20;
        target.value = state.reservePct;
      } else if (field === 'npMode') state.npMode = target.value;
      renderResult();
    });
    els.params.addEventListener('input', (e) => {
      const target = e.target;
      if (target.matches('[data-din-field="reservePct"]')) {
        const n = Number(target.value);
        if (Number.isFinite(n)) {
          state.reservePct = Math.max(0, Math.min(100, n));
          renderResult();
        }
      }
    });

    els.tree.addEventListener('click', (e) => {
      const rootBtn = e.target.closest('[data-tree-root]');
      if (rootBtn) {
        const root = treeRoots().find(r => r.id === rootBtn.getAttribute('data-tree-root'));
        if (root) {
          const leaves = leavesUnder(root);
          if (leaves.length && !leaves.some(l => l.id === state.branch)) {
            state.branch = leaves[0].id;
            renderTree();
            renderResult();
          }
        }
        return;
      }
      const branchBtn = e.target.closest('[data-tree-branch]');
      if (branchBtn) {
        const root = treeRoots().find(r => findTreePath(r, state.branch)) || treeRoots()[0];
        const node = findTreeNode(root, branchBtn.getAttribute('data-tree-branch'));
        if (node) {
          const leaves = leavesUnder(node);
          const opaque = String(state.branch || '').endsWith('_opaque');
          const leaf = leaves.find(l => opaque ? l.id.endsWith('_opaque') : l.id.endsWith('_transparent')) || leaves[0];
          if (leaf) state.branch = leaf.id;
          renderTree();
          renderResult();
        }
        return;
      }
      const leafBtn = e.target.closest('[data-tree-leaf]');
      if (leafBtn) {
        state.branch = leafBtn.getAttribute('data-tree-leaf') || state.branch;
        renderTree();
        renderResult();
      }
    });

    els.result.addEventListener('change', (e) => {
      const target = e.target;
      if (target.id === 'dinConnectorChk') {
        state.connectorChecked = !!target.checked;
        renderResult();
      } else if (target.id === 'dinConnectorQty') {
        state.connectorQty = parseInt(target.value, 10) || 1;
        renderResult();
      }
    });
    els.result.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-copy]');
      if (!btn) return;
      copyItems(btn.getAttribute('data-copy') === 'opresh');
    });

    els.reset && els.reset.addEventListener('click', resetAll);
    els.themeToggle && els.themeToggle.addEventListener('click', toggleTheme);
    els.scrollTop && els.scrollTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  function collectEls() {
    els.loading = document.getElementById('dinLoading');
    els.error = document.getElementById('dinError');
    els.app = document.getElementById('dinApp');
    els.modeHint = document.getElementById('dinModeHint');
    els.paramsPanel = document.getElementById('dinParamsPanel');
    els.quickPanel = document.getElementById('dinQuickPanel');
    els.searchPanel = document.getElementById('dinSearchPanel');
    els.kindTabs = document.getElementById('dinKindTabs');
    els.filters = document.getElementById('dinFilters');
    els.paramResults = document.getElementById('dinParamResults');
    els.questionnaire = document.getElementById('dinQuestionnaire');
    els.searchInput = document.getElementById('dinSearchInput');
    els.searchResults = document.getElementById('dinSearchResults');
    els.selectedWrap = document.getElementById('dinSelectedWrap');
    els.selectedProducts = document.getElementById('dinSelectedProducts');
    els.params = document.getElementById('dinParams');
    els.tree = document.getElementById('dinTree');
    els.result = document.getElementById('dinResult');
    els.reset = document.getElementById('dinReset');
    els.themeToggle = document.getElementById('themeToggle');
    els.themeLabel = document.getElementById('themeLabel');
    els.toast = document.getElementById('dinToast');
    els.scrollTop = document.getElementById('dinScrollTop');
  }

  async function fetchJson(url) {
    const resp = await fetch(url, { cache: 'force-cache' });
    if (!resp.ok) throw new Error(`${url}: HTTP ${resp.status}`);
    return resp.json();
  }

  async function fetchGzipJson(url) {
    const resp = await fetch(url, { cache: 'force-cache' });
    if (!resp.ok) throw new Error(`${url}: HTTP ${resp.status}`);
    if (typeof DecompressionStream !== 'function' || !resp.body) {
      throw new Error('Браузер не поддерживает DecompressionStream для gzip');
    }
    const stream = resp.body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
  }

  async function init() {
    collectEls();
    updateThemeLabel();
    bindEvents();
    if (!window.DinCalc || !window.DinFormat) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.error.textContent = 'Не удалось загрузить калькулятор подбора.';
      return;
    }
    try {
      const [data, prices, productsPayload] = await Promise.all([
        fetchJson('data.json?v=3'),
        fetchJson('prices.json?v=3'),
        fetchGzipJson('modular_products.json.gz?v=1'),
      ]);
      state.data = data;
      state.prices = prices || {};
      state.products = (productsPayload && productsPayload.articles) || {};
      state.productsLoaded = true;
      state.inputCurrent = data.defaults?.inputCurrent ?? 63;
      state.reservePct = data.defaults?.reservePct ?? 20;
      state.npMode = data.defaults?.npMode || 'bar_with_insulators';
      state.branch = data.defaults?.enclosureBranch || 'shrn_ip41';
      renderQuestionnaire();
      renderParams();
      renderTree();
      renderKindTabs();
      renderFilters();
      renderParamResults();
      renderSelected();
      renderResult();
      els.loading.hidden = true;
      els.app.hidden = false;
      setMode('params');
    } catch (err) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.error.textContent = `Не удалось загрузить данные подбора: ${err && err.message ? err.message : err}`;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
