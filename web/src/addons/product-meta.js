/**
 * Ленивая загрузка статических метаданных товаров:
 *   - product_meta.json.gz: артикул -> [ТН ВЭД, category_id]
 *   - category_designations.json.gz: category_id -> структура условных обозначений
 *   - mpt_registry.json.gz: артикул -> номер реестровой записи МПТ
 * Первые два файла генерируются вручную automation/fetch_api_metadata.py,
 * третий — automation/build_mpt_registry.mjs. Всё кэшируется в IndexedDB.
 */
(function () {
  'use strict';

  const DB_NAME = 'keaz_specs_cache';
  const STORE = 'specs';
  const KEY_META = 'product_meta';
  const KEY_DESIGNATIONS = 'category_designations';
  const KEY_MPT = 'mpt_registry';
  const META_URL = 'src/addons/product_meta.json.gz';
  const DESIGNATIONS_URL = 'src/addons/category_designations.json.gz';
  const MPT_URL = 'src/addons/mpt_registry.json.gz';

  let _metaData = null;
  let _metaLoading = null;
  let _designationsData = null;
  let _designationsLoading = null;
  let _mptData = null;
  let _mptLoading = null;

  function openIDB() {
    return new Promise(resolve => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE);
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
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  async function idbSet(key, value) {
    try {
      const db = await openIDB();
      if (!db) return;
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
    } catch (_) {}
  }

  function appVersion() {
    return document.documentElement.getAttribute('data-app-version') || '0';
  }

  async function baseVersion() {
    try {
      const cached = window.App?.dbLoader?.localVersion?.version;
      if (cached) return String(cached);
    } catch (_) {}
    try {
      const resp = await fetch(`version.json?_t=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.version) return String(data.version);
      }
    } catch (_) {}
    return 'unknown';
  }

  async function cacheVersion() {
    return `${appVersion()}:${await baseVersion()}`;
  }

  async function loadGzipData(url, cacheKey) {
    const version = await cacheVersion();
    const cached = await idbGet(cacheKey);
    if (cached && cached.version === version && cached.data && cached.data.items) {
      return cached.data;
    }

    if (typeof DecompressionStream !== 'function') return null;

    try {
      const resp = await fetch(`${url}?v=${encodeURIComponent(version)}`);
      if (!resp.ok) return null;
      const stream = resp.body.pipeThrough(new DecompressionStream('gzip'));
      const data = await new Response(stream).json();
      if (!data || !data.items) return null;
      idbSet(cacheKey, { version, data });
      return data;
    } catch (err) {
      console.warn('[ProductMeta] load failed:', url, err);
      return null;
    }
  }

  function loadProductMeta() {
    if (_metaData) return Promise.resolve(_metaData);
    if (_metaLoading) return _metaLoading;
    _metaLoading = loadGzipData(META_URL, KEY_META)
      .then(data => {
        _metaData = data;
        return data;
      })
      .finally(() => {
        _metaLoading = null;
      });
    return _metaLoading;
  }

  function loadDesignations() {
    if (_designationsData) return Promise.resolve(_designationsData);
    if (_designationsLoading) return _designationsLoading;
    _designationsLoading = loadGzipData(DESIGNATIONS_URL, KEY_DESIGNATIONS)
      .then(data => {
        _designationsData = data;
        return data;
      })
      .finally(() => {
        _designationsLoading = null;
      });
    return _designationsLoading;
  }

  function loadMptRegistry() {
    if (_mptData) return Promise.resolve(_mptData);
    if (_mptLoading) return _mptLoading;
    _mptLoading = loadGzipData(MPT_URL, KEY_MPT)
      .then(data => {
        _mptData = data;
        return data;
      })
      .finally(() => {
        _mptLoading = null;
      });
    return _mptLoading;
  }

  async function ensureLoaded() {
    const [meta, designations, mpt] = await Promise.all([
      loadProductMeta().catch(() => null),
      loadDesignations().catch(() => null),
      loadMptRegistry().catch(() => null),
    ]);
    return { meta, designations, mpt };
  }

  function ensureMptLoaded() {
    return loadMptRegistry().catch(() => null);
  }

  function isMptReady() {
    return !!_mptData?.items;
  }

  function getMptNumber(article) {
    const key = String(article ?? '').trim();
    if (!key || !_mptData?.items) return '';
    const value = _mptData.items[key];
    return value == null ? '' : String(value).trim();
  }

  let _preloadStarted = false;
  function preload() {
    if (_preloadStarted) return;
    _preloadStarted = true;
    const run = () => {
      loadMptRegistry().catch(() => null);
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 2500 });
    } else {
      window.setTimeout(run, 800);
    }
  }

  function getProductInfo(article) {
    const key = String(article ?? '').trim();
    if (!key || !_metaData?.items) return null;
    const value = _metaData.items[key];
    if (!Array.isArray(value)) return null;
    return {
      tnved: String(value[0] ?? '').trim(),
      categoryId: value[1] != null ? String(value[1]) : '',
    };
  }

  function getCategoryDesignation(categoryId) {
    const key = String(categoryId ?? '').trim();
    if (!key || !_designationsData?.items) return null;
    return _designationsData.items[key] || null;
  }

  const ALLOWED_TAGS = new Set([
    'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'SUB', 'SUP', 'SPAN', 'DIV',
    'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH',
    'H3', 'H4', 'H5', 'SMALL', 'BLOCKQUOTE',
  ]);
  const DROP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'FORM',
    'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'NOSCRIPT', 'SVG', 'IMG', 'VIDEO',
    'AUDIO', 'CANVAS',
  ]);
  const ALLOWED_ATTRS = new Set(['colspan', 'rowspan']);

  function sanitizeNode(node) {
    if (!node) return;
    const children = Array.from(node.childNodes || []);
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE) {
        child.remove();
        continue;
      }
      const tag = child.tagName.toUpperCase();
      if (DROP_TAGS.has(tag)) {
        child.remove();
        continue;
      }
      if (!ALLOWED_TAGS.has(tag)) {
        sanitizeNode(child);
        while (child.firstChild) node.insertBefore(child.firstChild, child);
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes || [])) {
        if (!ALLOWED_ATTRS.has(attr.name.toLowerCase())) {
          child.removeAttribute(attr.name);
        }
      }
      sanitizeNode(child);
    }
  }

  function sanitizeHtml(html) {
    if (!html) return '';
    try {
      const doc = new DOMParser().parseFromString(String(html), 'text/html');
      sanitizeNode(doc.body);
      return doc.body.innerHTML;
    } catch (_) {
      return '';
    }
  }

  window.ProductMeta = {
    ensureLoaded,
    ensureMptLoaded,
    isMptReady,
    loadProductMeta,
    loadDesignations,
    loadMptRegistry,
    getProductInfo,
    getMptNumber,
    getCategoryDesignation,
    preload,
    sanitizeHtml,
  };

  if (typeof document !== 'undefined') {
    const startPreload = () => preload();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startPreload, { once: true });
    } else {
      startPreload();
    }
  }
})();
