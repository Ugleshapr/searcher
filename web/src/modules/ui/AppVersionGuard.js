// Проверка версии приложения: принудительно переводит открытую вкладку
// на новый деплой. База обновляется отдельно через db_loader/version.json.

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // fallback: раз в сутки
const VISIBILITY_THROTTLE_MS = 5 * 60 * 1000; // не чаще раза в 5 минут при возврате
const RELOAD_DELAY_MS = 3000;

const PENDING_QUERY_KEY = 'app:pendingQuery';
const PENDING_SCROLL_KEY = 'app:pendingScroll';
const RELOADED_FOR_KEY = 'app:reloadedForVersion';

let started = false;
let updating = false;
let lastCheck = 0;
let currentVersion = '';
let targetVersion = '';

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
    } else if (updating) {
      // В скрытой вкладке можно перезагружаться сразу, пользователь не увидит.
      reloadNow();
    }
  });

  window.setInterval(() => checkForUpdate(false), CHECK_INTERVAL_MS);
}

async function checkForUpdate(force) {
  if (!currentVersion || updating) return;

  const now = Date.now();
  if (!force && now - lastCheck < VISIBILITY_THROTTLE_MS) return;
  lastCheck = now;

  try {
    const resp = await fetch(`app-version.json?_t=${now}`, { cache: 'no-store' });
    if (!resp.ok) return;

    const data = await resp.json();
    const remoteVersion = String(data?.version || '').trim();
    if (!remoteVersion || remoteVersion === currentVersion) return;

    forceUpdate(remoteVersion);
  } catch (err) {
    console.warn('[APP VERSION CHECK]', err);
  }
}

function forceUpdate(remoteVersion) {
  if (updating) return;

  // Защита от цикла, если HTML остался в старом кеше.
  if (sessionStorage.getItem(RELOADED_FOR_KEY) === remoteVersion) return;

  updating = true;
  targetVersion = remoteVersion;
  savePendingState();

  if (document.visibilityState === 'hidden') {
    reloadNow();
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
  const timer = window.setInterval(tick, 1000);

  window.setTimeout(() => {
    window.clearInterval(timer);
    reloadNow();
  }, RELOAD_DELAY_MS);
}

function reloadNow() {
  if (targetVersion) {
    sessionStorage.setItem(RELOADED_FOR_KEY, targetVersion);
  }
  // GitHub Pages отдаёт index.html с max-age=600, поэтому обычный reload
  // может вернуть старую страницу. Одноразовый параметр обходит кэш.
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_v', targetVersion || String(Date.now()));
    window.location.replace(url.toString());
    return;
  } catch (err) {
    console.warn('[APP VERSION CHECK] cache-bust reload failed', err);
  }
  window.location.reload();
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
