/* addons/copy-mode.js — режим COPY: inline-список выбранного, количество, комментарии */
(function () {
  /** @type {Map<string,{sku:string,name:string,qty:number,comment:string,source:string,status:string}>} */
  const selected = new Map(); // key = `${sku}|||${name}`

  const els = {
    switch: null,
    panel: null,
    toggle: null,
    body: null,
    count: null,
    countMeta: null,
    copyBtn: null,
    clearBtn: null,
    dinBtn: null,
    list: null,
    panelLeft: null,
    selectAllBtn: null,
  };

  let copyHint = '';
  let expanded = false;

  function keyOf(sku, name) {
    return `${sku}|||${name}`;
  }

  // Для выведенной позиции с заменой в список попадает замена, а не исходник.
  function cellCopyData(cell) {
    const replaceSku = (cell.getAttribute('data-replace-sku') || '').trim();
    const replaceName = (cell.getAttribute('data-replace-name') || '').trim();
    if (replaceSku) return { sku: replaceSku, name: replaceName || replaceSku };
    return {
      sku: (cell.getAttribute('data-sku') || '').trim(),
      name: (cell.getAttribute('data-name') || '').trim(),
    };
  }

  function emit(reason) {
    document.dispatchEvent(new CustomEvent('copy:changed', { detail: { reason } }));
  }

  function isOn() {
    return !!(els.switch && els.switch.checked);
  }

  function setOn(on) {
    if (!els.switch) return;
    els.switch.checked = !!on;
    document.body.classList.toggle('copy-mode', !!on);

    if (!on) {
      clearAll(true, true);
      collapse();
      updatePanel();
      emit('off');
      return;
    }
    updatePanel();
    applyHighlights();
    emit('on');
  }

  function totalQty() {
    let sum = 0;
    selected.forEach(({ qty }) => { sum += Number(qty) || 1; });
    return sum;
  }

  function updatePanel() {
    const n = selected.size;

    if (els.count) els.count.textContent = `Выбрано: ${n}`;
    if (els.countMeta) {
      const q = totalQty();
      els.countMeta.textContent = n > 0 && q !== n ? `${q} шт.` : '';
    }

    if (els.copyBtn) {
      if (els.copyBtn.dataset.copied !== '1') {
        const word = pluralRu(n, 'строку', 'строки', 'строк');
        els.copyBtn.textContent = n > 0 ? `Копировать ${n} ${word}` : 'Копировать';
      }
      els.copyBtn.title = copyHint || 'Скопировать выбранные позиции';
    }

    if (els.dinBtn) {
      els.dinBtn.disabled = n === 0;
      if (n === 0) els.dinBtn.title = 'Сначала выберите позиции в результатах поиска';
    }

    if (!els.panel) return;
    if (isOn()) {
      els.panel.classList.remove('hidden');
      els.panel.setAttribute('aria-hidden', 'false');
    } else {
      els.panel.classList.add('hidden');
      els.panel.setAttribute('aria-hidden', 'true');
      collapse();
    }
  }

  function setExpanded(next) {
    expanded = !!next;
    if (els.panel) els.panel.classList.toggle('is-expanded', expanded);
    if (els.body) els.body.classList.toggle('hidden', !expanded);
    if (els.toggle) els.toggle.setAttribute('aria-expanded', String(expanded));
    if (expanded) renderList();
  }

  function expand() { setExpanded(true); }
  function collapse() { setExpanded(false); }
  function isExpanded() { return expanded; }

  function toggleFromCell(cell) {
    if (!isOn()) return;
    const { sku, name } = cellCopyData(cell);
    if (!sku || !name) return;

    const k = keyOf(sku, name);
    if (selected.has(k)) {
      selected.delete(k);
    } else {
      selected.set(k, {
        sku,
        name,
        qty: 1,
        comment: '',
        source: 'manual',
        status: '',
      });
    }
    markCell(cell);
    updatePanel();
    if (expanded) renderList();
    emit('select');
  }

  function markCell(cell) {
    const tr = cell.closest('tr');
    if (!tr) return;
    const { sku, name } = cellCopyData(cell);
    const inList = selected.has(keyOf(sku, name));

    tr.classList.toggle('copy-selected', inList);
    const badge = cell.querySelector('.copy-badge');
    if (badge) badge.style.display = inList ? 'inline-block' : 'none';
    cell.title = inList ? 'В списке на копирование (ЛКМ — убрать)' : 'ЛКМ — добавить в список';
  }

  function applyHighlights() {
    if (!isOn() && selected.size === 0) return;
    document.querySelectorAll('td.copyable[data-sku][data-name]').forEach(markCell);
    updatePanel();
  }

  function fallbackFormat(items) {
    return items.map(item => {
      const name = String(item.name || '').replace(/[\t\r\n]+/g, ' ').trim();
      const sku = String(item.sku || '').replace(/[\t\r\n]+/g, '').trim();
      const qty = Number(item.qty) || 1;
      if (window.AppSettings?.opreshMode === true) {
        return `${name}\t${qty}\tКЭАЗ\t${sku}`;
      }
      return qty > 1 ? `${name}\t${sku}\t${qty}` : `${name}\t${sku}`;
    }).join('\n');
  }

  function buildCopyText(items) {
    if (!items.length) return '';
    const opresh = window.AppSettings?.opreshMode === true;
    if (window.DinFormat && typeof window.DinFormat.formatItems === 'function') {
      const { main, separate } = window.DinFormat.splitForCopy(items);
      const mainText = main.length ? window.DinFormat.formatItems(main, { opresh, brand: 'КЭАЗ' }) : '';
      const sepText = separate.length ? window.DinFormat.formatItems(separate, { opresh, brand: 'КЭАЗ' }) : '';
      if (mainText && sepText) return `${mainText}\n\n${sepText}`;
      return mainText || sepText;
    }
    return fallbackFormat(items);
  }

  async function finishCopy(text) {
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
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    pulseCopied();
    clearAll(false, false);
  }

  async function copyAll() {
    const items = getItems();
    const text = buildCopyText(items);
    if (!text) return;
    await finishCopy(text);
  }

  // Копирование из панели подбора: текущий выбор + сгенерированная комплектация
  // в том же формате, что и верхняя кнопка «Копировать».
  async function copyWithShield(extraItems) {
    const manual = getItems().filter(i => i.source !== 'shield');
    const merged = new Map();
    for (const raw of Array.isArray(extraItems) ? extraItems : []) {
      if (!raw) continue;
      const sku = String(raw.sku != null ? raw.sku : raw.article || '').trim();
      const name = String(raw.name || '').trim();
      const qty = Math.max(1, parseInt(raw.qty, 10) || 1);
      if (!sku || !name) continue;
      const key = keyOf(sku, name);
      if (merged.has(key)) merged.get(key).qty += qty;
      else merged.set(key, { key, sku, name, qty, comment: '', source: 'shield', status: 'generated' });
    }
    const items = [...manual, ...merged.values()];
    const text = buildCopyText(items);
    if (!text) return;
    await finishCopy(text);
  }

  function pulseCopied() {
    if (!els.copyBtn) return;
    els.copyBtn.dataset.copied = '1';
    els.copyBtn.textContent = 'Скопировано!';
    setTimeout(() => {
      delete els.copyBtn.dataset.copied;
      updatePanel();
    }, 900);
  }

  function clearAll(forceDom = false, silent = false) {
    selected.clear();
    if (forceDom) {
      document.querySelectorAll('td.copyable .copy-badge').forEach(b => { b.style.display = 'none'; });
      document.querySelectorAll('tr.copy-selected').forEach(tr => tr.classList.remove('copy-selected'));
    } else {
      applyHighlights();
    }
    renderList();
    updatePanel();
    if (!silent) emit('clear');
  }

  // ---------- inline-список выбранного ----------
  function renderList() {
    if (!els.list) return;
    if (selected.size === 0) {
      els.list.innerHTML = '<div class="copy-empty">Пока ничего не выбрано — кликайте по наименованиям в результатах поиска.</div>';
      return;
    }

    const rows = [];
    selected.forEach((item, key) => {
      const title = escapeHtml(item.name);
      const art = escapeHtml(item.sku);
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      const comment = escapeAttr(item.comment || '');
      const keyAttr = escapeAttr(key);
      const badge = statusBadge(item);
      const isGenerated = item.source === 'shield';
      const commentView = item.comment && String(item.comment).trim()
        ? `<div class="copy-row__comment-view">${escapeHtml(item.comment)}</div>`
        : '';

      rows.push(`
        <div class="copy-row${isGenerated ? ' copy-row--generated' : ''}" data-key="${keyAttr}" role="listitem">
          <div class="copy-row__main">
            <div class="copy-row__title">${title}</div>
            <div class="copy-row__meta">
              <span class="copy-row__art">${art}</span>
              ${badge}
            </div>
            ${commentView}
          </div>
          <div class="copy-row__controls">
            <div class="copy-stepper" aria-label="Количество">
              <button type="button" class="copy-qty-btn" data-action="minus" data-key="${keyAttr}" aria-label="Уменьшить количество">−</button>
              <input type="number" class="copy-qty-input" data-key="${keyAttr}" min="1" max="999" step="1" value="${qty}" aria-label="Количество">
              <button type="button" class="copy-qty-btn" data-action="plus" data-key="${keyAttr}" aria-label="Увеличить количество">+</button>
            </div>
            <input type="text" class="copy-comment-input" data-key="${keyAttr}" maxlength="240" placeholder="Комментарий" value="${comment}" aria-label="Комментарий">
            <button type="button" class="copy-remove" data-action="remove" data-key="${keyAttr}" title="Убрать из выбора">×</button>
          </div>
        </div>
      `);
    });
    els.list.innerHTML = rows.join('');
  }

  function statusBadge(item) {
    if (item.source === 'shield') {
      return '<span class="copy-status copy-status--generated" title="Добавлено подбором щита">подбор щита</span>';
    }
    if (item.status === 'in') {
      return '<span class="copy-status copy-status--in" title="Учитывается в подборе щита">в щит</span>';
    }
    if (item.status === 'separate') {
      return '<span class="copy-status copy-status--separate" title="Не входит в щит и будет скопировано отдельно">отдельно</span>';
    }
    return '';
  }

  function findCell(sku, name) {
    return Array.from(document.querySelectorAll('td.copyable[data-sku]')).find(c => {
      const d = cellCopyData(c);
      return d.sku === sku && d.name === name;
    });
  }

  function updateItem(key, patch, opts) {
    const item = selected.get(key);
    if (!item) return false;
    Object.assign(item, patch || {});
    if (opts?.emit !== false) emit('update');
    updatePanel();
    if (expanded) renderList();
    return true;
  }

  function setQty(key, value) {
    const item = selected.get(key);
    if (!item) return;
    const qty = Math.max(1, Math.min(999, parseInt(value, 10) || 1));
    if (item.qty === qty) return;
    item.qty = qty;
    updatePanel();
    if (expanded) renderList();
    emit('qty');
  }

  function changeQty(key, delta) {
    const item = selected.get(key);
    if (!item) return;
    const next = Math.max(1, Math.min(999, (parseInt(item.qty, 10) || 1) + delta));
    if (next === item.qty) return;
    item.qty = next;
    updatePanel();
    if (expanded) renderList();
    emit('qty');
  }

  function setComment(key, value) {
    const item = selected.get(key);
    if (!item) return;
    item.comment = String(value || '');
    // Комментарий не влияет на расчёт/вывод — перерисовывать список не нужно.
  }

  function setStatus(key, status) {
    const item = selected.get(key);
    if (!item) return;
    item.status = status || '';
    if (expanded) renderList();
  }

  function setStatuses(map) {
    let changed = false;
    selected.forEach((item, key) => {
      if (item.source === 'shield') return;
      const next = map && map.has ? (map.get(key) || '') : ((map && map[key]) || '');
      if (item.status !== next) {
        item.status = next;
        changed = true;
      }
    });
    if (changed && expanded) renderList();
  }

  function removeByKey(key) {
    if (!key || !selected.has(key)) return;
    const { sku, name } = selected.get(key);
    selected.delete(key);
    const cell = findCell(sku, name);
    if (cell) markCell(cell);
    updatePanel();
    if (expanded) renderList();
    emit('remove');
  }

  function getItems() {
    const items = [];
    selected.forEach((item, key) => {
      items.push({
        key,
        sku: item.sku,
        name: item.name,
        qty: Math.max(1, parseInt(item.qty, 10) || 1),
        comment: item.comment || '',
        source: item.source || 'manual',
        status: item.status || '',
      });
    });
    return items;
  }

  function replaceShieldItems(items, opts) {
    // Удаляем ранее сгенерированные позиции, ручной выбор не трогаем.
    for (const [key, item] of Array.from(selected.entries())) {
      if (item.source === 'shield') selected.delete(key);
    }
    const merged = new Map();
    for (const raw of Array.isArray(items) ? items : []) {
      if (!raw) continue;
      const sku = String(raw.sku != null ? raw.sku : raw.article || '').trim();
      const name = String(raw.name || '').trim();
      const qty = Math.max(1, parseInt(raw.qty, 10) || 1);
      if (!sku || !name) continue;
      const key = keyOf(sku, name);
      if (merged.has(key)) {
        merged.get(key).qty += qty;
      } else {
        merged.set(key, { sku, name, qty, comment: '', source: 'shield', status: 'generated' });
      }
    }
    for (const [key, item] of merged) {
      // Если пользователь вручную выбрал тот же артикул, не затираем его
      // ручную запись (комментарий/источник) сгенерированной.
      if (selected.has(key) && selected.get(key).source !== 'shield') continue;
      selected.set(key, item);
    }
    updatePanel();
    if (expanded) renderList();
    if (opts?.emit !== false) emit('shield-items');
    return merged.size;
  }

  function setCopyHint(hint) {
    copyHint = String(hint || '');
    updatePanel();
  }

  // ---------- utils ----------
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function escapeAttr(s) {
    return escapeHtml(s);
  }

  function pluralRu(n, one, few, many) {
    n = Math.abs(n) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 === 1) return one;
    if (n1 >= 2 && n1 <= 4) return few;
    return many;
  }

  function selectAllVisible(max = 200) {
    const cells = Array.from(document.querySelectorAll('#resultsBody td.copyable[data-sku][data-name]')).slice(0, max);
    for (const cell of cells) {
      const { sku, name } = cellCopyData(cell);
      if (!sku || !name) continue;
      const key = keyOf(sku, name);
      if (!selected.has(key)) {
        selected.set(key, { sku, name, qty: 1, comment: '', source: 'manual', status: '' });
      }
      markCell(cell);
    }
    updatePanel();
    if (expanded) renderList();
    emit('select');
  }

  // ---------- init/UI ----------
  function bindUI() {
    els.switch = document.getElementById('copyModeSwitch');
    els.panel = document.getElementById('copyPanel');
    els.toggle = document.getElementById('copyToggle');
    els.body = document.getElementById('copyBody');
    els.count = document.getElementById('copyCount');
    els.countMeta = document.getElementById('copyCountMeta');
    els.copyBtn = document.getElementById('copyDo');
    els.clearBtn = document.getElementById('copyClear');
    els.dinBtn = document.getElementById('copyDIN');
    els.list = document.getElementById('copyList');
    els.panelLeft = document.querySelector('.copy-panel-left');
    els.selectAllBtn = document.getElementById('copySelectAll');

    els.selectAllBtn && els.selectAllBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (!isOn()) return;
      selectAllVisible(200);
    });

    if (els.switch) {
      els.switch.checked = false;
      els.switch.addEventListener('change', () => setOn(els.switch.checked));
    }

    els.copyBtn && els.copyBtn.addEventListener('click', copyAll);
    els.clearBtn && els.clearBtn.addEventListener('click', () => clearAll(false, false));
    els.toggle && els.toggle.addEventListener('click', (e) => {
      e.preventDefault();
      if (!isOn()) return;
      setExpanded(!expanded);
    });

    if (els.list) {
      els.list.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const key = btn.getAttribute('data-key');
        const action = btn.getAttribute('data-action');
        if (action === 'remove') removeByKey(key);
        else if (action === 'minus') changeQty(key, -1);
        else if (action === 'plus') changeQty(key, 1);
      });
      els.list.addEventListener('change', (e) => {
        const target = e.target;
        if (target.classList.contains('copy-qty-input')) {
          setQty(target.getAttribute('data-key'), target.value);
        } else if (target.classList.contains('copy-comment-input')) {
          setComment(target.getAttribute('data-key'), target.value);
        }
      });
      els.list.addEventListener('input', (e) => {
        const target = e.target;
        if (target.classList.contains('copy-comment-input')) {
          setComment(target.getAttribute('data-key'), target.value);
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      const ctrlOrCmd = e.ctrlKey || e.metaKey;
      if (ctrlOrCmd && e.key === 'Enter' && isOn()) {
        e.preventDefault();
        copyAll();
      }
    });

    document.addEventListener('results:rendered', () => {
      if (!isOn() && selected.size === 0) return;
      applyHighlights();
    });

    updatePanel();
    applyHighlights();
    document.body.classList.remove('copy-mode');
  }

  function init() {
    selected.clear();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindUI);
    } else {
      bindUI();
    }
  }

  window.CopyMode = {
    isOn,
    setOn,
    toggleFromCell,
    applyHighlights,
    getItems,
    updateItem,
    setQty,
    setComment,
    setStatus,
    setStatuses,
    removeByKey,
    replaceShieldItems,
    copyAll,
    copyWithShield,
    clearAll,
    expand,
    collapse,
    toggleExpanded: () => setExpanded(!expanded),
    isExpanded,
    setCopyHint,
    render: renderList,
  };

  init();
})();
