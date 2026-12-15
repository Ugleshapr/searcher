// Отдельная страница /DIN/ — опросник по категориям + тот же calc.js.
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

  const state = {
    data: null,
    prices: {},
    counts: new Map(),
    inputCurrent: 63,
    reservePct: 20,
    npMode: 'bar_with_insulators',
    branch: 'auto',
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
    return (state.data && state.data.catalog && state.data.catalog[article]) || fallback || String(article || '');
  }

  function showToast(text) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.classList.add('is-visible');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => els.toast.classList.remove('is-visible'), 1800);
  }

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

  function treeNode(node) {
    if (node.id === 'auto') return '';
    const children = node.children || [];
    if (children.length) {
      return `<details class="din-tree-group">
        <summary>${esc(node.label)}</summary>
        <div class="din-tree-children">${children.map(treeNode).join('')}</div>
      </details>`;
    }
    const checked = state.branch === node.id ? ' checked' : '';
    return `<label class="din-tree-leaf">
      <input type="radio" class="din-choice" name="din-branch" value="${esc(node.id)}"${checked}>
      <span>${esc(node.label)}</span>
    </label>`;
  }

  function renderTree() {
    const nodes = (state.data.enclosureTree || []).filter(n => n.id !== 'auto');
    els.tree.innerHTML = `
      <label class="din-tree-leaf din-tree-leaf--auto">
        <input type="radio" class="din-choice" name="din-branch" value="auto"${state.branch === 'auto' ? ' checked' : ''}>
        <span>Авто (подобрать подходящие)</span>
      </label>
      ${nodes.map(treeNode).join('')}`;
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
    renderResult();
  }

  function buildItems(result) {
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
    const items = buildItems(result);
    state.lastItems = items;

    const parts = [];
    if (!hasAny) {
      parts.push('<div class="din-alert din-alert--info">Добавьте аппараты в опроснике слева — здесь появится подобранный корпус и комплектация.</div>');
      els.result.innerHTML = parts.join('');
      return;
    }

    parts.push(`<div class="din-summary">
      <span>Модулей: <b>${esc(result.totals.modules)}</b></span>
      <span>С запасом: <b>${esc(result.totals.requiredModules)}</b></span>
      <span>N/PE: <b>${esc(result.totals.nSlots)}/${esc(result.totals.peSlots)}</b></span>
    </div>`);

    if (result.errors && result.errors.length) {
      for (const err of result.errors) {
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
    } else if (!(result.errors && result.errors.length)) {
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

    if (items.length) {
      parts.push('<div><div class="din-bom-title">Комплектация щита</div><div class="din-bom-list">');
      for (const it of items) {
        parts.push(`<div class="din-bom-row">
          <span class="din-bom-name">${esc(it.name)}</span>
          <span class="din-bom-art">${esc(it.article)}</span>
          <span class="din-bom-qty">× ${esc(it.qty)}</span>
        </div>`);
      }
      parts.push('</div>');
      parts.push('<div class="din-copy-actions">');
      parts.push(`<button type="button" class="din-btn din-btn--primary" id="dinCopyNormal" data-copy="normal">Копировать</button>`);
      parts.push(`<button type="button" class="din-btn" id="dinCopyOpresh" data-copy="opresh">Скопировать ОПРЕШ</button>`);
      parts.push('</div>');
      parts.push('<div class="din-hint" style="margin:8px 0 0">Копируется подобранная оболочка и комплектующие. Аппараты из опросника в этот буфер не входят — для полной спецификации используйте COPY в поиске.</div>');
      parts.push('</div>');
    }

    els.result.innerHTML = parts.join('');
  }

  async function copyItems(opresh) {
    const items = state.lastItems || [];
    if (!items.length) return;
    const text = window.DinFormat.formatItems(items, { opresh: !!opresh, brand: 'КЭАЗ' });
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

  function resetAll() {
    state.counts.clear();
    state.inputCurrent = state.data.defaults?.inputCurrent ?? 63;
    state.reservePct = state.data.defaults?.reservePct ?? 20;
    state.npMode = state.data.defaults?.npMode || 'bar_with_insulators';
    state.branch = 'auto';
    state.connectorChecked = false;
    state.connectorQty = 1;
    renderQuestionnaire();
    renderParams();
    renderTree();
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
    els.tree.addEventListener('change', (e) => {
      const target = e.target;
      if (target.name === 'din-branch' && target.type === 'radio') {
        state.branch = target.value || 'auto';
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
    els.questionnaire = document.getElementById('dinQuestionnaire');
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
      const [data, prices] = await Promise.all([
        fetchJson('data.json?v=1'),
        fetchJson('prices.json?v=1'),
      ]);
      state.data = data;
      state.prices = prices || {};
      state.inputCurrent = data.defaults?.inputCurrent ?? 63;
      state.reservePct = data.defaults?.reservePct ?? 20;
      state.npMode = data.defaults?.npMode || 'bar_with_insulators';
      renderQuestionnaire();
      renderParams();
      renderTree();
      renderResult();
      els.loading.hidden = true;
      els.app.hidden = false;
    } catch (err) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.error.textContent = `Не удалось загрузить данные подбора: ${err && err.message ? err.message : err}`;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
