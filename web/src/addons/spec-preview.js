/**
 * spec-preview.js — компактное превью характеристик для подсказки по «i».
 * Данные: products_spec_preview.json.gz, формат { v, items: { art: [[title, value], ...] } }.
 * Кешируется в том же IndexedDB, что и остальные specs, с ключом по версии базы.
 */
(function () {
  'use strict';

  const DB_NAME = 'keaz_specs_cache';
  const STORE = 'specs';
  let _cache = null;
  let _loading = null;
  let _preloadStarted = false;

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

  function appVersion() {
    return document.documentElement.getAttribute('data-app-version') || '0';
  }

  async function load() {
    if (_cache) return _cache;
    if (_loading) return _loading;

    _loading = (async () => {
      const version = `${appVersion()}:${await baseVersion()}`;
      const key = 'spec_preview';
      const cached = await idbGet(key);
      if (cached && cached.version === version && cached.data?.items) {
        _cache = cached.data;
        return cached.data;
      }

      if (typeof DecompressionStream !== 'function') return null;

      try {
        const resp = await fetch(
          `src/addons/products_spec_preview.json.gz?v=${encodeURIComponent(version)}`
        );
        if (!resp.ok) return null;
        const stream = resp.body.pipeThrough(new DecompressionStream('gzip'));
        const data = await new Response(stream).json();
        if (!data || !data.items) return null;
        _cache = data;
        idbSet(key, { version, data });
        return data;
      } catch (err) {
        console.warn('[SpecPreview] load failed:', err);
        return null;
      }
    })();

    try {
      return await _loading;
    } finally {
      _loading = null;
    }
  }

  function get(article) {
    if (!_cache || !_cache.items) return null;
    const rows = _cache.items[String(article ?? '').trim()];
    return Array.isArray(rows) && rows.length ? rows : null;
  }

  function isReady() {
    return !!_cache;
  }

  function preload() {
    if (_preloadStarted) return;
    _preloadStarted = true;
    const run = () => { load(); };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 2500 });
    } else {
      window.setTimeout(run, 800);
    }
  }

  document.addEventListener('app:data-ready', () => {
    // База могла обновиться в фоне — перечитываем превью под новую версию.
    _cache = null;
    _preloadStarted = false;
    preload();
  });
  // Если скрипт подключён после первого data-ready.
  if (window.App?.data?.length) preload();

  window.SpecPreview = { load, get, isReady, preload };
})();
