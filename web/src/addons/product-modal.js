(function () {
  'use strict';

  let _modalEl = null;
  let _currentData = null;
  let _allGroups = [];
  let _specMap = null;
  let _valuesCache = null;
  let _currentSpecRows = [];
  let _currentDesignation = null;
  let _currentTnved = '';
  let _currentMpt = '';
  let _activeTab = 'specs';

  const escapeHTML = s => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const unquote = s => String(s ?? '').replace(/^'+|'+$/g, '').trim();

  // --- IndexedDB Cache Helpers ---
  const SPECS_DB_NAME = 'keaz_specs_cache';
  const SPECS_STORE = 'specs';
  const SPECS_CACHE_VERSION =
    document.documentElement.getAttribute('data-app-version') || '0';
  const KEY_SPEC_MAP = `spec_map:${SPECS_CACHE_VERSION}`;
  const KEY_SPEC_VALUES = `spec_values:${SPECS_CACHE_VERSION}`;

  function openIDB() {
    return new Promise(resolve => {
      if (typeof window === 'undefined' || !window.indexedDB) return resolve(null);
      const req = indexedDB.open(SPECS_DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(SPECS_STORE)) {
          req.result.createObjectStore(SPECS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  async function idbGet(key) {
    try {
      const db = await openIDB();
      if (!db) return null;
      return new Promise(resolve => {
        const tx = db.transaction(SPECS_STORE, 'readonly');
        const req = tx.objectStore(SPECS_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  async function idbSet(key, val) {
    try {
      const db = await openIDB();
      if (!db) return;
      const tx = db.transaction(SPECS_STORE, 'readwrite');
      tx.objectStore(SPECS_STORE).put(val, key);
    } catch (_) {}
  }

  async function ensureSpecsData() {
    // 1. Словарь названий параметров (_specMap)
    if (!_specMap) {
      const cachedMap = await idbGet(KEY_SPEC_MAP);
      if (cachedMap) {
        _specMap = new Map(Object.entries(cachedMap));
      } else {
        try {
          const resp = await fetch(
            `src/addons/products_spec.json?v=${encodeURIComponent(SPECS_CACHE_VERSION)}`
          );
          if (resp.ok) {
            const json = await resp.json();
            _specMap = new Map(Object.entries(json));
            idbSet(KEY_SPEC_MAP, json);
          }
        } catch (e) {
          console.warn('[ProductModal] fetch products_spec.json fallback:', e);
        }
      }
    }

    // 2. База характеристик (_valuesCache)
    if (!_valuesCache) {
      const cachedVals = await idbGet(KEY_SPEC_VALUES);
      if (cachedVals && typeof cachedVals === 'object') {
        _valuesCache = cachedVals;
      } else if (typeof window.DecompressionStream === 'function') {
        try {
          const resp = await fetch(
            `src/addons/products_spec_values.json.gz?v=${encodeURIComponent(SPECS_CACHE_VERSION)}`
          );
          if (resp.ok) {
            const ds = new DecompressionStream('gzip');
            const decompressed = resp.body.pipeThrough(ds);
            _valuesCache = await new Response(decompressed).json();
            idbSet(KEY_SPEC_VALUES, _valuesCache);
          }
        } catch (e) {
          console.warn('[ProductModal] DecompressionStream load fallback:', e);
        }
      }
    }
  }

  function showToast(text = 'Скопировано в буфер') {
    let toast = document.getElementById('pmToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'pmToast';
      toast.className = 'pm-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.classList.add('is-show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('is-show'), 1200);
  }

  function createModalDOM() {
    if (_modalEl) return;

    _modalEl = document.createElement('div');
    _modalEl.className = 'pm-overlay';
    _modalEl.innerHTML = `
      <div class="pm-backdrop"></div>
      <div class="pm-window" role="dialog" aria-modal="true">
        <div class="pm-header">
          <div class="pm-header-top">
            <div class="pm-title-block">
              <h2 class="pm-title" id="pmTitle">Загрузка…</h2>
              <div class="pm-meta-bar">
                <span class="pm-art-badge" id="pmArtBadge" title="Нажмите, чтобы скопировать артикул">
                  Артикул: <span id="pmArt">…</span> 📋
                </span>
                <span class="pm-status-badge" id="pmCountBadge">0 параметров</span>
                <span class="pm-tnved-badge" id="pmTnvedBadge" hidden title="Нажмите, чтобы скопировать код ТН ВЭД">
                  ТН ВЭД: <span id="pmTnved">…</span> 📋
                </span>
                <span class="pm-tnved-badge pm-mpt-badge" id="pmMptBadge" hidden title="Нажмите, чтобы скопировать номер реестровой записи МПТ">
                  Реестр МПТ: <span id="pmMpt">…</span> 📋
                </span>
              </div>
            </div>
            <div class="pm-actions">
              <button type="button" class="pm-btn" id="pmCopyAllBtn" title="Скопировать все характеристики товара">
                📋 Копировать все
              </button>
              <button type="button" class="pm-btn-close" id="pmCloseBtn" title="Закрыть (Esc)">✕</button>
            </div>
          </div>
          <div class="pm-tabs" id="pmTabs" role="tablist" aria-label="Разделы товара">
            <button type="button" class="pm-tab is-active" data-pm-tab="specs" role="tab" aria-selected="true">Характеристики</button>
            <button type="button" class="pm-tab" data-pm-tab="designation" role="tab" aria-selected="false" id="pmTabDesignation" hidden>Обозначения</button>
          </div>
          <div class="pm-toolbar" id="pmSpecsToolbar">
            <input type="search" class="pm-search-input" id="pmSearchInput" placeholder="Поиск по параметрам товара…" />
            <button type="button" class="pm-search-clear" id="pmSearchClear">×</button>
          </div>
        </div>
        <div class="pm-body" id="pmBody">
          <!-- Группы характеристик в 2 ряда/колонки -->
        </div>
      </div>
    `;

    document.body.appendChild(_modalEl);

    // Закрытие строго по крестику
    _modalEl.querySelector('#pmCloseBtn').addEventListener('click', close);

    // Копирование артикула
    _modalEl.querySelector('#pmArtBadge').addEventListener('click', () => {
      const art = _currentData?.art || '';
      if (art) {
        navigator.clipboard.writeText(art).then(() => showToast(`Артикул ${art} скопирован`));
      }
    });

    // Копирование кода ТН ВЭД
    _modalEl.querySelector('#pmTnvedBadge').addEventListener('click', () => {
      if (!_currentTnved) return;
      navigator.clipboard.writeText(_currentTnved).then(() => showToast(`ТН ВЭД ${_currentTnved} скопирован`));
    });

    // Копирование номера реестровой записи МПТ
    _modalEl.querySelector('#pmMptBadge').addEventListener('click', () => {
      if (!_currentMpt) return;
      navigator.clipboard.writeText(_currentMpt).then(() => showToast(`Реестр МПТ ${_currentMpt} скопирован`));
    });

    // Вкладки «Характеристики / Обозначения»
    _modalEl.querySelector('#pmTabs').addEventListener('click', e => {
      const btn = e.target.closest('.pm-tab');
      if (!btn || btn.hidden) return;
      switchTab(btn.dataset.pmTab || 'specs');
    });

    // Копирование всех параметров
    _modalEl.querySelector('#pmCopyAllBtn').addEventListener('click', copyAllSpecs);

    // Поиск по параметрам
    const searchInput = _modalEl.querySelector('#pmSearchInput');
    const searchClear = _modalEl.querySelector('#pmSearchClear');

    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      searchClear.classList.toggle('is-visible', !!q);
      filterGroups(q);
    });

    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      searchClear.classList.remove('is-visible');
      filterGroups('');
      searchInput.focus();
    });

    // Копирование пары "Параметр \t Значение" по клику на любую строку
    _modalEl.querySelector('#pmBody').addEventListener('click', e => {
      const row = e.target.closest('.pm-row');
      if (!row) return;
      const k = row.dataset.key || '';
      const v = row.dataset.val || '';
      if (k || v) {
        navigator.clipboard.writeText(`${k}\t${v}`).then(() => showToast(`Скопировано: ${k}`));
      }
    });

    // Копирование всей группы по двойному клику на её заголовок
    _modalEl.querySelector('#pmBody').addEventListener('dblclick', e => {
      const title = e.target.closest('.pm-group-title');
      if (!title) return;
      e.preventDefault();

      const group = title.closest('.pm-group');
      if (!group) return;

      const name = title.querySelector('span')?.textContent?.trim() || '';
      const lines = [...group.querySelectorAll('.pm-row')].map(
        tr => `${tr.dataset.key || ''}\t${tr.dataset.val || ''}`
      );
      if (!lines.length) return;

      const text = `[${name}]\n${lines.join('\n')}`;
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(`Группа «${name}» скопирована`))
        .catch(() => showToast('Не удалось скопировать группу'));
    });

    // Закрытие по Escape
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && _modalEl && _modalEl.classList.contains('is-open')) {
        close();
      }
    });
  }

  function filterGroups(query) {
    if (!_modalEl) return;
    const body = _modalEl.querySelector('#pmBody');

    if (!query) {
      renderGroups(_allGroups, body);
      return;
    }

    const filtered = [];
    for (const g of _allGroups) {
      const matchedItems = g.items.filter(it =>
        it.title.toLowerCase().includes(query) || it.value.toLowerCase().includes(query)
      );
      if (matchedItems.length > 0) {
        filtered.push({ ...g, items: matchedItems });
      }
    }

    renderGroups(filtered, body);
  }

  function createGroupCard(g) {
    const gEl = document.createElement('div');
    gEl.className = 'pm-group';
    gEl.innerHTML = `
      <div class="pm-group-title" title="Двойной клик — скопировать группу">
        <span>${escapeHTML(g.group_name)}</span>
        <span class="pm-group-pill">${g.items.length}</span>
      </div>
    `;

    const table = document.createElement('table');
    table.className = 'pm-table';
    const tbody = document.createElement('tbody');

    for (const it of g.items) {
      const tr = document.createElement('tr');
      tr.className = 'pm-row';
      tr.dataset.key = it.title;
      tr.dataset.val = it.value;
      tr.title = 'Нажмите, чтобы скопировать';
      tr.innerHTML = `
        <td class="pm-cell-key">${escapeHTML(it.title)}</td>
        <td class="pm-cell-val">${escapeHTML(it.value)}</td>
      `;
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    gEl.appendChild(table);
    return gEl;
  }

  function renderGroups(groups, container) {
    container.innerHTML = '';

    if (!groups.length) {
      container.innerHTML = '<div class="pm-empty-state">Характеристики не найдены</div>';
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'pm-grid';

    const colLeft = document.createElement('div');
    colLeft.className = 'pm-col pm-col-left';

    const colRight = document.createElement('div');
    colRight.className = 'pm-col pm-col-right';

    // Балансируем группы по высоте двух колонок
    let countLeft = 0;
    let countRight = 0;

    for (const g of groups) {
      const gEl = createGroupCard(g);
      const weight = g.items.length + 3; // Число строк + шапка
      if (countLeft <= countRight) {
        colLeft.appendChild(gEl);
        countLeft += weight;
      } else {
        colRight.appendChild(gEl);
        countRight += weight;
      }
    }

    grid.appendChild(colLeft);
    grid.appendChild(colRight);
    container.appendChild(grid);
  }

  function switchTab(tab) {
    if (!_modalEl) return;
    const tabBtn = _modalEl.querySelector('#pmTabDesignation');
    if (tab === 'designation' && (!_currentDesignation || !tabBtn || tabBtn.hidden)) {
      tab = 'specs';
    }
    _activeTab = tab;

    _modalEl.querySelectorAll('.pm-tab').forEach(btn => {
      const active = (btn.dataset.pmTab || 'specs') === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    const toolbar = _modalEl.querySelector('#pmSpecsToolbar');
    if (toolbar) toolbar.hidden = tab !== 'specs';

    const body = _modalEl.querySelector('#pmBody');
    if (!body) return;
    body.classList.remove('pm-body--designation');

    if (tab === 'specs') {
      const searchInput = _modalEl.querySelector('#pmSearchInput');
      const q = (searchInput?.value || '').trim().toLowerCase();
      if (q) filterGroups(q);
      else renderGroups(_allGroups, body);
    } else {
      renderDesignation(body);
    }
    body.scrollTop = 0;
  }

  function bindDesignationHover(container) {
    const root = container?.querySelector('.pm-designation');
    if (!root) return;
    const scrollArea = root.querySelector('.pm-des-scroll');
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    const clearActive = () => {
      root.querySelectorAll('.pm-des-part.is-active, .pm-des-option.is-active').forEach(el => {
        el.classList.remove('is-active');
      });
    };

    const activate = (row, line, scrollToOption = false) => {
      clearActive();
      root.querySelectorAll(`.pm-des-part[data-row="${row}"][data-line="${line}"]`).forEach(el => {
        el.classList.add('is-active');
      });
      const options = root.querySelectorAll(`.pm-des-option[data-row="${row}"][data-line="${line}"]`);
      options.forEach(el => el.classList.add('is-active'));

      if (scrollToOption && scrollArea && options.length) {
        const option = options[0];
        const areaRect = scrollArea.getBoundingClientRect();
        const optRect = option.getBoundingClientRect();
        const pad = 18;
        if (optRect.top < areaRect.top + pad || optRect.bottom > areaRect.bottom - pad) {
          const centered = scrollArea.scrollTop
            + (optRect.top - areaRect.top)
            - (scrollArea.clientHeight - optRect.height) / 2;
          scrollArea.scrollTo({
            top: Math.max(0, centered),
            behavior: reduceMotion ? 'auto' : 'smooth',
          });
        }
      }
    };

    root.querySelectorAll('.pm-des-part').forEach(part => {
      const row = part.dataset.row;
      const line = part.dataset.line;
      part.addEventListener('mouseenter', () => activate(row, line, true));
      part.addEventListener('mouseleave', clearActive);
      part.addEventListener('focus', () => activate(row, line, true));
      part.addEventListener('blur', clearActive);
      part.addEventListener('click', e => {
        e.preventDefault();
        if (part.classList.contains('is-active')) clearActive();
        else activate(row, line, true);
      });
      part.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (part.classList.contains('is-active')) clearActive();
          else activate(row, line, true);
        }
      });
    });

    root.querySelectorAll('.pm-des-option').forEach(opt => {
      const row = opt.dataset.row;
      const line = opt.dataset.line;
      const hasToken = root.querySelector(`.pm-des-part[data-row="${row}"][data-line="${line}"]`);
      if (!hasToken) return;
      opt.addEventListener('mouseenter', () => activate(row, line, false));
      opt.addEventListener('mouseleave', clearActive);
    });
  }

  function renderDesignation(container) {
    const des = _currentDesignation;
    if (!container) return;
    container.classList.remove('pm-body--designation');
    if (!des) {
      container.innerHTML = '<div class="pm-empty-state">Обозначения не найдены</div>';
      return;
    }

    if (Array.isArray(des.rows) && des.rows.length) {
      const productName = _currentData?.name || `Товар ${_currentData?.art || ''}`;
      const detailed = window.DesignationMatcher?.matchRowsDetailed
        ? window.DesignationMatcher.matchRowsDetailed(des.rows, {
            productName,
            specs: _currentSpecRows || [],
          })
        : { selections: des.rows.map(() => -1), tokens: [] };
      const tokens = Array.isArray(detailed.tokens) ? detailed.tokens : [];

      let nameHtml = '';
      let pos = 0;
      for (const token of tokens) {
        if (
          token.start < pos ||
          token.end <= token.start ||
          token.end > productName.length
        ) {
          continue;
        }
        nameHtml += escapeHTML(productName.slice(pos, token.start));
        nameHtml += `<span class="pm-des-part" role="button" tabindex="0" data-row="${token.row}" data-line="${token.line}">${escapeHTML(productName.slice(token.start, token.end))}</span>`;
        pos = token.end;
      }
      nameHtml += escapeHTML(productName.slice(pos));

      const rowsHtml = des.rows.map((row, ri) => {
        const lines = Array.isArray(row.lines) ? row.lines : [];
        const optionsHtml = lines.map((line, li) => {
          const separator = li < lines.length - 1
            ? '<span class="pm-des-sep" aria-hidden="true">·</span>'
            : '';
          return `<span class="pm-des-option" data-row="${ri}" data-line="${li}">${escapeHTML(line.t || '')}</span>${separator}`;
        }).join('');
        return `
          <div class="pm-des-row" data-row="${ri}">
            <div class="pm-des-label">${escapeHTML(row.label || '')}</div>
            <div class="pm-des-options">${optionsHtml}</div>
          </div>`;
      }).join('');

      const safeFallback = des.html && window.ProductMeta?.sanitizeHtml
        ? window.ProductMeta.sanitizeHtml(des.html)
        : '';
      container.classList.add('pm-body--designation');
      container.innerHTML = `
        <div class="pm-designation">
          <div class="pm-des-head">
            <div class="pm-des-caption">Наименование</div>
            <div class="pm-des-name">${nameHtml}</div>
          </div>
          <div class="pm-des-scroll">
            <div class="pm-des-plain">${rowsHtml}</div>
            ${safeFallback ? `<details class="pm-des-more">
              <summary>Дополнительные таблицы</summary>
              <div class="pm-des-html">${safeFallback}</div>
            </details>` : ''}
          </div>
        </div>`;
      bindDesignationHover(container);
      return;
    }

    const safe = window.ProductMeta?.sanitizeHtml
      ? window.ProductMeta.sanitizeHtml(des.html || '')
      : '';
    container.innerHTML = `
      <div class="pm-designation pm-designation--html">
        ${des.intro ? `<div class="pm-des-intro">${escapeHTML(des.intro)}</div>` : ''}
        <div class="pm-des-html">${safe}</div>
      </div>`;
  }

  async function loadExtraForArt(art) {
    if (!window.ProductMeta) return;
    try {
      await window.ProductMeta.ensureLoaded();
      if (!_currentData || String(_currentData.art) !== String(art)) return;

      const info = window.ProductMeta.getProductInfo(art);
      _currentTnved = info?.tnved || '';
      _currentMpt = window.ProductMeta.getMptNumber?.(art) || '';

      const tnvedBadge = _modalEl?.querySelector('#pmTnvedBadge');
      const tnvedEl = _modalEl?.querySelector('#pmTnved');
      if (tnvedBadge && tnvedEl) {
        tnvedEl.textContent = _currentTnved;
        tnvedBadge.hidden = !_currentTnved;
      }

      const mptBadge = _modalEl?.querySelector('#pmMptBadge');
      const mptEl = _modalEl?.querySelector('#pmMpt');
      if (mptBadge && mptEl) {
        mptEl.textContent = _currentMpt;
        mptBadge.hidden = !_currentMpt;
      }

      const designation = info?.categoryId
        ? window.ProductMeta.getCategoryDesignation(info.categoryId)
        : null;
      const hasDesignation = Boolean(
        designation &&
        ((Array.isArray(designation.rows) && designation.rows.length) || designation.html)
      );
      _currentDesignation = hasDesignation ? designation : null;

      const tabBtn = _modalEl?.querySelector('#pmTabDesignation');
      if (tabBtn) tabBtn.hidden = !hasDesignation;
      const tabsEl = _modalEl?.querySelector('#pmTabs');
      if (tabsEl) tabsEl.hidden = !hasDesignation;

      if (!hasDesignation && _activeTab === 'designation') {
        switchTab('specs');
      } else if (hasDesignation && _activeTab === 'designation') {
        renderDesignation(_modalEl?.querySelector('#pmBody'));
      }
    } catch (err) {
      console.warn('[ProductModal] extra meta load failed:', err);
    }
  }

  function copyAllSpecs() {
    if (!_currentData || !_allGroups.length) return;
    const lines = [
      `Наименование:\t${_currentData.name || ''}`,
      `Артикул:\t${_currentData.art || ''}`,
      ...(_currentTnved ? [`Код ТН ВЭД:\t${_currentTnved}`] : []),
      ...(_currentMpt ? [`Реестр МПТ:\t${_currentMpt}`] : []),
      ''
    ];

    for (const g of _allGroups) {
      lines.push(`[${g.group_name}]`);
      for (const it of g.items) {
        lines.push(`${it.title}\t${it.value}`);
      }
      lines.push('');
    }

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      showToast('Все характеристики скопированы в буфер (Excel/TSV)');
    });
  }

  async function open({ art, name = '' }) {
    if (!art) return;
    createModalDOM();

    _currentData = { art: String(art).trim(), name: String(name).trim() };

    // Заголовок и артикул
    _modalEl.querySelector('#pmTitle').textContent = _currentData.name || `Товар ${_currentData.art}`;
    _modalEl.querySelector('#pmArt').textContent = _currentData.art;
    _modalEl.querySelector('#pmCountBadge').textContent = 'Загрузка…';
    _modalEl.querySelector('#pmSearchInput').value = '';
    _modalEl.querySelector('#pmSearchClear').classList.remove('is-visible');

    _activeTab = 'specs';
    _currentSpecRows = [];
    _currentDesignation = null;
    _currentTnved = '';
    _currentMpt = '';
    const tnvedBadgeReset = _modalEl.querySelector('#pmTnvedBadge');
    if (tnvedBadgeReset) tnvedBadgeReset.hidden = true;
    const mptBadgeReset = _modalEl.querySelector('#pmMptBadge');
    if (mptBadgeReset) mptBadgeReset.hidden = true;
    const tabDesignationReset = _modalEl.querySelector('#pmTabDesignation');
    if (tabDesignationReset) tabDesignationReset.hidden = true;
    const tabsReset = _modalEl.querySelector('#pmTabs');
    if (tabsReset) tabsReset.hidden = true;
    _modalEl.querySelectorAll('.pm-tab').forEach(btn => {
      const active = (btn.dataset.pmTab || 'specs') === 'specs';
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const toolbarReset = _modalEl.querySelector('#pmSpecsToolbar');
    if (toolbarReset) toolbarReset.hidden = false;

    const body = _modalEl.querySelector('#pmBody');
    body.classList.remove('pm-body--designation');
    body.innerHTML = '<div class="pm-empty-state">Загружаю параметры…</div>';

    // Открываем модалку
    _modalEl.classList.add('is-open');
    document.body.style.overflow = 'hidden';

    await ensureSpecsData();

    // Достаем спеки товара
    const specsForArt = (_valuesCache && _valuesCache[_currentData.art]) || [];
    const rows = [];
    const handledTargetSids = new Set();

    for (let i = 0; i < specsForArt.length; i++) {
      const rawSid = String(specsForArt[i][0]);
      const sid = window.SpecNormalizer ? window.SpecNormalizer.resolveSpecId(rawSid) : rawSid;
      if (handledTargetSids.has(sid)) continue;
      handledTargetSids.add(sid);

      const rawVal = specsForArt[i][1];
      const dict = (_specMap && _specMap.get(sid)) || {};
      const norm = window.SpecNormalizer
        ? window.SpecNormalizer.normalizeValue(rawVal, dict, sid)
        : { display: unquote(rawVal) };

      rows.push({
        spec_id: sid,
        title: unquote(dict.title || sid),
        value: norm.display || unquote(rawVal),
        group_id: dict.group_id ?? 999999,
        group_name: unquote(dict.group_name || 'Основные параметры')
      });
    }

    // Группировка
    const byGroup = new Map();
    for (const r of rows) {
      const gname = r.group_name || 'Без группы';
      if (!byGroup.has(gname)) {
        byGroup.set(gname, { group_name: gname, group_id: r.group_id, items: [] });
      }
      byGroup.get(gname).items.push(r);
    }

    // Сортировка групп и исключение группы "Классификация"
    _allGroups = Array.from(byGroup.values())
      .filter(g => g.group_name.toLowerCase() !== 'классификация')
      .sort((a, b) => (a.group_id ?? 999999) - (b.group_id ?? 999999))
      .map(g => ({
        ...g,
        items: g.items.sort((a, b) => a.title.localeCompare(b.title, 'ru'))
      }));

    _currentSpecRows = rows;

    const totalSpecs = _allGroups.reduce((acc, g) => acc + g.items.length, 0);
    _modalEl.querySelector('#pmCountBadge').textContent = `${totalSpecs} параметров`;

    renderGroups(_allGroups, body);
    body.scrollTop = 0;
    loadExtraForArt(_currentData.art);
  }

  function close() {
    if (_modalEl) {
      _modalEl.classList.remove('is-open');
      document.body.style.overflow = '';
    }
  }

  window.ProductModal = { open, close };
})();
