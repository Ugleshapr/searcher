const SEEN_KEY = 'whatsnew_seen_id';

function escHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMarkdown(text) {
  let html = escHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  return html;
}

function renderMarkdown(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let listOpen = false;
  let topItemOpen = false;
  let nestedListOpen = false;
  let paragraph = [];

  const closeList = () => {
    if (!listOpen) return;
    if (nestedListOpen) {
      out.push('</ul>');
      nestedListOpen = false;
    }
    if (topItemOpen) {
      out.push('</li>');
      topItemOpen = false;
    }
    out.push('</ul>');
    listOpen = false;
  };

  const flushParagraph = () => {
    if (!paragraph.length) return;
    out.push(`<p>${paragraph.join(' ')}</p>`);
    paragraph = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }

    if (/^<!--.*-->$/.test(line)) continue;

    const heading = line.match(/^(#{2,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = Math.min(4, Math.max(3, heading[1].length));
      out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    const listItem = rawLine.match(/^([ \t]*)[-*]\s+(.+)$/);
    if (listItem) {
      flushParagraph();
      const indent = listItem[1].replace(/\t/g, '  ').length;
      const content = inlineMarkdown(listItem[2]);
      if (indent >= 2 && listOpen && topItemOpen) {
        if (!nestedListOpen) {
          out.push('<ul>');
          nestedListOpen = true;
        }
        out.push(`<li>${content}</li>`);
      } else {
        if (nestedListOpen) {
          out.push('</ul>');
          nestedListOpen = false;
        }
        if (topItemOpen) {
          out.push('</li>');
          topItemOpen = false;
        }
        if (!listOpen) {
          out.push('<ul>');
          listOpen = true;
        }
        out.push(`<li>${content}`);
        topItemOpen = true;
      }
      continue;
    }

    closeList();
    paragraph.push(inlineMarkdown(line));
  }

  flushParagraph();
  closeList();
  return out.join('');
}

function parseReleases(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const releases = [];
  let pendingId = '';
  let current = null;

  const pushCurrent = () => {
    if (!current) return;
    const fullTitle = current.title.trim();
    const versionMatch = fullTitle.match(/\bv\d+(?:\.\d+)*\b/i);
    const version = versionMatch ? versionMatch[0] : '';
    const title = version
      ? fullTitle.replace(/^v\d+(?:\.\d+)*\s*[—–-]\s*/i, '').trim() || fullTitle
      : fullTitle;
    const id = current.id || (version ? version.toLowerCase() : `release-${releases.length + 1}`);
    releases.push({
      id,
      version,
      title,
      fullTitle,
      markdown: current.lines.join('\n').trim(),
    });
    current = null;
  };

  for (const line of lines) {
    const marker = line.match(/^\s*<!--\s*whatsnew-id:\s*([A-Za-z0-9._-]+)\s*-->\s*$/i);
    if (marker) {
      pendingId = marker[1];
      continue;
    }

    const heading = line.match(/^#\s+(.+?)\s*$/);
    if (heading) {
      pushCurrent();
      current = { id: pendingId, title: heading[1], lines: [] };
      pendingId = '';
      continue;
    }

    if (current) current.lines.push(line);
  }

  pushCurrent();
  return releases.filter(release => release.title);
}

export class WhatsNew {
  static parseReleases = parseReleases;
  static renderMarkdown = renderMarkdown;

  constructor(appVersion) {
    this.appVersion = appVersion;
    this.btn = null;
    this.modalEl = null;
    this.modal = null;
    this.releases = null;
    this.loadPromise = null;
    this.seenId = '';
  }

  getReleaseUrl() {
    return `src/addons/whatsnew/Release.md?v=${encodeURIComponent(this.appVersion || '0')}`;
  }

  async loadReleases() {
    if (this.releases) return this.releases;
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      const res = await fetch(this.getReleaseUrl(), { cache: 'no-store' });
      if (!res.ok) throw new Error(`Release notes not found: ${res.status}`);
      const markdown = await res.text();
      this.releases = parseReleases(markdown);
      return this.releases;
    })();

    try {
      return await this.loadPromise;
    } catch (err) {
      console.warn('[WhatsNew]', err);
      this.releases = [];
      return this.releases;
    } finally {
      this.loadPromise = null;
    }
  }

  readSeenId() {
    try {
      return localStorage.getItem(SEEN_KEY) || '';
    } catch {
      return '';
    }
  }

  markSeen(id) {
    this.seenId = id;
    try {
      localStorage.setItem(SEEN_KEY, id);
    } catch {}
  }

  updateButton() {
    const btn = this.btn;
    if (!btn) return;

    const latest = this.releases?.[0];
    const isUnread = !!(latest && this.seenId !== latest.id);
    btn.hidden = false;
    btn.classList.toggle('is-unread', isUnread);
    btn.title = isUnread ? 'Что нового — есть обновления' : 'Что нового';
    btn.setAttribute(
      'aria-label',
      isUnread ? 'Что нового — есть обновления' : 'Что нового'
    );
  }

  renderRelease(release) {
    const badge = document.getElementById('whatsnewVersionBadge');
    const title = document.getElementById('whatsnewTitle');
    const body = document.getElementById('whatsnewBody');
    const history = document.getElementById('whatsnewHistory');
    const historyList = document.getElementById('whatsnewHistoryList');

    if (badge) badge.textContent = release.version || 'NEW';
    if (title) title.textContent = release.title;
    if (body) {
      body.innerHTML = `<div class="whatsnew-content">${renderMarkdown(release.markdown)}</div>`;
    }

    const previous = (this.releases || []).slice(1);
    if (historyList && history) {
      if (!previous.length) {
        history.hidden = true;
        historyList.innerHTML = '';
      } else {
        history.hidden = false;
        historyList.innerHTML = previous
          .map(
            item => `
              <details class="whatsnew-history__item">
                <summary>
                  <span class="whatsnew-history__version">${escHtml(item.version || '—')}</span>
                  <span class="whatsnew-history__title">${escHtml(item.title)}</span>
                </summary>
                <div class="whatsnew-history__content whatsnew-content">
                  ${renderMarkdown(item.markdown)}
                </div>
              </details>`
          )
          .join('');
      }
    }
  }

  async open() {
    await this.loadReleases();
    const latest = this.releases?.[0];
    if (!latest) {
      const badge = document.getElementById('whatsnewVersionBadge');
      const title = document.getElementById('whatsnewTitle');
      const body = document.getElementById('whatsnewBody');
      if (badge) badge.textContent = '—';
      if (title) title.textContent = 'Что нового';
      if (body) {
        body.innerHTML =
          '<div class="whatsnew-content"><p>Не удалось загрузить заметки о выпуске.</p></div>';
      }
      const history = document.getElementById('whatsnewHistory');
      if (history) history.hidden = true;
    } else {
      this.renderRelease(latest);
      this.markSeen(latest.id);
      this.updateButton();
    }

    if (!this.modal) return;
    this.modal.show();
  }

  init() {
    this.btn = document.getElementById('whatsNewBtn');
    this.seenId = this.readSeenId();

    const modalEl = document.getElementById('whatsnewModal');
    this.modalEl = modalEl;
    if (modalEl && window.bootstrap?.Modal) {
      this.modal = window.bootstrap.Modal.getOrCreateInstance(modalEl, {
        backdrop: true,
        keyboard: true,
        focus: true,
      });

      const hide = () => this.modal?.hide();
      document.getElementById('whatsnewOkBtn')?.addEventListener('click', hide);
      document.getElementById('whatsnewCloseX')?.addEventListener('click', hide);
    }

    this.btn?.addEventListener('click', () => {
      this.open();
    });

    return this.loadReleases().then(() => {
      this.updateButton();
      return this.releases;
    });
  }
}
