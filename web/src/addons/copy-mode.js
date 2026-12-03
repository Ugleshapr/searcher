/* addons/copy-mode.js — режим COPY без localStorage + выпадающий список выбранных */
(function () {
  /** @type {Map<string,{sku:string,name:string}>} */
  const selected = new Map(); // key = `${sku}|||${name}`

  const els = {
    switch: null,
    panel: null,
    count: null,
    copyBtn: null,
    clearBtn: null,
    list: null,
    panelLeft: null,
    selectAllBtn: null,
  };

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

  function isOn() {
    return !!(els.switch && els.switch.checked);
  }
  function setOn(on) {
  if (!els.switch) return;
  els.switch.checked = !!on;

// WHATSNEW: маяк состояния на <body>
if (on) document.body.classList.add('copy-mode');
else    document.body.classList.remove('copy-mode');


  if (!on) {
    // при отключении — полностью очистить выбор и убрать бейджи/панель
    clearAll(true);           // сброс selected, снятие бейджей, скрыть список
  } else {
    updatePanel();        // показать панель
    applyHighlights();
  }

  // на всякий случай синхронизируем состояние панели и таблицы
  updatePanel(); // при OFF всё уже очищено
}

function updatePanel() {

  const n = selected.size;

  if (els.count) els.count.textContent = `Выбрано: ${n}`;

  if (els.copyBtn) {
    // если сейчас показываем «Скопировано!» — не трогаем текст
    if (els.copyBtn.dataset.copied !== '1') {
      const word = pluralRu(n, 'строку', 'строки', 'строк');
      els.copyBtn.textContent = n > 0 ? `Копировать ${n} ${word}` : 'Копировать';
    }
  }

  if (!els.panel) return;
  if (isOn()) {
    els.panel.classList.remove('hidden');
    els.panel.setAttribute('aria-hidden', 'false');
  } else {
    els.panel.classList.add('hidden');
    els.panel.setAttribute('aria-hidden', 'true');
    hideList();
  }
}


  function toggleFromCell(cell) {
    if (!isOn()) return;  // защита: вне режима COPY ничего не делаем
    const { sku, name } = cellCopyData(cell);
    if (!sku || !name) return;

    const k = keyOf(sku, name);
    if (selected.has(k)) {
      selected.delete(k);
    } else {
      selected.set(k, { sku, name });
    }
    markCell(cell);
    updatePanel();
    if (!isListHidden()) renderList(); // если список открыт — обновим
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
  // если режим выключен и выбор пуст, вообще ничего не делаем
  if (!isOn() && selected.size === 0) return;

  document.querySelectorAll('td.copyable[data-sku][data-name]').forEach(markCell);
  updatePanel();
}

  async function copyAll() {
    if (!selected.size) return;

    const lines = [];
    selected.forEach(({ sku, name }) => {
      const safeName = String(name).replace(/[\t\r\n]+/g, ' ').trim();
      const safeSku = String(sku).replace(/[\t\r\n]+/g, '').trim();
      lines.push(`${safeName}\t${safeSku}`);
    });
    const text = lines.join('\n');

    try {
      await navigator.clipboard.writeText(text);
      pulseCopied();
      clearAll();
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
      pulseCopied();
      clearAll();
    }
  }

  function pulseCopied() {
  if (!els.copyBtn) return;
  els.copyBtn.dataset.copied = '1';
  els.copyBtn.textContent = 'Скопировано!';
  setTimeout(() => {
    delete els.copyBtn.dataset.copied;
    updatePanel(); // вернём «Копировать …»
  }, 900);
}



  function clearAll(forceDom = false) {
  selected.clear();
  if (forceDom) {
    document.querySelectorAll('td.copyable .copy-badge').forEach(b => b.style.display = 'none');
    document.querySelectorAll('tr.copy-selected').forEach(tr => tr.classList.remove('copy-selected'));
  } else {
    applyHighlights();
  }
  renderList();  // очистить выпадающий список, если открыт
  hideList();
  // гарантированно обновить счётчик и текст кнопки
  updatePanel();
}


  // ---------- выпадающий список ----------
  function isListHidden() {
    return !els.list || els.list.classList.contains('hidden');
  }
  function showList() {
    if (!els.list) return;
    renderList();
    els.list.classList.remove('hidden');
    els.list.setAttribute('aria-hidden', 'false');
    // клик вне — закрыть
    setTimeout(() => {
      document.addEventListener('click', onDocClick, { capture: true, once: true });
    }, 0);
  }
  function hideList() {
    if (!els.list) return;
    els.list.classList.add('hidden');
    els.list.setAttribute('aria-hidden', 'true');
  }
  function onDocClick(e) {
    if (!els.list || isListHidden()) return;
    const within = els.list.contains(e.target) || els.count.contains(e.target);
    if (!within) hideList();
  }
  function toggleList() {
    if (isListHidden()) showList(); else hideList();
  }
  function renderList() {
    if (!els.list) return;
    if (selected.size === 0) {
      els.list.innerHTML = `<div class="copy-list-item"><span class="copy-list-title">Список пуст</span></div>`;
      return;
    }
    const rows = [];
    selected.forEach(({sku, name}) => {
      const title = escapeHtml(name);
      const art = escapeHtml(sku);
      const key = escapeAttr(keyOf(sku, name));
      rows.push(`
        <div class="copy-list-item" data-key="${key}">
          <div>
            <span class="copy-list-title">${title}</span>
            <span class="copy-list-article">${art}</span>
          </div>
          <button type="button" class="copy-remove" data-key="${key}" title="Убрать из выбора">🗑</button>
        </div>
      `);
    });
    els.list.innerHTML = rows.join('');
  }

  function removeByKey(key) {
    if (!key) return;
    if (!selected.has(key)) return;
    const { sku, name } = selected.get(key);
    selected.delete(key);

    // снять подсветку в таблице, если элемент виден
    const cell = Array.from(document.querySelectorAll('td.copyable[data-sku]')).find(c => {
      const d = cellCopyData(c);
      return d.sku === sku && d.name === name;
    });
    if (cell) markCell(cell);

    updatePanel();
    renderList();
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
    return String(s).replace(/"/g, '&quot;');
  }
  
  function pluralRu(n, one, few, many) {
  n = Math.abs(n) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return many;      // 11–19
  if (n1 === 1) return one;               // 1, 21, 31...
  if (n1 >= 2 && n1 <= 4) return few;     // 2–4, 22–24...
  return many;                            // 0, 5–9, 10–20, 25–30...
}

function selectAllVisible(max = 200) {
  // Берём только то, что реально отрисовано в таблице сейчас
  const cells = Array.from(document.querySelectorAll('#resultsBody td.copyable[data-sku][data-name]')).slice(0, max);
  for (const cell of cells) {
    const { sku, name } = cellCopyData(cell);
    if (!sku || !name) continue;
    selected.set(keyOf(sku, name), { sku, name });
    markCell(cell);
  }
  updatePanel();
  if (!isListHidden()) renderList();
}


  function cssEscape(s) {
    // минимальный эскейп для селектора атрибута
    return String(s).replace(/(["\\])/g, '\\$1');
  }

  // ---------- init/UI ----------
  function bindUI() {
    els.switch    = document.getElementById('copyModeSwitch');
    els.panel     = document.getElementById('copyPanel');
    els.count     = document.getElementById('copyCount');
    els.copyBtn   = document.getElementById('copyDo');
    els.clearBtn  = document.getElementById('copyClear');
    els.list      = document.getElementById('copyList');
    els.panelLeft = document.querySelector('.copy-panel-left');
    els.selectAllBtn = document.getElementById('copySelectAll');
els.selectAllBtn && els.selectAllBtn.addEventListener('click', (e) => {
  e.preventDefault();
  if (!isOn()) return;      // доступно только когда COPY включён
  selectAllVisible(200);    // как просил — не более 200
});


    if (els.switch) {
      // по умолчанию режим выключен на каждой загрузке
      els.switch.checked = false;
      els.switch.addEventListener('change', () => setOn(els.switch.checked));
    }

    els.copyBtn  && els.copyBtn.addEventListener('click', copyAll);
    els.clearBtn && els.clearBtn.addEventListener('click', clearAll);

    // клик по "Выбрано: N" — открыть/закрыть список
    els.count && els.count.addEventListener('click', (e) => {
      e.preventDefault();
      if (!isOn()) return; // список доступен только в режиме COPY
      toggleList();
    });

    // делегат удаления
    els.list && els.list.addEventListener('click', (e) => {
      const btn = e.target.closest('.copy-remove');
      if (!btn) return;
      const key = btn.getAttribute('data-key');
      removeByKey(key);
    });

    // горячая клавиша: Ctrl/Cmd + Enter — копировать
    document.addEventListener('keydown', (e) => {
      const ctrlOrCmd = e.ctrlKey || e.metaKey;
      if (ctrlOrCmd && e.key === 'Enter' && isOn()) {
        e.preventDefault();
        copyAll();
      }
    });

    // перерисовка результатов — обновить подсветку
    document.addEventListener('results:rendered', () => {
  if (!isOn() && selected.size === 0) return;
  applyHighlights();
});

    updatePanel();
    applyHighlights();
   document.body.classList.remove('copy-mode');
  }

  function init() {
    // Никакого localStorage: каждую загрузку начинаем с пустого выбора и COPY=OFF
    selected.clear();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindUI);
    } else {
      bindUI();
    }
  }

  window.CopyMode = { isOn, toggleFromCell, applyHighlights };

  init();
})();

