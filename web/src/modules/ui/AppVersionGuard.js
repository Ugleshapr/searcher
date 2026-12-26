// Проверка версии приложения: принудительно переводит открытую вкладку
// на новый деплой. База обновляется отдельно через db_loader/version.json.

const CHECK_INTERVAL_MS = 60 * 1000;
const VISIBILITY_THROTTLE_MS = 30 * 1000;
const RELOAD_DELAY_MS = 3000;
const RETRY_PROBE_MS = 15 * 1000;
const RELOAD_LOOP_WINDOW_MS = 10 * 1000;

const PENDING_QUERY_KEY = 'app:pendingQuery';
const PENDING_SCROLL_KEY = 'app:pendingScroll';
const RELOADED_FOR_KEY = 'app:reloadedForVersion';
const RELOADED_AT_KEY = 'app:reloadedForAt';

let started = false;
let lastCheck = 0;
let currentVersion = '';
let pendingVersion = '';
let probeTimer = null;
let countdownTimer = null;
let countdownInterval = null;

export function buildReloadUrl(currentHref, targetVersion, nonce = Date.now()) {
  const url = new URL(currentHref);
  if (/\/index\.html?$/i.test(url.pathname)) {
    url.pathname = url.pathname.replace(/index\.html?$/i, '');
  } else if (url.pathname.endsWith('/')) {
    url.pathname = `${url.pathname}index.html`;
  } else {
    url.pathname = `${url.pathname}/index.html`;
  }
  url.searchParams.set('_v', `${targetVersion}-${nonce}`);
  return url.toString();
}

export function extractHtmlVersion(html) {
  const match = String(html || '').match(/data-app-version\s*=\s*["']([^"']+)["']/i);
  return match ? match[1].trim() : '';
}

export function initAppVersionGuard(appVersion) {
  if (started) return;
  started = true;
  currentVersion = String(appVersion || '').trim();

  stripCacheBuster();

  restorePendingState();

  // Проверяем после старта: если HTML пришёл из старого кеша,
  // app-version.json это покажет.
  window.setTimeout(() => checkForUpdate(true), 1500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForUpdate(false);
      if (pendingVersion && !probeTimer && !countdownTimer) {
        probeForVersion(pendingVersion);
      }
    }
  });

  window.setInterval(() => checkForUpdate(false), CHECK_INTERVAL_MS);
}

async function checkForUpdate(force) {
  if (!currentVersion) return;

  const now = Date.now();
  if (!force && now - lastCheck < VISIBILITY_THROTTLE_MS) return;
  lastCheck = now;

  try {
    const resp = await fetch(`app-version.json?_t=${now}`, { cache: 'no-store' });
    if (!resp.ok) return;

    const data = await resp.json();
    const remoteVersion = String(data?.version || '').trim();
    if (!remoteVersion || remoteVersion === currentVersion) return;
    if (remoteVersion === pendingVersion) return;

    forceUpdate(remoteVersion);
  } catch (err) {
    console.warn('[APP VERSION CHECK]', err);
  }
}

function forceUpdate(remoteVersion) {
  // Защита от слишком частых перезагрузок, если HTML ещё отдаётся из кэша.
  const lastFor = sessionStorage.getItem(RELOADED_FOR_KEY);
  const lastAt = Number(sessionStorage.getItem(RELOADED_AT_KEY) || 0);
  if (lastFor === remoteVersion && Date.now() - lastAt < RELOAD_LOOP_WINDOW_MS) {
    return;
  }

  pendingVersion = remoteVersion;
  savePendingState();
  probeForVersion(remoteVersion);
}

async function probeForVersion(version) {
  if (!pendingVersion || pendingVersion !== version || countdownTimer) return;
  if (probeTimer) {
    window.clearTimeout(probeTimer);
    probeTimer = null;
  }

  // GitHub Pages/Fastly кэширует по пути и игнорирует query на 10 минут.
  // Поэтому пробуем альтернативный путь (/ ↔ /index.html) и проверяем,
  // что он уже содержит нужную версию приложения.
  const url = buildReloadUrl(window.location.href, version);
  const ready = await urlHasVersion(url, version);
  if (!pendingVersion || pendingVersion !== version || countdownTimer) return;

  if (ready) {
    scheduleReload(url, version);
    return;
  }

  probeTimer = window.setTimeout(() => {
    probeTimer = null;
    probeForVersion(version);
  }, RETRY_PROBE_MS);
}

async function urlHasVersion(url, version) {
  try {
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) return false;
    const html = await resp.text();
    return extractHtmlVersion(html) === version;
  } catch (_) {
    return false;
  }
}

function scheduleReload(url, version) {
  if (document.visibilityState === 'hidden') {
    reloadNow(url, version);
    return;
  }

  showOverlay();

  const text = document.getElementById('appUpdateText');
  let seconds = Math.ceil(RELOAD_DELAY_MS / 1000);

  const tick = () => {
    if (text) {
      text.textContent = `Версия сайта обновилась. Перезагружаем через ${seconds}…`;
    }
    if (seconds > 0) seconds -= 1;
  };

  tick();
  countdownInterval = window.setInterval(tick, 1000);
  countdownTimer = window.setTimeout(() => {
    window.clearInterval(countdownInterval);
    countdownInterval = null;
    countdownTimer = null;
    reloadNow(url, version);
  }, RELOAD_DELAY_MS);
}

function reloadNow(url, version) {
  if (version) {
    sessionStorage.setItem(RELOADED_FOR_KEY, version);
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  }
  savePendingState();
  window.location.replace(url);
}

function stripCacheBuster() {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_v')) return;
    url.searchParams.delete('_v');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch (err) {
    console.warn('[APP VERSION CHECK] cache-buster cleanup failed', err);
  }
}

function showOverlay() {
  if (document.getElementById('appUpdateOverlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'appUpdateOverlay';
  overlay.className = 'app-update-overlay';
  overlay.innerHTML = `
    <div class="app-update-card" role="status" aria-live="assertive">
      <div class="app-update-spinner"></div>
      <div class="app-update-title">Обновляем приложение</div>
      <div class="app-update-text" id="appUpdateText">Версия сайта обновилась…</div>
    </div>
  `;
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-visible'));
}

function savePendingState() {
  const input = document.getElementById('searchInput');
  const table = document.querySelector('#resultsSection .table-responsive');

  if (input && input.value.trim()) {
    sessionStorage.setItem(PENDING_QUERY_KEY, input.value);
  } else {
    sessionStorage.removeItem(PENDING_QUERY_KEY);
  }

  if (table && table.scrollTop > 0) {
    sessionStorage.setItem(PENDING_SCROLL_KEY, String(table.scrollTop));
  } else {
    sessionStorage.removeItem(PENDING_SCROLL_KEY);
  }
}

function restorePendingState() {
  const query = sessionStorage.getItem(PENDING_QUERY_KEY);
  const scroll = sessionStorage.getItem(PENDING_SCROLL_KEY);

  sessionStorage.removeItem(PENDING_QUERY_KEY);
  sessionStorage.removeItem(PENDING_SCROLL_KEY);

  if (!query) return;

  let restored = false;

  const restore = () => {
    if (restored) return;
    restored = true;

    const input = document.getElementById('searchInput');
    if (!input) return;

    if (!input.value) {
      input.value = query;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    if (scroll) {
      document.addEventListener(
        'results:rendered',
        () => {
          const table = document.querySelector('#resultsSection .table-responsive');
          if (table) table.scrollTop = Number(scroll) || 0;
        },
        { once: true }
      );
    }
  };

  const tryRestore = () => {
    if (restored) return;
    if (
      !window.App ||
      !Array.isArray(window.App.data) ||
      window.App.data.length === 0
    ) {
      return;
    }
    restore();
  };

  tryRestore();
  document.addEventListener('app:data-ready', tryRestore, { once: true });
  document.addEventListener('app:ready', tryRestore, { once: true });
  window.setTimeout(tryRestore, 10000);
}
