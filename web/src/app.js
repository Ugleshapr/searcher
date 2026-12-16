import { Normalizer } from './modules/core/Normalizer.js?v=V2.3.22';
import { DataLoader } from './modules/core/DataLoader.js';
import { SearchEngine } from './modules/core/SearchEngine.js?v=V2.3.22';
import { TableRenderer } from './modules/ui/TableRenderer.js?v=V2.3.4';
import { WhatsNew } from './modules/ui/WhatsNew.js?v=V2.2';
import { initAppVersionGuard } from './modules/ui/AppVersionGuard.js?v=V2.3.3';
import { AvailabilityService } from './addons/AvailabilityService.js';
import { debounce, pluralRu } from './modules/utils/helpers.js';
import { DbLoader } from './modules/utils/db_loader.js';
import {
  RANK_RULES,
  PAGE_SIZE,
  APP_VERSION,
} from './modules/utils/constants.js';

const escapeHTML = s =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

class PriceListSearchApp {
  constructor() {
    // Инициализация модулей
    this.normalizer = new Normalizer();
    this.dataLoader = new DataLoader(this.normalizer);
    this.searchEngine = new SearchEngine(this.normalizer, RANK_RULES);
    this.tableRenderer = new TableRenderer(this.normalizer);
    this.availabilityService = new AvailabilityService();

    // Состояние
    this.data = [];
    this.filteredData = [];
    this._page = 1;
    this._pageSize = PAGE_SIZE;
    this._preFilterData = []; // для фильтров
    this._wasmReady = false;
    this._searchReqId = 0;
    this._workerReqId = 0;
    this._workerCallbacks = new Map();
    this._loaderShowTimer = null;
    this._loaderHideTimer = null;
    this._loaderShownAt = 0;
    this._activeHint = null;
    this._activeHintBtn = null;

    // Инициализируем Web Worker для Rust WASM поиска с cache-busting
    this.wasmWorker = new Worker(new URL(`../worker.js?v=${APP_VERSION || '2.0'}`, import.meta.url), { type: 'module' });
    this.wasmWorker.onmessage = (e) => this._onWorkerMessage(e.data);

    this.initializeEventListeners();
    this.loadDefaultFile();
  }

  _callWorker(type, payload = {}) {
    return new Promise((resolve) => {
      const id = ++this._workerReqId;
      this._workerCallbacks.set(id, resolve);
      this.wasmWorker.postMessage({ type, payload, id });
    });
  }

  _onWorkerMessage(data) {
    const { type, id } = data;
    if (type === 'INIT_OK') {
      this._wasmReady = true;
      console.log(`[WASM] Движок инициализирован за ${data.loadTime} мс. Позиций: ${data.count}`);
      if (Array.isArray(data.allItems)) {
        this.data = data.allItems.map(it => this._preprocessItem(it));
        this.dataByArticle = new Map();
        for (const item of this.data) {
          this.dataByArticle.set(item['Артикул'], item);
        }
        if (window.App) {
          window.App.data = this.data;
          window.App.dataByArticle = this.dataByArticle;
        }
        if (window.Accessories && typeof window.Accessories.resetIndex === 'function') {
          window.Accessories.resetIndex();
        }
      }
      document.dispatchEvent(new CustomEvent('app:data-ready'));
    }
    const cb = this._workerCallbacks.get(id);
    if (cb) {
      this._workerCallbacks.delete(id);
      cb(data);
    }
  }

  _preprocessItem(item) {
    return {
      'Наименование': item.name,
      'Артикул': item.article,
      'Цена': item.price,
      'Документы': item.docs,
      'Характеристики': item.features,
      'Количество': String(item.quantity || 0),
      __name: item.name_norm || this.normalizer.normalizeForFuzzySearch(item.name || ''),
      __article: item.article_norm || this.normalizer.normalizeForFuzzySearch(item.article || ''),
      __name_delim: item.name_delim || this.normalizer.canonKeepDelims(item.name || ''),
      __article_delim: item.article_delim || this.normalizer.canonKeepDelims(item.article || ''),
      __price: this.dataLoader._formatPrice(item.price),
      __docs: this.dataLoader._parseDocs(item.docs),
      __featHtml: this.dataLoader._featuresToHtml(item.features),
      __qty: item.quantity || 0,
      __qtyHint: null
    };
  }

  async loadDefaultFile() {
    this._setGlobalLoader(true);
    try {
      this.dbLoader = new DbLoader(this.wasmWorker, (status) => {
        this._handleDbStatus(status);
      });
      await this.dbLoader.start();

      this.showSearchSection();
      this._fitResultsHeight();

      // Проверка на reload
      const nav =
        performance.getEntriesByType &&
        performance.getEntriesByType('navigation')[0];
      const isReload = nav
        ? nav.type === 'reload'
        : performance.navigation && performance.navigation.type === 1;

      if (isReload) {
        const input = document.getElementById('searchInput');
        if (input) input.value = '';
        this.filteredData = [];
        this._page = 1;
        this.displayResults();
      } else {
        document.dispatchEvent(new CustomEvent('results:rendered'));
      }

      // Сигнал для AppVersionGuard: база загружена, можно восстанавливать
      // поисковый запрос/скролл после принудительного обновления.
      document.dispatchEvent(new CustomEvent('app:ready'));
    } catch (e) {
      console.error('Инициализация базы не удалась:', e);
      this.showError(`Не удалось инициализировать базу данных\n${e.message}`);
    } finally {
      this._setGlobalLoader(false);
    }
  }

  _handleDbStatus(status) {
    const badge = document.getElementById('baseDateText');
    if (status.status === 'ready') {
      if (badge && status.version) {
        const v = status.version || {};
        const buildDate = [v.date, v.time].filter(Boolean).join(' ');
        badge.textContent = `База: ${v.date || ''}`;
        badge.parentElement?.setAttribute(
          'title',
          `Сборка базы: ${buildDate || '—'} · версия ${v.version || '—'}`
        );
      }
      this.showSearchSection();
      this._setGlobalLoader(false);
      // Если в поле ввода уже есть текст — повторим поиск по обновленной базе
      const query = (document.getElementById('searchInput')?.value || '').trim();
      if (query) this.performSearch();
    } else if (status.status === 'updating') {
      if (badge) {
        badge.textContent = 'Обновление базы…';
      }
    }
  }

  async performSearch() {
    if (document.body.classList.contains('is-filter-mode')) return;

    const query = (document.getElementById('searchInput')?.value || '').trim();

    if (!query) {
      this.filteredData = [];
      this._preFilterData = [];
      this._page = 1;
      this.displayResults();
      this.exposeGlobalAPI();
      return;
    }

    const isRzd = Boolean(window.RZDMode && typeof window.RZDMode.isOn === 'function' && window.RZDMode.isOn());

    if (isRzd) {
      // Режим поиска по прайс-листу РЖД (поиск строго по rzd.csv)
      const smartMode = Boolean(
        window.AppSettings?.smartSearch ??
        window.AppSettings?.relaxedSearch ??
        document.getElementById('relaxedSearch')?.checked
      );
      this.filteredData = this.searchEngine.search(this.data, query, { relaxed: smartMode });
      this.totalMatches = this.filteredData.length;
      this.matchingArticles = this.filteredData.map(it => it['Артикул']);
      if (window.App) {
        window.App.totalMatches = this.totalMatches;
        window.App.matchingArticles = this.matchingArticles;
      }
    } else if (this._wasmReady) {
      const currentReqId = ++this._searchReqId;
      const smartMode = Boolean(
        window.AppSettings?.smartSearch ??
        window.AppSettings?.relaxedSearch ??
        document.getElementById('relaxedSearch')?.checked
      );
      const res = await this._callWorker('SEARCH', { query, smartMode });
      if (currentReqId !== this._searchReqId) return; // Устаревший запрос при быстром наборе
      const articles = res.articles || res.allArticles || [];
      const dbMap = this.dataByArticle;
      if (dbMap && dbMap.size > 0) {
        this.filteredData = articles.map(art => dbMap.get(art)).filter(Boolean);
      } else if (Array.isArray(this.data) && this.data.length > 0) {
        const tempMap = new Map(this.data.map(it => [it['Артикул'], it]));
        this.dataByArticle = tempMap;
        this.filteredData = articles.map(art => tempMap.get(art)).filter(Boolean);
      } else {
        this.filteredData = articles.map(art => ({ 'Артикул': art, 'Наименование': 'Загрузка...' }));
      }
      this.totalMatches = this.filteredData.length;
      this.matchingArticles = articles;
      if (window.App) {
        window.App.totalMatches = this.totalMatches;
        window.App.matchingArticles = this.matchingArticles;
      }
    } else {
      const relaxed =
        window.AppSettings && window.AppSettings.relaxedSearch === true;
      this.filteredData = this.searchEngine.search(this.data, query, { relaxed });
    }

    this._preFilterData = this.filteredData.slice();
    this._page = 1;
    if (window.Withdrawn) {
      await window.Withdrawn.augment(this, query);
      this.totalMatches = this.filteredData.length;
      this.matchingArticles = this.filteredData.map(it => it['Артикул']);
      if (window.App) {
        window.App.totalMatches = this.totalMatches;
        window.App.matchingArticles = this.matchingArticles;
      }
    }
    this.displayResults();
  }

  dismissAllPopups() {
    // 0. Ленивая подсказка характеристик (создаётся по клику)
    this._hideFeatHint();

    // 1. Очищаем оторванные порталы dropdown (Документы, Аксессуары, Меню расчета цен)
    document.querySelectorAll('.dropdown-menu[data-portal="1"]').forEach(m => m.remove());

    // 2. Закрываем активные Bootstrap dropdown
    document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
    document.querySelectorAll('[data-bs-toggle="dropdown"][aria-expanded="true"]').forEach(b => {
      b.setAttribute('aria-expanded', 'false');
      b.classList.remove('show');
    });

    // 3. Закрываем и удаляем поповеры характеристик
    document.querySelectorAll('.popover').forEach(p => p.remove());
    if (window.bootstrap?.Popover) {
      document.querySelectorAll('[data-bs-toggle="popover"]').forEach(btn => {
        const inst = window.bootstrap.Popover.getInstance(btn);
        if (inst) {
          try {
            inst.dispose();
          } catch (_) {}
        }
      });
    }

    // 4. Удаляем зависшие тултипы
    document.querySelectorAll('.tooltip').forEach(t => t.remove());
  }

  displayResults() {
    this.dismissAllPopups();
    const resultsBody = document.getElementById('resultsBody');
    const resultsCount = document.getElementById('resultsCount');
    const rawQuery = (
      document.getElementById('searchInput')?.value || ''
    ).trim();
    const total = this.filteredData.length;

    // ДОБАВЬ ЭТУ СЕКЦИЮ:
    // Обновление кнопки фильтра
    const filterBtn = document.getElementById('filterToggle');
    if (filterBtn) {
      filterBtn.disabled = total === 0;
      filterBtn.title = total === 0 ? '' : 'Фильтровать результаты';
    }

    // Если результатов нет
    if (total === 0) {
      resultsBody.innerHTML = '';

      // ДОБАВЬ ПОКАЗ БАННЕРА "Найдено: 0 результатов"
      const banner = document.getElementById('stateBanner');
      const titleEl = document.getElementById('stateBannerTitle');
      const hintEl = document.getElementById('stateBannerHint');

      const isEmptyQuery = rawQuery.length === 0;

      if (banner && titleEl && hintEl) {
        if (isEmptyQuery) {
          banner.className = 'no-results no-results--empty text-center py-4';
          titleEl.textContent = 'Введите текст для поиска';
          hintEl.textContent = '';
        } else {
          banner.className = 'no-results text-center py-4';
          titleEl.textContent = 'По вашему запросу ничего не найдено';
          hintEl.textContent =
            'Попробуйте изменить условия поиска или проверьте правописание';
        }
        banner.style.display = 'block';
      }

      resultsCount.textContent = 'Ничего не найдено';
      this._renderShowMore(false);
      this._fitResultsHeight();
      this.exposeGlobalAPI();
      return;
    }

    // СКРОЙ БАННЕР если есть результаты
    const banner = document.getElementById('stateBanner');
    if (banner) {
      banner.style.display = 'none';
    }
    const query = (document.getElementById('searchInput')?.value || '').trim();
    const qAliased = this.normalizer.applyUZAliases(query);

    let highlightTokens = qAliased
      .split(/[^a-zA-Zа-яА-ЯёЁ0-9/]+/)
      .filter(Boolean)
      .filter(tok => this.normalizer.normalizeForFuzzySearch(tok).length >= 2)
      .slice(0, 18)
      .map(tok => this.normalizer.buildHomoglyphRegexToken(tok.slice(0, 64)));

    const hasMore = this.tableRenderer.render(
      this.filteredData,
      this._page,
      this._pageSize,
      highlightTokens,
      this.filteredData.length
    );

    this._renderShowMore(hasMore);
    this._fitResultsHeight();

    document.dispatchEvent(new CustomEvent('results:rendered'));

    if (!document.body.classList.contains('is-filter-mode')) {
      this._preFilterData = this.filteredData.slice();
    }
    this.exposeGlobalAPI();
  }

  _renderShowMore(show) {
    const footer = document.getElementById('resultsShowMore');
    if (!footer) return;

    if (document.body.classList.contains('is-filter-mode')) show = false;

    if (!show) {
      footer.innerHTML = '';
      return;
    }

    footer.innerHTML = `<button class="btn btn--primary" id="showMoreBtn">Показать ещё ${this._pageSize}</button>`;
    document.getElementById('showMoreBtn').onclick = () => {
      this._page += 1;
      setTimeout(() => this.displayResults(), 0);
    };
  }

  initializeEventListeners() {
    const input = document.getElementById('searchInput');
    const debounced = debounce(() => {
      // Запрещаем поиск при активном фильтре
      if (document.body.classList.contains('is-filter-mode')) return;
      this.performSearch();
    }, 200);

    if (input) {
      input.addEventListener('input', debounced);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') e.preventDefault();
      });
    }

    // Остальные обработчики (копирование, очистка, resize и т.д.)
    this._setupTableEvents();
    this._setupClearButton();
    this._setupResizeHandlers();
    this._setupDropdownHandlers();

    // Обработка закрытия фильтра
    document.addEventListener('filter:closed', () => {
      const input = document.getElementById('searchInput');
      if (input) {
        input.removeAttribute('disabled');
      }

      // Восстановление результатов
      if (this._preFilterData && this._preFilterData.length > 0) {
        this.filteredData = this._preFilterData.slice();
        this._page = 1;
        this.displayResults();
      }
    });

    // Обработка открытия фильтра
    document.addEventListener('filter:opened', () => {
      const input = document.getElementById('searchInput');
      if (input) {
        input.setAttribute('disabled', 'disabled');
      }

      // Сохранение текущих результатов
      this._preFilterData = this.filteredData.slice();
    });
  }

  _setupTableEvents() {
    const tbody = document.getElementById('resultsBody');
    if (!tbody) return;

    // Клик по ячейке для копирования (ЛКМ)
    tbody.addEventListener('click', async e => {
      const cell = e.target.closest('td.copyable');
      if (!cell) return;

      // COPY-режим трогаем как раньше
      if (window.CopyMode && window.CopyMode.isOn && window.CopyMode.isOn()) {
        e.preventDefault();
        window.CopyMode.toggleFromCell(cell);
        return;
      }

      let rawName = (cell.getAttribute('data-name') || '').trim();
      let article = (cell.getAttribute('data-sku') || '').trim();
      // У выведенной позиции с заменой копируем замену, а не исходный артикул.
      const replaceSku = (cell.getAttribute('data-replace-sku') || '').trim();
      const replaceName = (cell.getAttribute('data-replace-name') || '').trim();
      if (replaceSku) {
        article = replaceSku;
        rawName = replaceName || replaceSku;
      }

      if (!article) return;

      let tsv = '';
      if (window.AppSettings?.opreshMode === true) {
        tsv = article;
      } else {
        if (!rawName) return;
        const addLabel = window.AppSettings?.addArtLabel === true;
        tsv = addLabel
          ? `${rawName}\tартикул: ${article}`
          : `${rawName}\t${article}`;
      }

      try {
        await navigator.clipboard.writeText(tsv);
        const prev = cell.getAttribute('title') || '';
        cell.setAttribute('title', replaceSku ? 'Замена скопирована' : 'Скопировано');
        setTimeout(() => cell.setAttribute('title', prev), 800);
      } catch (err) {
        console.warn('Clipboard error:', err);
      }
    });

    // Вспомогательный метод открытия характеристик товара
    const openSpecsModal = (targetEl) => {
      const row = targetEl.closest('tr');
      if (!row) return;

      const btn = targetEl.closest('.info-circle');
      let art = (btn?.dataset.article || row.dataset.sku || '').trim();
      if (!art) {
        const artCell = row.children[1];
        if (artCell) art = artCell.textContent.trim();
      }

      let rawName = '';
      const nameCell = row.children[0];
      if (nameCell) {
        rawName = (
          nameCell.getAttribute('data-name') ||
          nameCell.textContent ||
          ''
        ).trim();
      }

      if (!art) return;

      if (window.ProductModal && typeof window.ProductModal.open === 'function') {
        window.ProductModal.open({ art, name: rawName });
      } else {
        console.error('[app] ProductModal недоступен: карточка товара не открыта');
      }
    };

    // Клик по «i»: сначала превью (оно уже отфильтровано по названию),
    // затем сырые характеристики, иначе — полная карточка.
    tbody.addEventListener('click', e => {
      const btn = e.target.closest('.info-circle.feat-info');
      if (!btn) return;
      e.stopPropagation();

      if (
        this._activeHintBtn === btn &&
        this._activeHint &&
        this._activeHint._isShown
      ) {
        this._hideFeatHint();
        return;
      }

      const art = (btn.dataset.article || '').trim();
      const previewRows = window.SpecPreview?.get(art);
      if (previewRows && previewRows.length) {
        this._showFeatHint(btn, this._renderPreviewHint(btn, previewRows));
        return;
      }

      const hintId = btn.dataset.hintId;
      const rawHtml = hintId ? this.tableRenderer.getFeatHint(hintId) : '';
      if (rawHtml) {
        this._showFeatHint(btn, rawHtml);
        return;
      }

      openSpecsModal(btn);
    });

    // Двойной клик по «i» сразу открывает полную карточку.
    tbody.addEventListener('dblclick', e => {
      const btn = e.target.closest('.info-circle.feat-info');
      if (!btn) return;
      e.preventDefault();
      this.dismissAllPopups();
      openSpecsModal(btn);
    });

    // «Все характеристики» внутри мини-подсказки открывает полную карточку.
    document.addEventListener('click', e => {
      const more = e.target.closest('.feat-hint-more');
      if (!more) return;

      const hint = more.closest('.feat-hint');
      const art = (hint?.dataset.article || '').trim();
      if (!art) return;

      e.preventDefault();
      this.dismissAllPopups();

      if (window.ProductModal && typeof window.ProductModal.open === 'function') {
        window.ProductModal.open({
          art,
          name: (hint.dataset.name || '').trim(),
        });
      }
    });

    // В режиме ОПРЕШ двойной клик по артикулу копирует его,
    // как клик по наименованию.
    tbody.addEventListener('dblclick', e => {
      if (window.AppSettings?.opreshMode !== true) return;
      if (window.CopyMode && window.CopyMode.isOn && window.CopyMode.isOn()) return;

      const cell = e.target.closest('td');
      if (!cell || cell.cellIndex !== 1) return;

      const row = cell.closest('tr');
      if (!row) return;

      const article = (row.dataset.sku || cell.textContent || '').trim();
      if (!article) return;

      e.preventDefault();

      navigator.clipboard
        .writeText(article)
        .then(() => {
          const prev = cell.getAttribute('title') || '';
          cell.setAttribute('title', 'Скопировано');
          setTimeout(() => cell.setAttribute('title', prev), 800);
        })
        .catch(err => {
          console.warn('Clipboard error:', err);
        });
    });
  }

  _renderPreviewHint(btn, rows) {
    const row = btn.closest('tr');
    const art = (btn.dataset.article || row?.dataset.sku || '').trim();
    let name = '';
    if (row && row.children[0]) {
      name = (
        row.children[0].getAttribute('data-name') ||
        row.children[0].textContent ||
        ''
      ).trim();
    }

    const rowsHtml = rows
      .map(
        ([title, value]) =>
          `<div class="feat-hint-row"><span class="feat-hint-key">${escapeHTML(title)}</span><span class="feat-hint-val">${escapeHTML(value)}</span></div>`
      )
      .join('');

    return `
      <div class="feat-hint" data-article="${escapeHTML(art)}" data-name="${escapeHTML(name)}">
        <div class="feat-hint-list">${rowsHtml}</div>
        <button type="button" class="feat-hint-more">
          <span class="feat-hint-more-label">Все характеристики</span>
          <span class="feat-hint-more-arrow" aria-hidden="true">→</span>
        </button>
      </div>
    `;
  }

  _showFeatHint(btn, html) {
    if (!window.bootstrap?.Popover || !html) return;
    this._hideFeatHint();

    const pop = new window.bootstrap.Popover(btn, {
      html: true,
      sanitize: false,
      placement: 'top',
      trigger: 'manual',
      container: 'body',
      title: 'Основные характеристики',
      content: html,
      customClass: 'feat-hint-popover',
    });

    pop.show();
    this._activeHint = pop;
    this._activeHintBtn = btn;
  }

  _hideFeatHint() {
    if (this._activeHint) {
      try {
        this._activeHint.dispose();
      } catch (_) {}
    }
    this._activeHint = null;
    this._activeHintBtn = null;
  }

  _setupClearButton() {
    const inputEl = document.getElementById('searchInput');
    const clearBtn = document.getElementById('clearSearch');

    const toggleClear = () => {
      inputEl.parentElement.classList.toggle(
        'has-value',
        !!inputEl.value.trim()
      );
    };

    inputEl.addEventListener('input', toggleClear);
    toggleClear();

    const doClear = () => {
      if (!inputEl) return;
      if (document.body.classList.contains('is-filter-mode')) return;
      if (!inputEl.value) return;
      inputEl.value = '';
      toggleClear();
      this._page = 1;
      this.performSearch();
      inputEl.focus();
    };

    clearBtn?.addEventListener('click', doClear);

    inputEl.addEventListener('keydown', e => {
      if (e.key === 'Escape' && inputEl.value) {
        e.preventDefault();
        doClear();
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        const hasOpenPopup = document.querySelector(
          '.dropdown-menu.show, .dropdown-menu[data-portal="1"], .popover'
        );
        if (hasOpenPopup) {
          e.preventDefault();
          this.dismissAllPopups();
          return;
        }
      }
      if (e.key !== 'Escape') return;
      if (document.querySelector('.modal.show')) return;
      if (
        document.querySelector('.dropdown.show') ||
        document.querySelector('.dropdown-menu[data-portal="1"]')
      )
        return;

      const ae = document.activeElement;
      const isOtherTextField =
        ae &&
        ae !== inputEl &&
        ((ae.tagName === 'INPUT' &&
          ![
            'checkbox',
            'radio',
            'button',
            'submit',
            'reset',
            'file',
            'image',
            'range',
            'color',
            'hidden',
          ].includes(ae.type)) ||
          ae.tagName === 'TEXTAREA' ||
          ae.isContentEditable);

      if (isOtherTextField) return;
      if (document.body.classList.contains('is-filter-mode')) return;

      e.preventDefault();
      doClear();
    });

    // Автоматическое закрытие всех всплывашек при клике мимо («в молоко»)
    document.addEventListener('pointerdown', e => {
      const inPopup = e.target.closest(
        '.dropdown-menu, .popover, .docs-modal, .price-menu'
      );
      const inTrigger = e.target.closest(
        '.docs-btn, .price-tag, .feat-info, [data-bs-toggle="dropdown"], [data-bs-toggle="popover"]'
      );
      if (!inPopup && !inTrigger) {
        this.dismissAllPopups();
      }
    });
  }

  _setupResizeHandlers() {
    const fit = debounce(this._fitResultsHeight.bind(this), 50);
    window.addEventListener('resize', fit, { passive: true });
    window.addEventListener('orientationchange', fit);
    this._fitResultsHeight();
  }

  _fitResultsHeight() {
    const box = document.querySelector('#resultsSection .table-responsive');
    if (!box) return;

    const gap = 24;
    const top = box.getBoundingClientRect().top;
    let h = window.innerHeight - top - gap;
    h = Math.max(320, Math.min(h, Math.floor(window.innerHeight * 0.92)));

    box.style.maxHeight = h + 'px';
    box.style.overflowY = 'auto';
  }

  _setupDropdownHandlers() {
    // Обработчики для dropdown "Документы"
    document.addEventListener('shown.bs.dropdown', e => {
      const dd = e.target.closest('.dropdown');
      if (!dd || !dd.closest('#resultsSection')) return;

      const menu = dd.querySelector('.dropdown-menu');
      const btn = dd.querySelector('[data-bs-toggle="dropdown"]');
      if (!menu || !btn) return;

      menu.dataset.portal = '1';
      document.body.appendChild(menu);

      // Возврат меню на место при закрытии для стабильности DOM
      const cleanup = () => {
        if (menu.dataset.portal === '1') {
          dd.appendChild(menu);
          delete menu.dataset.portal;
          menu.style.position = '';
          if (menu._reposition) {
            window.removeEventListener('scroll', menu._reposition, true);
            window.removeEventListener('resize', menu._reposition);
          }
        }
        btn.removeEventListener('hidden.bs.dropdown', cleanup);
      };
      btn.addEventListener('hidden.bs.dropdown', cleanup);

      menu.style.position = 'fixed';
      menu.style.transform = 'none';
      menu.removeAttribute('data-popper-placement');
      menu.removeAttribute('data-bs-popper');

      if (
        menu.classList.contains('docs-menu') ||
        (menu.classList.contains('price-menu') && !menu._stopPropagatonAttached)
      ) {
        menu.addEventListener('click', e => {
          e.stopPropagation();
        });
        if (menu.classList.contains('price-menu')) {
          menu._stopPropagatonAttached = true;
        }
      }

      // Логика расчета сроков поставки (price-menu)
      if (menu.classList.contains('price-menu') && !menu._logicAttached) {
        menu._logicAttached = true;
        const searchBtn = menu.querySelector('.price-menu-btn');
        const input = menu.querySelector('.price-menu-input');
        const placeholder = menu.querySelector('.price-menu-placeholder');
        if (searchBtn && input && placeholder) {
          // Предварительно захватываем артикул из строки таблицы
          const row = dd.closest('tr');
          const rawSku = row
            ? row.dataset.sku || row.cells[1]?.textContent
            : null;

          searchBtn.addEventListener('click', async () => {
            const qty = parseInt(input.value, 10) || 1;
            let productId = (rawSku || '').toString().trim();

            if (!productId) {
              placeholder.textContent = 'Ошибка';
              return;
            }

            // Форматирование артикула: только цифры, строго 6 знаков (дополнение нулями слева)
            productId = productId.replace(/\D/g, '');
            if (productId.length > 6) productId = productId.slice(0, 6);
            productId = productId.padStart(6, '0');

            placeholder.textContent = '';
            placeholder.classList.add('is-loading');

            try {
              const periods =
                await this.availabilityService.getAvailabilityPeriod(
                  productId,
                  qty
                );

              placeholder.classList.remove(
                'is-success',
                'is-warning',
                'is-error',
                'is-loading'
              );
              placeholder.removeAttribute('title');

              const existingTooltip =
                window.bootstrap?.Tooltip?.getInstance(placeholder);
              if (existingTooltip) existingTooltip.dispose();

              placeholder.onclick = null;
              let copyText = '';

              if (Array.isArray(periods) && periods.length > 0) {
                const parseDays = val => {
                  if (typeof val === 'number') return val;
                  if (typeof val === 'string') {
                    const m = val.match(/\d+/);
                    return m ? parseInt(m[0], 10) : null;
                  }
                  return null;
                };

                const firstDays = parseDays(periods[0].days);
                const isTextNotice = typeof periods[0].days === 'string' && firstDays === null;

                if (isTextNotice) {
                  // Ответ с длинным текстом (например, "Обратитесь в управление обслуживания покупателей")
                  const rawMsg = String(periods[0].days).trim();
                  placeholder.textContent = 'Уточняйте';
                  placeholder.classList.add('is-warning');
                  placeholder.setAttribute('title', rawMsg);
                  if (window.bootstrap?.Tooltip) {
                    new window.bootstrap.Tooltip(placeholder, {
                      placement: 'top',
                      trigger: 'hover',
                      container: 'body',
                    });
                  }
                  copyText = rawMsg;
                } else if (periods.length === 1 && firstDays !== null) {
                  const daysWord = pluralRu(firstDays, [
                    'раб. день',
                    'раб. дня',
                    'раб. дней',
                  ]);
                  placeholder.textContent = `${firstDays} ${daysWord}`;
                  placeholder.classList.add('is-success');
                  copyText = placeholder.textContent;
                } else {
                  const numericPeriods = periods
                    .map(p => ({ quantity: p.quantity, days: parseDays(p.days), rawDays: p.days }))
                    .filter(p => p.days !== null);

                  if (numericPeriods.length > 0) {
                    const maxDays = Math.max(...numericPeriods.map(p => p.days));
                    const daysWord = pluralRu(maxDays, [
                      'раб. день',
                      'раб. дня',
                      'раб. дней',
                    ]);
                    placeholder.textContent = `${maxDays} ${daysWord}`;
                    placeholder.classList.add('is-warning');

                    const lines = periods.map(p => {
                      const d = parseDays(p.days);
                      if (d !== null) {
                        const qWord = pluralRu(p.quantity, ['штука', 'штуки', 'штук']);
                        const dWord = pluralRu(d, ['раб. день', 'раб. дня', 'раб. дней']);
                        return `${p.quantity} ${qWord} — ${d} ${dWord}`;
                      } else {
                        return `${p.quantity} шт — ${p.days}`;
                      }
                    });

                    const copyTextFormatted = lines.join('\n');
                    const tooltipHtml = lines.join('<br>');

                    placeholder.setAttribute('title', tooltipHtml);
                    if (window.bootstrap?.Tooltip) {
                      new window.bootstrap.Tooltip(placeholder, {
                        placement: 'top',
                        trigger: 'hover',
                        container: 'body',
                        html: true,
                      });
                    }
                    copyText = copyTextFormatted;
                  } else {
                    const rawMsg = String(periods[0].days || 'Уточняйте').trim();
                    placeholder.textContent = 'Уточняйте';
                    placeholder.classList.add('is-warning');
                    placeholder.setAttribute('title', rawMsg);
                    copyText = rawMsg;
                  }
                }
              } else {
                placeholder.textContent = 'Нет срока';
                placeholder.classList.add('is-error');
              }

              if (copyText) {
                placeholder.onclick = e => {
                  e.stopPropagation();
                  navigator.clipboard.writeText(copyText).then(
                    () => console.log('Текст скопирован: ', copyText),
                    err => console.error('Не удалось скопировать: ', err)
                  );
                };
              }
            } catch (error) {
              console.error('Availability fetch error:', error);
              placeholder.textContent = 'Ошибка';
            } finally {
              placeholder.classList.remove('is-loading');
            }
          });
        }
      }

      const place = () => {
        const bcr = btn.getBoundingClientRect();
        const mw = menu.offsetWidth || 0;
        const mh = menu.offsetHeight || 0;

        let left = Math.round(bcr.right - mw);
        let top = Math.round(bcr.bottom + 6);

        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;

        if (left + mw > vw - 8) left = Math.max(8, vw - mw - 8);
        if (left < 8) left = 8;

        if (top + mh > vh - 8) {
          const altTop = Math.round(bcr.top - mh - 6);
          if (altTop >= 8) top = altTop;
        }

        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
        menu.style.zIndex = 3000;
        menu.style.maxWidth = 'initial';
      };

      place(); // позиционируем один раз при открытии

      // Для всех КРОМЕ .docs-menu оставляем динамическое позиционирование
      if (!menu.classList.contains('docs-menu')) {
        menu._reposition = place;

        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);

        const scroller = document.querySelector(
          '#resultsSection .table-responsive'
        );
        if (scroller) {
          const closeOnScroll = () => {
            const btnEl = dd.querySelector('[data-bs-toggle="dropdown"]');
            try {
              const ddInst =
                window.bootstrap?.Dropdown?.getOrCreateInstance(btnEl);
              ddInst?.hide();
            } catch {
              menu.dispatchEvent(new Event('hide.bs.dropdown'));
              menu.classList.remove('show');
              dd.appendChild(menu);
            }
          };
          scroller.addEventListener('scroll', closeOnScroll, { passive: true });
          menu._closeOnScroll = closeOnScroll;
        }
      }

      // Ленивая загрузка содержимого документов
      if (menu.classList.contains('docs-menu') && !menu._enhanced) {
        menu._enhanced = true;
        const rawName = (menu.dataset.name || '').trim();
        let docs = [];
        try {
          docs = JSON.parse(decodeURIComponent(menu.dataset.docs || '[]'));
        } catch {
          docs = [];
        }

        (async () => {
          try {
            if (window.Tips && typeof window.Tips.getForName === 'function') {
              const tips = await window.Tips.getForName(rawName);
              menu.innerHTML = window.Tips.renderIndex({ links: [], tips });
              const headerTitle = menu.querySelector('.dm-header .dm-title');
              if (headerTitle) headerTitle.remove();
              menu.style.transform = 'none';
              menu.style.inset = 'auto';
              menu.removeAttribute('data-popper-placement');
              place();
              setTimeout(place, 0);

              const linksSection = (() => {
                if (!docs.length)
                  return `<div class="dm-empty">Ссылок нет</div>`;
                return `
                <ul class="dm-links">
                  ${docs
                    .map(
                      d => `
                    <li>
                      <a class="dm-link" href="${d.url}"
                         target="_blank" rel="noopener">
                        ${d.title || 'Документ'}
                      </a>
                    </li>`
                    )
                    .join('')}
                </ul>`;
              })();

              const firstSection = menu.querySelector('.dm-section');
              if (firstSection) {
                firstSection.innerHTML = `
                <div class="dm-section-title">Ссылки</div>
                ${linksSection}
              `;
              }

              const openDetail = tip => {
                menu.innerHTML = window.Tips.renderDetail(tip);
                menu.style.transform = 'none';
                menu.style.inset = 'auto';
                menu.removeAttribute('data-popper-placement');
                place();
                setTimeout(place, 0);

                window.Tips.bindDetail(menu);

                const back = menu.querySelector('.dm-back');
                if (back) {
                  back.addEventListener(
                    'click',
                    () => {
                      menu.innerHTML = window.Tips.renderIndex({
                        links: [],
                        tips,
                      });
                      place();

                      const firstSection = menu.querySelector('.dm-section');
                      if (firstSection) {
                        firstSection.innerHTML = `
                      <div class="dm-section-title">Ссылки</div>
                      ${linksSection}
                    `;
                      }

                      const backBtn = menu.querySelector('.dm-back');
                      if (backBtn) backBtn.hidden = true;
                      window.Tips.bindIndex(menu, tips, {
                        onOpenDetail: openDetail,
                      });
                    },
                    { once: true }
                  );
                }

                const backBtn = menu.querySelector('.dm-back');
                if (backBtn) backBtn.hidden = false;
              };

              window.Tips.bindIndex(menu, tips, { onOpenDetail: openDetail });

              const backInit = menu.querySelector('.dm-back');
              if (backInit) backInit.hidden = true;
              if (
                window.Accessories &&
                typeof window.Accessories.enhanceDocsMenu === 'function'
              ) {
                const art = (menu.dataset.art || '').trim();
                window.Accessories.enhanceDocsMenu(menu, {
                  art,
                  docs,
                  tips,
                });
              }
            } else {
              const linksHtml = docs.length
                ? `<ul class="dm-links">${docs
                    .map(
                      d => `
                  <li><a class="dm-link" href="${d.url}"
                     target="_blank" rel="noopener">${d.title || 'Документ'}</a></li>
                `
                    )
                    .join('')}</ul>`
                : `<div class="dm-empty">Ссылок нет</div>`;

              menu.innerHTML = `<div class="px-3 py-2">${linksHtml}</div>`;
              if (
                window.Accessories &&
                typeof window.Accessories.enhanceDocsMenu === 'function'
              ) {
                const art = (menu.dataset.art || '').trim();
                window.Accessories.enhanceDocsMenu(menu, {
                  art,
                  docs,
                  tips: null,
                });
              }
            }
          } catch (err) {
            console.warn('Docs/tips render error:', err);
            menu.innerHTML = `<div class="px-3 py-2 text-danger">Не удалось загрузить материалы</div>`;
          }

          if (typeof menu._reposition === 'function') {
            setTimeout(menu._reposition, 0);
          }
        })();
      }
    });

    document.addEventListener('hide.bs.dropdown', e => {
      const dd = e.target.closest('.dropdown');
      const menu = document.querySelector('.dropdown-menu[data-portal="1"]');
      if (!menu) return;

      window.removeEventListener('scroll', menu._reposition, true);
      window.removeEventListener('resize', menu._reposition);

      const scroller = document.querySelector(
        '#resultsSection .table-responsive'
      );
      if (scroller && menu._closeOnScroll) {
        scroller.removeEventListener('scroll', menu._closeOnScroll);
        menu._closeOnScroll = null;
      }

      menu.removeAttribute('style');
      menu.removeAttribute('data-portal');
      if (dd) dd.appendChild(menu);
    });
  }

  _setGlobalLoader(isOn) {
    const el = document.getElementById('globalLoader');
    if (!el) return;

    window.clearTimeout(this._loaderShowTimer);
    window.clearTimeout(this._loaderHideTimer);

    if (isOn) {
      el.setAttribute('aria-busy', 'true');

      // Уже показан — не мигаем повторно.
      if (el.classList.contains('is-visible')) return;

      el.classList.remove('is-hidden');

      // Короткие загрузки (из IndexedDB) не должны показывать лоадер.
      this._loaderShowTimer = window.setTimeout(() => {
        this._loaderShowTimer = null;
        if (el.getAttribute('aria-busy') !== 'true') return;
        el.hidden = false;
        el.classList.add('is-visible');
        this._loaderShownAt = Date.now();
      }, 300);
      return;
    }

    el.setAttribute('aria-busy', 'false');

    if (!el.classList.contains('is-visible')) {
      // Загрузка закончилась раньше 300 мс — лоадер так и не показываем.
      el.hidden = true;
      el.classList.add('is-hidden');
      return;
    }

    // Если лоадер уже успел появиться, держим его хотя бы 400 мс.
    const elapsed = Date.now() - this._loaderShownAt;
    const remaining = Math.max(0, 400 - elapsed);

    this._loaderHideTimer = window.setTimeout(() => {
      this._loaderHideTimer = null;
      el.classList.remove('is-visible');
    }, remaining);
  }

  showSearchSection() {
    document.getElementById('searchSection').style.display = 'block';
    document.getElementById('resultsSection').style.display = 'block';
  }

  showError(message) {
    const modal = new bootstrap.Modal(document.getElementById('errorModal'));
    document.getElementById('errorMessage').textContent = message;
    modal.show();
  }

  exposeGlobalAPI() {
    window.App.normalizeForFuzzySearch =
      this.normalizer.normalizeForFuzzySearch.bind(this.normalizer);
    window.App.canonKeepDelims = this.normalizer.canonKeepDelims.bind(
      this.normalizer
    );
    window.App._preFilterData = this._preFilterData;
    window.App.filteredData = this.filteredData;
    window.App.displayResults = this.displayResults.bind(this);
    window.App._page = this._page;
    window.App.data = this.data;

    window.App.restoreFromFilter = () => {
      if (this._preFilterData && this._preFilterData.length > 0) {
        this.filteredData = this._preFilterData.slice();
        this._page = 1;
        this.displayResults();
      }
    };
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.App = new PriceListSearchApp();
  window.App.exposeGlobalAPI();
  const whatsNew = new WhatsNew(APP_VERSION);
  whatsNew.checkVersionChange();
  whatsNew.setupListeners();
  window.App.whatsNew = whatsNew; // сохраняем для доступа
  initAppVersionGuard(APP_VERSION);
  if (typeof setupFilterAddon === 'function') setupFilterAddon();
});
