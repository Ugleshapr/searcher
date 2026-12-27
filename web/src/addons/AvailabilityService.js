import { API_CONFIG } from '../modules/utils/config.js';
import { WAREHOUSES } from '../modules/utils/warehouses.js';
import { pluralRu } from '../modules/utils/helpers.js';

const AVAILABILITY_URL =
  'https://keaz.ru/restapi/catalog/service/availability_calculation_period.json';

/**
 * Приводит артикул к product_id API: только цифры, 6 знаков с ведущими нулями.
 */
export function normalizeProductId(raw) {
  let productId = String(raw ?? '').trim();
  if (!productId) return '';
  productId = productId.replace(/\D/g, '');
  if (!productId) return '';
  if (productId.length > 6) productId = productId.slice(0, 6);
  return productId.padStart(6, '0');
}

function parseDays(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === 'string') {
    const m = value.match(/\d+/);
    if (m) return parseInt(m[0], 10);
  }
  return null;
}

export function normalizePeriod(period) {
  if (!Array.isArray(period) || period.length === 0) {
    return { state: 'no_term', segments: [], message: '' };
  }

  const segments = period.map(p => ({
    quantity: p?.quantity != null && Number.isFinite(Number(p.quantity))
      ? Number(p.quantity)
      : null,
    days: parseDays(p?.days),
    rawDays: p?.days,
    message: typeof p?.message === 'string' ? p.message.trim() : '',
  }));

  const messages = segments.map(s => s.message).filter(Boolean);
  const numeric = segments.filter(s => s.days !== null);

  if (numeric.length > 0) {
    const maxDays = Math.max(...numeric.map(s => s.days));
    return {
      state: 'ok',
      days: maxDays,
      segments,
      message: messages.join(' '),
    };
  }

  return {
    state: 'message',
    segments,
    message: messages[0] || 'Уточняйте',
  };
}

/**
 * Service for checking product availability and delivery periods via API.
 */
export class AvailabilityService {
  async getWarehousePeriod(warehouse, productId, quantity, { signal } = {}) {
    const response = await fetch(AVAILABILITY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Hash: API_CONFIG.HASH,
      },
      body: JSON.stringify({
        warehouse_id: warehouse.apiId,
        product_id: Number(productId),
        quantity: Math.max(1, parseInt(quantity, 10) || 1),
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (data?.status?.code === 'error') {
      const msg = Array.isArray(data.status.messages)
        ? data.status.messages.join('; ')
        : 'Ошибка API';
      throw new Error(msg);
    }

    return {
      warehouseKey: warehouse.key,
      warehouseId: warehouse.apiId,
      ...normalizePeriod(data?.period),
    };
  }

  /**
   * Параллельно запрашивает сроки по выбранным складам.
   * quantities — { [warehouseKey]: quantity }, только положительные значения.
   */
  async getWarehousePeriods(productId, quantities, { signal } = {}) {
    const entries = await Promise.all(
      WAREHOUSES.filter(w => Number(quantities?.[w.key]) > 0).map(async w => {
        try {
          const result = await this.getWarehousePeriod(
            w,
            productId,
            quantities[w.key],
            { signal }
          );
          return { key: w.key, result };
        } catch (error) {
          if (error?.name === 'AbortError') {
            return { key: w.key, error };
          }
          return {
            key: w.key,
            result: {
              warehouseKey: w.key,
              warehouseId: w.apiId,
              state: 'error',
              message: error?.message || 'Ошибка запроса',
            },
          };
        }
      })
    );
    return entries;
  }
}

function formatDays(days) {
  const n = Number(days);
  return `${n} ${pluralRu(n, ['раб. день', 'раб. дня', 'раб. дней'])}`;
}

function formatSegmentLine(segment) {
  let term = '';
  if (segment.days != null) {
    term = formatDays(segment.days);
  } else if (segment.message) {
    term = segment.message;
  } else if (segment.rawDays != null && String(segment.rawDays).trim()) {
    term = String(segment.rawDays).trim();
  }

  const qty = segment.quantity != null ? `${segment.quantity} шт` : '';
  if (qty && term) return `${qty} — ${term}`;
  return term || qty;
}

export function getTermLines(result) {
  if (!result) return ['—'];
  if (result.state === 'ok') {
    const segments = Array.isArray(result.segments) ? result.segments : [];
    if (segments.length > 1) {
      const lines = segments.map(formatSegmentLine).filter(Boolean);
      if (lines.length > 0) return lines;
    }
    return [formatDays(result.days || 0)];
  }
  if (result.state === 'message') return ['Уточняйте'];
  if (result.state === 'no_term') return ['Нет срока'];
  return ['Ошибка'];
}

export function formatTerm(result) {
  return getTermLines(result).join(' ');
}

export function getTermStatusClass(result) {
  if (!result) return '';
  if (result.state === 'ok') return 'is-success';
  if (result.state === 'error') return 'is-error';
  return 'is-warning';
}

export function getTermTooltip(result) {
  if (!result) return '';
  if (result.state === 'message') return result.message || '';
  if (result.state === 'error') return result.message || 'Ошибка запроса';
  if (result.state === 'ok' && Array.isArray(result.segments) && result.segments.length > 1) {
    return getTermLines(result).join('\n');
  }
  return result.message || '';
}
