/* analytics.js — собственный счётчик уникальных браузеров за день.
 * Без сторонних библиотек и cookies: анонимный uid в localStorage, один POST на загрузку страницы.
 * Админский токен сюда не передаётся — для /hit он не нужен.
 */
(function () {
  'use strict';

  const ENDPOINT = 'https://pdf-tools-extractor.ru/api/analytics/hit';
  const STORAGE_KEY = 'keaz_analytics_uid';
  const UID_RE = /^[A-Za-z0-9_-]{8,64}$/;

  function isBotLike() {
    try {
      if (navigator.webdriver === true) return true;
    } catch (_) {}
    const ua = String(navigator.userAgent || '');
    if (!ua) return true;
    return /bot|crawler|spider|slurp|headless|puppeteer|playwright|selenium|phantomjs|python|curl|wget|httpclient|node-fetch|axios|okhttp|go-http-client|java\//i.test(ua);
  }

  function generateId() {
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        let id = '';
        for (let i = 0; i < bytes.length; i += 1) {
          id += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return id;
      }
    } catch (_) {}
    return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 18);
  }

  try {
    // Считаем только production по HTTPS; dev-превью и локальный запуск не учитываем.
    if (location.protocol !== 'https:') return;
    if (/(?:^|\/)dev(?:\/|$)/.test(location.pathname)) return;
    if (isBotLike()) return;

    let uid = '';
    try {
      uid = localStorage.getItem(STORAGE_KEY) || '';
    } catch (_) {}
    if (!UID_RE.test(uid)) {
      uid = generateId();
      try {
        localStorage.setItem(STORAGE_KEY, uid);
      } catch (_) {}
    }

    const payload = JSON.stringify({ uid: uid, page: 'base', env: 'prod' });
    const type = 'text/plain;charset=UTF-8';

    if (navigator.sendBeacon && typeof Blob === 'function') {
      const blob = new Blob([payload], { type: type });
      if (navigator.sendBeacon(ENDPOINT, blob)) return;
    }

    fetch(ENDPOINT, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': type },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch (_) {
    // Счётчик не должен мешать работе приложения.
  }
})();
