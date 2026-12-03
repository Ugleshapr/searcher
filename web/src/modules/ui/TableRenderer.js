import { escapeHTML, pluralRu } from '../utils/helpers.js';

export class TableRenderer {
  constructor(normalizer) {
    this.normalizer = normalizer;
    // HTML мини-подсказок характеристик по уникальному id строки.
    this._featHints = new Map();
    this._hintSeq = 0;
  }

  render(results, page, pageSize, highlightTokens = [], totalCount = null) {
    const resultsBody = document.getElementById('resultsBody');
    const resultsCount = document.getElementById('resultsCount');
    const banner = document.getElementById('stateBanner');

    this._featHints.clear();
    this._hintSeq = 0;

    const total = results.length;

    if (total === 0) {
      this._showEmptyState(resultsBody, banner);
      return;
    }

    if (banner) banner.style.display = 'none';

    const end = Math.min(page * pageSize, total);
    const slice = results.slice(0, end);

    const tooMany = total > 5000;
    const rowsHtml = slice
      .map(item => this._renderRow(item, highlightTokens, tooMany))
      .join('');

    resultsBody.innerHTML = rowsHtml;
    const displayTotal = (typeof totalCount === 'number' && totalCount > 0) ? totalCount : total;
    resultsCount.textContent = `Показаны: ${slice.length} из ${displayTotal}`;

    this._initializeTooltips();

    return end < total;
  }

  _renderRow(item, highlightTokens, tooMany) {
    const nameSafe = escapeHTML(item['Наименование'] || '');
    const artSafe = escapeHTML(item['Артикул'] || '');

    const nameHtml =
      tooMany || !highlightTokens.length
        ? nameSafe
        : this._highlightText(nameSafe, highlightTokens);

    const artHtml =
      tooMany || !highlightTokens.length
        ? artSafe
        : this._highlightText(artSafe, highlightTokens);

    const isWithdrawn = item.__withdrawn === true;
    const replaceArt = String(item.__replaceArt || '').trim();
    const replaceName = String(item.__replaceName || '').trim();
    const replaceHtml = isWithdrawn && (replaceArt || replaceName)
      ? `<div class="withdrawn-replace">Замена:${replaceArt ? ` <span class="withdrawn-replace-art">${escapeHTML(replaceArt)}</span>` : ''}${replaceArt && replaceName ? ' —' : ''}${replaceName ? ` ${escapeHTML(replaceName)}` : ''}</div>`
      : '';

    const docs = item.__docs || [];
    const docsHtml = this._renderDocs(docs, item);

    const priceHtml = this._renderPrice(item);

    const hintId = String(++this._hintSeq);
    const featHint = this._buildFeatHint(item);
    if (featHint) this._featHints.set(hintId, featHint);

    const infoBtn = this._renderInfoBtn(item, hintId);
    const copyReplaceSku = isWithdrawn ? replaceArt : '';
    const copyReplaceName = isWithdrawn ? replaceName : '';
    const copyTitle =
      window.CopyMode?.isOn && window.CopyMode.isOn()
        ? 'добавить/убрать из списка'
        : copyReplaceSku
          ? 'скопировать замену'
          : 'скопировать';

    return `
      <tr data-sku="${escapeHTML(item['Артикул'] || '')}">
        <td class="copyable"
            data-name="${escapeHTML(item['Наименование'] || '')}"
            data-sku="${escapeHTML(item['Артикул'] || '')}"
            data-replace-name="${escapeHTML(copyReplaceName)}"
            data-replace-sku="${escapeHTML(copyReplaceSku)}"
            title="ЛКМ — ${copyTitle}">
          ${nameHtml}${replaceHtml}<span class="copy-badge" style="display:none">в списке</span>
        </td>
        <td>${artHtml}</td>
        <td class="text-price">
          <div class="price-cell">
            ${priceHtml}
            ${infoBtn}
          </div>
        </td>
        <td class="col-docs">${docsHtml}</td>
      </tr>
    `;
  }

  _renderPrice(item) {
    // Для выведенной позиции не показываем расчёт срока —
    // только статичный бейдж (клик по нему не должен открывать price-menu).
    if (item.__withdrawn === true) {
      const replaceArt = String(item.__replaceArt || '').trim();
      const replaceName = String(item.__replaceName || '').trim();
      const hint = replaceArt
        ? `Выведен из ассортимента. Замена: ${replaceArt}${replaceName ? ` — ${replaceName}` : ''}`
        : 'Выведен из ассортимента';
      return `<span class="price-tag is-withdrawn" title="${escapeHTML(hint)}">Выведен</span>`;
    }

    const q = item.__qty || 0;
    const inStock = q > 0;

    const hint = inStock
      ? `В наличии ${q} ${pluralRu(q)}`
      : 'Нет в наличии';

    const priceText = item.__price;
    const priceClass = inStock ? 'is-stock' : 'is-empty';

    const dropdownId = `dd-${Math.random().toString(36).substring(2, 9)}`;

    return `
      <div class="dropdown"
           ${window.bootstrap ? 'data-bs-toggle="tooltip"' : ''}
           ${window.bootstrap ? 'data-bs-title="' + escapeHTML(hint) + '"' : 'title="' + escapeHTML(hint) + '"'}>
        <span class="price-tag ${priceClass}"
              role="button"
              data-bs-toggle="dropdown"
              data-bs-target="#${dropdownId}"
              data-bs-auto-close="true"
              aria-expanded="false"
              aria-label="${escapeHTML(hint)}">
          ${priceText}
        </span>
        <div class="dropdown-menu price-menu" id="${dropdownId}">
          <div class="price-menu-content">
            <input type="number" class="price-menu-input" value="1" min="1" max="9999">
            <span class="price-menu-arrow">→</span>
            <div class="price-menu-placeholder"></div>
            <button type="button" class="price-menu-btn" title="Поиск">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  getFeatHint(hintId) {
    return this._featHints.get(String(hintId ?? '').trim()) || '';
  }

  _renderInfoBtn(item, hintId) {
    const artRaw = item['Артикул'] || '';
    const hasFeat =
      !!item.__featHtml && String(item['Характеристики'] || '').trim() !== '';

    // Есть краткие характеристики — по клику показываем мини-подсказку.
    if (hasFeat && hintId) {
      return `
        <button type="button"
                class="info-circle feat-info has-feat-hint"
                data-article="${escapeHTML(artRaw)}"
                data-hint-id="${escapeHTML(hintId)}"
                title="Основные характеристики">i</button>
      `;
    }

    // Кратких характеристик нет — клик открывает полную карточку.
    return `
      <button type="button"
              class="info-circle feat-info"
              data-article="${escapeHTML(artRaw)}"
              title="Все характеристики">i</button>
    `;
  }

  _hintKeyBase(key) {
    // Убираем вольтаж из названия параметра, чтобы свернуть
    // одинаковые по смыслу строки (например, мощность при 380 и 400 В).
    return String(key || '')
      .toLowerCase()
      .replace(
        /\b(?:110|127|220|230|240|380|400|415|440|500|660|690|1000|1200|1250|6000|10000)\s*(?:ac|dc|в|v|кв)?\b/gi,
        ''
      )
      .replace(/\s+/g, ' ')
      .trim();
  }

  _buildFeatHint(item) {
    const raw = String(item['Характеристики'] || '').trim();
    if (!raw) return '';

    const rows = [];
    const seen = new Set();

    for (const line of raw.split(/\r?\n|;\s*/)) {
      const text = line.trim();
      if (!text) continue;

      const eq = text.lastIndexOf(' = ');
      const splitAt = eq !== -1 ? eq : text.indexOf('=');
      if (splitAt === -1) {
        rows.push(
          `<div class="feat-hint-row feat-hint-row--single"><span class="feat-hint-key">${escapeHTML(text)}</span></div>`
        );
        continue;
      }

      const key = text.slice(0, splitAt).trim();
      const val = text.slice(splitAt + (eq !== -1 ? 3 : 1)).trim();
      if (!key || !val) {
        rows.push(
          `<div class="feat-hint-row feat-hint-row--single"><span class="feat-hint-key">${escapeHTML(text)}</span></div>`
        );
        continue;
      }

      // Одинаковые значения в пределах одного параметра (380/400 В и т.п.)
      // не дублируем.
      const dedupKey = `${this._hintKeyBase(key)}|${val.toLowerCase()}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      rows.push(
        `<div class="feat-hint-row"><span class="feat-hint-key">${escapeHTML(key)}</span><span class="feat-hint-val">${escapeHTML(val)}</span></div>`
      );
    }

    if (!rows.length) return '';

    const art = String(item['Артикул'] || '').trim();
    const name = String(item['Наименование'] || '').trim();

    return `
      <div class="feat-hint" data-article="${escapeHTML(art)}" data-name="${escapeHTML(name)}">
        <div class="feat-hint-list">${rows.join('')}</div>
        <button type="button" class="feat-hint-more">
          <span class="feat-hint-more-label">Все характеристики</span>
          <span class="feat-hint-more-arrow" aria-hidden="true">→</span>
        </button>
      </div>
    `;
  }

  _renderDocs(docs, item) {
    if (!docs.length) return '—';

    const docsData = encodeURIComponent(JSON.stringify(docs));
    const nameForTips = (item['Наименование'] || '').trim();
    const artRaw = (item['Артикул'] || '').trim();

    return `
      <div class="dropdown">
        <button type="button"
                class="btn btn--outline btn--sm docs-btn"
                data-bs-toggle="dropdown"
                data-bs-auto-close="outside"
                aria-expanded="false"
                title="Документы">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"
               viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 4l2 2h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2h5z" fill="currentColor"/>
          </svg>
        </button>
        <ul class="dropdown-menu dropdown-menu-end docs-menu"
            data-name="${escapeHTML(nameForTips)}"
            data-art="${escapeHTML(artRaw)}"
            data-docs="${docsData}">
          <li class="px-3 py-2 text-muted">Загрузка…</li>
        </ul>
      </div>
    `;
  }

  _highlightText(escapedText, tokenPatterns) {
    if (!escapedText || !tokenPatterns.length) return escapedText;
    const uniq = [...new Set(tokenPatterns)].sort(
      (a, b) => b.length - a.length
    );
    const re = new RegExp(`(${uniq.join('|')})`, 'gi');
    return escapedText.replace(re, '<span class="highlight">$1</span>');
  }

  _showEmptyState(resultsBody, banner) {
    resultsBody.innerHTML = '';

    const resultsCount = document.getElementById('resultsCount');
    if (resultsCount) resultsCount.textContent = 'Найдено: 0 результатов';

    if (document.body.classList.contains('is-filter-mode')) {
      this._renderFilterEmptyRow(resultsBody);
      if (banner) banner.style.display = 'none';
      return;
    }

    const rawQuery = (
      document.getElementById('searchInput')?.value || ''
    ).trim();
    const isEmptyQuery = rawQuery.length === 0;

    if (banner) {
      const titleEl = document.getElementById('stateBannerTitle');
      const hintEl = document.getElementById('stateBannerHint');

      if (isEmptyQuery) {
        banner.className = 'no-results no-results--empty text-center py-4';
        if (titleEl) titleEl.textContent = 'Введите текст для поиска';
        if (hintEl) hintEl.textContent = '';
      } else {
        banner.className = 'no-results text-center py-4';
        if (titleEl)
          titleEl.textContent = 'По вашему запросу ничего не найдено';
        if (hintEl)
          hintEl.textContent =
            'Попробуйте изменить условия поиска или проверьте правописание';
      }
      banner.style.display = 'block';
    }
  }

  _renderFilterEmptyRow(resultsBody) {
    const cols = document.body.classList.contains('is-filter-mode') ? 3 : 4;
    resultsBody.innerHTML = `
      <tr class="table-empty-row">
        <td colspan="${cols}">По выбранным фильтрам ничего не найдено</td>
      </tr>
    `;
  }

  _initializeTooltips() {
    if (!window.bootstrap?.Tooltip) return;

    // Убираем старые Tooltips на .feat-info (если где-то остались)
    document.querySelectorAll('.feat-info').forEach(el => {
      const tt = window.bootstrap.Tooltip?.getInstance?.(el);
      tt?.dispose();
    });

    // Мини-подсказки создаются по клику в app.js (лениво), чтобы
    // не держать до 200 Bootstrap Popover'ов на каждый рендер.

    // Тултипы для цен (теперь на .dropdown обертке)
    document
      .querySelectorAll('.dropdown[data-bs-toggle="tooltip"]')
      .forEach(el => {
        const t = window.bootstrap.Tooltip.getInstance(el);
        if (t) t.dispose();

        const tt = new window.bootstrap.Tooltip(el, {
          html: false,
          placement: 'top',
          trigger: 'hover',
        });

        // Отключаем тултип при открытии dropdown внутри
        const btn = el.querySelector('[data-bs-toggle="dropdown"]');
        if (btn) {
          btn.addEventListener('show.bs.dropdown', () => {
            tt.disable();
            tt.hide();
          });
          btn.addEventListener('hidden.bs.dropdown', () => {
            tt.enable();
          });
        }
      });

    // Глобальные хендлеры ТОЛЬКО для поповеров .feat-info
    if (!window.__featPopoverGlobalHandlersAttached) {
      window.__featPopoverGlobalHandlersAttached = true;

      const hideAllFeatPopovers = () => {
        if (!window.bootstrap?.Popover) return;
        document.querySelectorAll('.feat-info').forEach(el => {
          const inst = window.bootstrap.Popover.getInstance(el);
          if (inst) {
            try {
              inst.dispose();
            } catch (_) {}
          }
        });
      };

      // Клик по документу:
      //  - НЕ закрываем, если клик по самой .feat-info
      //  - НЕ закрываем, если клик внутри .popover
      //  - иначе закрываем все поповеры характеристик
      document.addEventListener('click', e => {
        const target = e.target;

        // клик по "i" — отрабатывает сам Bootstrap (toggle), не мешаем
        if (target.closest('.feat-info')) return;

        // клик внутри любого popover — не закрываем характеристики,
        // чтобы можно было выделять/копировать текст
        if (target.closest('.popover')) return;

        hideAllFeatPopovers();
      });

      // Любой скролл (внутри таблицы, страницы и т.д.) закрывает только поповеры характеристик
      document.addEventListener(
        'scroll',
        () => {
          hideAllFeatPopovers();
        },
        { passive: true, capture: true }
      );
    }
  }
}
