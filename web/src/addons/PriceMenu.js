import {
  AvailabilityService,
  normalizeProductId,
  getTermLines,
  getTermStatusClass,
  getTermTooltip,
} from './AvailabilityService.js?v=V2.7.3';
import {
  WAREHOUSES,
  MOSCOW_WAREHOUSE_KEY,
  getItemStock,
} from '../modules/utils/warehouses.js';
import { escapeHTML } from '../modules/utils/helpers.js';

const LED_STATE_DURATION_MS = 20000;

export class PriceMenu {
  constructor({ getItemByArticle } = {}) {
    this.getItemByArticle = getItemByArticle || (() => null);
    this.service = new AvailabilityService();
    this.panel = null;
    this.labelEl = null;
    this.ledsEl = null;
    this.btnEl = null;
    this.inputs = [];
    this.stockEls = [];
    this.termEls = [];
    this.ledEls = [];
    this.isOpen = false;
    this.loading = false;
    this.buttonMode = 'idle'; // idle | loading | status
    this.termsVisible = false;
    this.results = new Map();
    this.abortController = null;
    this.resetTimer = null;
    this.trigger = null;
    this.item = null;
    this.article = '';
    this._tooltipHost = null;
    this._tooltipInstance = null;
    this._initialized = false;
    this.activeKeys = [];
    this.completedKeys = new Set();
  }

  init() {
    if (this._initialized) return;
    this._initialized = true;
    this._createPanel();

    document.addEventListener('click', e => this._onDocumentClick(e));
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = e.target?.closest?.('.price-tag[data-price-menu="1"]');
      if (!tag) return;
      e.preventDefault();
      tag.click();
    });
    window.addEventListener('resize', () => {
      if (this.isOpen) this._position();
    });
    window.addEventListener(
      'scroll',
      e => {
        if (!this.isOpen) return;
        const target = e.target;
        if (target?.closest?.('.avail-popover')) return;
        // Прокрутка таблицы — закрываем, как раньше.
        if (target?.closest?.('#resultsSection .table-responsive')) {
          this.close();
          return;
        }
        if (!this.trigger || !this.trigger.isConnected) {
          this.close();
          return;
        }
        const rect = this.trigger.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          this.close();
          return;
        }
        this._position();
      },
      { passive: true, capture: true }
    );
  }

  _createPanel() {
    const panel = document.createElement('div');
    panel.className = 'avail-popover';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Наличие и сроки поставки');
    panel.innerHTML = `
      <div class="avail-popover__title">Наличие на складах</div>
      <div class="avail-rows" role="group">
        <div class="avail-row avail-row--head">
          <span>Кол-во</span>
          <span>Склад</span>
          <span>Остаток</span>
          <span class="avail-term">Срок</span>
        </div>
        ${WAREHOUSES.map((w, i) => `
          <div class="avail-row" data-wh="${escapeHTML(w.key)}">
            <div class="avail-qty-wrap">
              <input class="avail-qty"
                     type="number"
                     inputmode="numeric"
                     min="0"
                     max="9999"
                     step="1"
                     placeholder="0"
                     aria-label="Количество для склада ${escapeHTML(w.label)}"
                     data-wh-index="${i}">
              <span class="avail-qty-steps">
                <button type="button"
                        class="avail-qty-step"
                        data-qty-step="1"
                        data-wh-index="${i}"
                        tabindex="-1"
                        title="Увеличить"
                        aria-label="Увеличить количество для склада ${escapeHTML(w.label)}">
                  <svg viewBox="0 0 10 10" aria-hidden="true">
                    <path d="M2 6.2 5 3.2l3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </button>
                <button type="button"
                        class="avail-qty-step"
                        data-qty-step="-1"
                        data-wh-index="${i}"
                        tabindex="-1"
                        title="Уменьшить"
                        aria-label="Уменьшить количество для склада ${escapeHTML(w.label)}">
                  <svg viewBox="0 0 10 10" aria-hidden="true">
                    <path d="M2 3.8 5 6.8l3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </button>
              </span>
            </div>
            <button type="button"
                    class="avail-wh"
                    data-wh-click="${i}"
                    title="Уточнить срок по складу ${escapeHTML(w.label)}">${escapeHTML(w.label)}</button>
            <span class="avail-stock" data-stock="${i}">0 шт</span>
            <span class="avail-term" data-term="${i}"></span>
          </div>
        `).join('')}
      </div>
      <button type="button" class="avail-calc-btn" disabled>
        <span class="avail-calc-label">Рассчитать</span>
        <span class="avail-leds" hidden aria-hidden="true">
          ${WAREHOUSES.map((w, i) => `
            <span class="avail-led is-inactive" data-led="${i}"></span>
          `).join('')}
        </span>
      </button>
    `;
    document.body.appendChild(panel);

    this.panel = panel;
    this.labelEl = panel.querySelector('.avail-calc-label');
    this.ledsEl = panel.querySelector('.avail-leds');
    this.btnEl = panel.querySelector('.avail-calc-btn');
    this.inputs = Array.from(panel.querySelectorAll('.avail-qty'));
    this.qtyStepBtns = Array.from(panel.querySelectorAll('.avail-qty-step'));
    this.whBtns = Array.from(panel.querySelectorAll('[data-wh-click]'));
    this.stockEls = Array.from(panel.querySelectorAll('[data-stock]'));
    this.termEls = Array.from(panel.querySelectorAll('[data-term]'));
    this.ledEls = Array.from(panel.querySelectorAll('.avail-led'));

    this.inputs.forEach(input => {
      input.addEventListener('input', () => this._onInputChange());
    });
    this.qtyStepBtns.forEach(btn => {
      btn.addEventListener('click', e => {
        e.preventDefault();
        this._stepQty(Number(btn.dataset.whIndex), Number(btn.dataset.qtyStep));
      });
    });
    this.whBtns.forEach(btn => {
      btn.addEventListener('click', e => {
        e.preventDefault();
        this._onWarehouseClick(Number(btn.dataset.whClick));
      });
    });
    this.termEls.forEach(cell => {
      cell.addEventListener('click', () => this._copyTerm(cell));
    });
    this.btnEl.addEventListener('click', () => this._onCalculate());

    panel.addEventListener('pointerdown', e => e.stopPropagation());
  }

  _onDocumentClick(e) {
    const tag = e.target.closest('.price-tag[data-price-menu="1"]');
    if (!tag) return;
    e.preventDefault();
    e.stopPropagation();

    if (this.isOpen && this.trigger === tag) {
      this.close();
      return;
    }

    const article = String(
      tag.closest('tr')?.dataset.sku || tag.dataset.article || ''
    ).trim();
    const item = this.getItemByArticle(article);
    if (!item) return;
    this.open(tag, item);
  }

  open(trigger, item) {
    if (this.isOpen) this.close();
    this._abortPending();
    this.trigger = trigger;
    this.item = item;
    this.article = String(item?.['Артикул'] || trigger?.closest('tr')?.dataset.sku || '').trim();
    this.loading = false;
    this.buttonMode = 'idle';
    this.termsVisible = false;
    this.results = new Map();
    this.activeKeys = [];
    this.completedKeys = new Set();

    this.inputs.forEach(input => {
      input.value = '';
      input.disabled = false;
    });
    this._hideTerms();
    this._setLedStates(WAREHOUSES.map(() => 'inactive'));

    const stock = getItemStock(item);
    WAREHOUSES.forEach((w, i) => {
      const qty = stock[i] || 0;
      const el = this.stockEls[i];
      el.textContent = `${qty} шт`;
      el.classList.toggle('is-zero', qty <= 0);
      el.classList.toggle('is-positive', qty > 0);
    });

    // Не даём тултипу цены висеть поверх открытой панели.
    this._tooltipHost = trigger?.closest('[data-bs-toggle="tooltip"]') || trigger;
    this._tooltipInstance = window.bootstrap?.Tooltip?.getInstance(this._tooltipHost) || null;
    if (this._tooltipInstance) {
      this._tooltipInstance.hide();
      this._tooltipInstance.disable();
    }

    this.panel.hidden = false;
    this.isOpen = true;
    trigger?.setAttribute('aria-expanded', 'true');
    this._updateButtonState();
    this._position();
  }

  close() {
    this._abortPending();
    if (!this.isOpen) return;

    this.isOpen = false;
    this.loading = false;
    this.buttonMode = 'idle';
    this.termsVisible = false;
    this.results = new Map();
    this.activeKeys = [];
    this.completedKeys = new Set();
    this.panel.hidden = true;
    this.panel.classList.remove('show-terms');

    if (this.trigger) {
      this.trigger.setAttribute('aria-expanded', 'false');
    }
    if (this._tooltipInstance) {
      try {
        this._tooltipInstance.enable();
      } catch (_) {}
      this._tooltipInstance = null;
    }
    this._tooltipHost = null;
    this.trigger = null;
    this.item = null;
    this.article = '';
  }

  _abortPending() {
    if (this.resetTimer) {
      clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch (_) {}
      this.abortController = null;
    }
  }

  _position() {
    if (!this.panel || !this.trigger) return;
    const rect = this.trigger.getBoundingClientRect();
    const pw = this.panel.offsetWidth || 320;
    const ph = this.panel.offsetHeight || 220;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;

    let left = Math.round(rect.right - pw);
    let top = Math.round(rect.bottom + 6);

    if (left + pw > vw - 8) left = Math.max(8, vw - pw - 8);
    if (left < 8) left = 8;
    if (top + ph > vh - 8) {
      const altTop = Math.round(rect.top - ph - 6);
      top = altTop >= 8 ? altTop : Math.max(8, vh - ph - 8);
    }

    this.panel.style.left = `${left}px`;
    this.panel.style.top = `${top}px`;
  }

  _readQuantities() {
    const quantities = {};
    this.inputs.forEach((input, i) => {
      const key = WAREHOUSES[i].key;
      const n = parseInt(String(input.value ?? '').trim(), 10);
      if (Number.isFinite(n) && n > 0) {
        quantities[key] = Math.min(n, 9999);
      }
    });
    return quantities;
  }

  _updateButtonState() {
    const idle = this.buttonMode === 'idle';

    this.labelEl.hidden = !idle;
    this.ledsEl.hidden = idle;
    this.btnEl.classList.toggle('is-loading', this.buttonMode === 'loading');
    this.btnEl.classList.toggle('is-status', this.buttonMode === 'status');
    this.btnEl.disabled = !idle || this.loading;
    this.btnEl.setAttribute('aria-busy', this.buttonMode === 'loading' ? 'true' : 'false');

    const disableInputs = this.loading;
    this.inputs.forEach(input => {
      input.disabled = disableInputs;
    });
    this.qtyStepBtns.forEach(btn => {
      btn.disabled = disableInputs;
    });
  }

  _stepQty(index, delta) {
    if (!this.isOpen || this.loading) return;
    const input = this.inputs[index];
    if (!input) return;
    const current = parseInt(String(input.value ?? '').trim(), 10);
    const base = Number.isFinite(current) && current > 0 ? current : 0;
    const next = Math.max(0, Math.min(9999, base + delta));
    input.value = next > 0 ? String(next) : '';
    this._onInputChange();
  }

  _onWarehouseClick(index) {
    if (!this.isOpen || this.loading) return;
    const warehouse = WAREHOUSES[index];
    const input = this.inputs[index];
    if (!warehouse || !input) return;
    const qty = parseInt(String(input.value ?? '').trim(), 10);
    if (!Number.isFinite(qty) || qty <= 0) return;
    this._startSearch(
      { [warehouse.key]: Math.min(qty, 9999) },
      [warehouse.key],
      { preserveResults: true }
    );
  }

  _copyTerm(cell) {
    const index = this.termEls.indexOf(cell);
    if (index < 0) return;
    const warehouse = WAREHOUSES[index];
    const result = this.results.get(warehouse?.key);
    if (!result || result.state !== 'ok') return;

    const text = getTermLines(result).join('\n');
    if (!text) return;

    const write = navigator.clipboard?.writeText?.(text);
    if (!write) return;
    write
      .then(() => {
        const prev = cell.getAttribute('title');
        cell.setAttribute('title', 'Скопировано');
        clearTimeout(cell._copyResetTimer);
        cell._copyResetTimer = setTimeout(() => {
          if (prev == null) cell.removeAttribute('title');
          else cell.setAttribute('title', prev);
        }, 800);
      })
      .catch(err => console.warn('Clipboard error:', err));
  }

  _setLedStates(states) {
    this.ledEls.forEach((led, i) => {
      const state = states[i] || 'inactive';
      led.classList.remove(
        'is-inactive',
        'is-cycling',
        'is-success',
        'is-warning',
        'is-error'
      );
      led.classList.add(`is-${state}`);
    });
  }

  _hideTerms() {
    this.termsVisible = false;
    this.panel.classList.remove('show-terms');
    this.termEls.forEach(cell => {
      cell.className = 'avail-term';
      cell.textContent = '';
      cell.removeAttribute('title');
    });
  }

  _showTerms() {
    this.termsVisible = true;
    this.panel.classList.add('show-terms');
    WAREHOUSES.forEach((w, i) => {
      const cell = this.termEls[i];
      cell.className = 'avail-term';
      cell.textContent = '';
      cell.removeAttribute('title');

      const result = this.results.get(w.key);
      if (!result) {
        cell.textContent = '—';
        cell.classList.add('is-empty');
        return;
      }

      const lines = getTermLines(result);
      cell.textContent = '';
      cell.classList.toggle('is-multi', lines.length > 1);
      lines.forEach(line => {
        const lineEl = document.createElement('span');
        lineEl.className = 'avail-term__line';
        lineEl.textContent = line;
        cell.appendChild(lineEl);
      });
      const statusClass = getTermStatusClass(result);
      if (statusClass) cell.classList.add(statusClass);
      if (result.state !== 'ok') {
        const tooltip = getTermTooltip(result);
        if (tooltip) cell.title = tooltip;
      }
    });
  }

  _onInputChange() {
    if (this.loading) return;

    if (this.buttonMode === 'status' || this.termsVisible) {
      if (this.resetTimer) {
        clearTimeout(this.resetTimer);
        this.resetTimer = null;
      }
      this.buttonMode = 'idle';
      this.results = new Map();
      this.activeKeys = [];
      this.completedKeys = new Set();
      this._hideTerms();
      this._setLedStates(WAREHOUSES.map(() => 'inactive'));
    }
    this._updateButtonState();
  }

  _startResetTimer() {
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.resetTimer = window.setTimeout(
      () => this._onResetTimer(),
      LED_STATE_DURATION_MS
    );
  }

  _onCalculate() {
    if (!this.isOpen || this.loading || this.buttonMode !== 'idle') return;

    let quantities = this._readQuantities();
    let selectedKeys = WAREHOUSES
      .filter(w => Number(quantities[w.key]) > 0)
      .map(w => w.key);

    if (!selectedKeys.length) {
      const moscowIndex = WAREHOUSES.findIndex(w => w.key === MOSCOW_WAREHOUSE_KEY);
      if (moscowIndex < 0) return;
      const moscowInput = this.inputs[moscowIndex];
      if (moscowInput) moscowInput.value = '1';
      quantities = { [MOSCOW_WAREHOUSE_KEY]: 1 };
      selectedKeys = [MOSCOW_WAREHOUSE_KEY];
    }

    this._startSearch(quantities, selectedKeys, { preserveResults: false });
  }

  _startSearch(quantities, selectedKeys, { preserveResults = false } = {}) {
    if (!this.isOpen || this.loading || !selectedKeys.length) return;

    this._abortPending();
    this.activeKeys = selectedKeys.slice();
    this.completedKeys = new Set();

    if (!preserveResults) {
      this.results = new Map();
      this._hideTerms();
    }

    const productId = normalizeProductId(this.article);
    if (!productId) {
      selectedKeys.forEach(key => {
        this.results.set(key, { state: 'error', message: 'Некорректный артикул' });
      });
      this.buttonMode = 'status';
      this._showTerms();
      this._setLedStates(WAREHOUSES.map(w => (
        selectedKeys.includes(w.key) ? 'error' : 'inactive'
      )));
      this._updateButtonState();
      this._startResetTimer();
      return;
    }

    this.loading = true;
    this.buttonMode = 'loading';
    // Во время поиска «бегущий» светодиод проходит по всем четырём кружкам.
    this._setLedStates(WAREHOUSES.map(() => 'cycling'));
    this._updateButtonState();
    this._position();
    this._startResetTimer();

    const controller = new AbortController();
    this.abortController = controller;

    this.service
      .getWarehousePeriods(productId, quantities, { signal: controller.signal })
      .then(entries => {
        if (!this.isOpen || !this.loading || controller.signal.aborted) return;

        entries.forEach(({ key, result }) => {
          if (result) {
            this.results.set(key, result);
            this.completedKeys.add(key);
          }
        });
        selectedKeys.forEach(key => {
          if (!this.completedKeys.has(key)) {
            this.results.set(key, { state: 'error', message: 'Ошибка запроса' });
          }
        });

        this.loading = false;
        this.abortController = null;
        this.buttonMode = 'status';
        this._showTerms();
        this._setLedStates(WAREHOUSES.map(w => {
          if (!selectedKeys.includes(w.key)) return 'inactive';
          const res = this.results.get(w.key);
          if (res?.state === 'ok') return 'success';
          if (res?.state === 'error') return 'error';
          return 'warning';
        }));
        this._updateButtonState();
        this._startResetTimer();
      })
      .catch(error => {
        if (!this.isOpen || controller.signal.aborted) return;
        selectedKeys.forEach(key => {
          this.results.set(key, {
            state: 'error',
            message: error?.message || 'Ошибка запроса',
          });
        });
        this.loading = false;
        this.abortController = null;
        this.buttonMode = 'status';
        this._showTerms();
        this._setLedStates(WAREHOUSES.map(w => (
          selectedKeys.includes(w.key) ? 'error' : 'inactive'
        )));
        this._updateButtonState();
        this._startResetTimer();
      });
  }

  _onResetTimer() {
    this.resetTimer = null;
    if (!this.isOpen) return;

    if (this.loading) {
      const controller = this.abortController;
      this.abortController = null;
      if (controller) {
        try {
          controller.abort();
        } catch (_) {}
      }
      const selectedKeys = this.activeKeys || [];
      selectedKeys.forEach(key => {
        if (!this.completedKeys.has(key)) {
          this.results.set(key, {
            state: 'error',
            message: 'Превышено время ожидания',
          });
        }
      });
      this.loading = false;
      this._showTerms();
    }

    this.buttonMode = 'idle';
    this._setLedStates(WAREHOUSES.map(() => 'inactive'));
    this._updateButtonState();
  }
}
