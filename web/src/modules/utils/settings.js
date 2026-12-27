(function () {
  const COLOR_KEY = 'plAccentColor';
  const THEME_KEY = 'plTheme';
  const ART_LABEL_KEY = 'plAddArtLabel';
  const RELAXED_KEY = 'plRelaxedSearch';
  const OPRESH_KEY = 'plOpreshMode';
  const DEFAULT_COLOR = '#21808d';
  const DARK_DEFAULT_COLOR = '#58a366';

  const $ = id => document.getElementById(id);

  const applyTheme = theme => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
      root.setAttribute('data-color-scheme', 'dark');
      root.classList.add('theme-dark');
    } else {
      root.setAttribute('data-theme', 'light');
      root.setAttribute('data-color-scheme', 'light');
      root.classList.remove('theme-dark');
    }
  };

  const syncThemeSwitch = theme => {
    document.querySelectorAll('.theme-segmented__option').forEach(option => {
      const active = option.dataset.themeChoice === theme;
      option.classList.toggle('is-active', active);
      option.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };

  const loadStoredTheme = () => {
    const saved = localStorage.getItem(THEME_KEY) || 'light';
    applyTheme(saved);
    syncThemeSwitch(saved);
    return saved;
  };

  const normalizeHex = v => {
    v = (v || '').trim().replace(/^#/, '');
    return /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : null;
  };

  const applyColor = hex => {
    const root = document.documentElement;
    root.style.setProperty('--color-primary', hex);

    const rgb = hexToRgbObj(hex);
    if (rgb) {
      root.style.setProperty('--color-primary-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
      root.style.setProperty('--color-primary-light', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.12)`);

      const hsl = rgbToHsl(rgb);
      const hoverHsl = { ...hsl, l: Math.min(hsl.l + 0.12, 1) }; // чуть светлее
      const hoverHex = hslToHex(hoverHsl);

      root.style.setProperty('--color-primary-hover', hoverHex);
    }
  };

  const hexToRgbObj = hex => {
    const v = normalizeHex(hex);
    if (!v) return null;
    return {
      r: parseInt(v.slice(1, 3), 16),
      g: parseInt(v.slice(3, 5), 16),
      b: parseInt(v.slice(5, 7), 16),
    };
  };

  const rgbToHsl = ({ r, g, b }) => {
    ((r /= 255), (g /= 255), (b /= 255));
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b);
    let h,
      s,
      l = (max + min) / 2;
    if (max === min) {
      h = s = 0;
    } else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r:
          h = (g - b) / d + (g < b ? 6 : 0);
          break;
        case g:
          h = (b - r) / d + 2;
          break;
        case b:
          h = (r - g) / d + 4;
          break;
      }
      h /= 6;
    }
    return { h, s, l };
  };

  const hslToHex = ({ h, s, l }) => {
    const toHex = x => {
      const v = Math.round(x * 255).toString(16);
      return v.length === 1 ? '0' + v : v;
    };
    const a = s * Math.min(l, 1 - l);
    const f = n => {
      const k = (n + h * 12) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  };

  const defaultColorForTheme = theme =>
    theme === 'dark' ? DARK_DEFAULT_COLOR : DEFAULT_COLOR;

  const loadStoredColor = theme => {
    const saved = localStorage.getItem(COLOR_KEY);
    const hex = normalizeHex(saved) || defaultColorForTheme(theme);
    applyColor(hex);
    return hex;
  };

  const loadStoredArtLabel = appSettings => {
    const stored = localStorage.getItem(ART_LABEL_KEY);
    appSettings.addArtLabel = stored === '1';
  };
  const loadStoredRelaxed = appSettings => {
    const stored = localStorage.getItem(RELAXED_KEY);
    const val = stored === '1';
    appSettings.relaxedSearch = val;
    appSettings.smartSearch = val;
  };
  const loadStoredOpresh = appSettings => {
    const stored = localStorage.getItem(OPRESH_KEY);
    appSettings.opreshMode = stored === '1';
  };

  const init = () => {
    // глобальный объект настроек
    const appSettings = (window.AppSettings = window.AppSettings || {});

    const currentTheme = loadStoredTheme();
    const currentColor = loadStoredColor(currentTheme);
    loadStoredArtLabel(appSettings);
    loadStoredRelaxed(appSettings);
    loadStoredOpresh(appSettings);

    const btn = $('settingsBtn');
    const menu = $('settingsMenu');
    if (!btn || !menu) return;

    const input = $('accentColorInput');
    const applyBtn = $('accentColorApply');
    const resetBtn = $('accentColorReset');
    const errorEl = $('accentColorError');
    const themeOptions = menu.querySelectorAll('.theme-segmented__option');
    const artCheckbox = $('addArtLabel');
    const relaxedCheckbox = $('relaxedSearch');
    const opreshCheckbox = $('opreshMode');

    if (input) input.value = currentColor;
    if (errorEl) errorEl.textContent = '';

    themeOptions.forEach(option => {
      option.addEventListener('click', () => {
        const next = option.dataset.themeChoice === 'dark' ? 'dark' : 'light';
        applyTheme(next);
        syncThemeSwitch(next);
        localStorage.setItem(THEME_KEY, next);
        if (!localStorage.getItem(COLOR_KEY)) {
          const hex = defaultColorForTheme(next);
          applyColor(hex);
          if (input) input.value = hex;
        }
      });
    });

    if (artCheckbox) {
      artCheckbox.checked = !!appSettings.addArtLabel;
      artCheckbox.addEventListener('change', () => {
        const value = artCheckbox.checked;
        appSettings.addArtLabel = value;
        if (value) {
          localStorage.setItem(ART_LABEL_KEY, '1');
        } else {
          localStorage.removeItem(ART_LABEL_KEY);
        }
      });
    }

    if (relaxedCheckbox) {
      relaxedCheckbox.checked = !!appSettings.relaxedSearch;
      relaxedCheckbox.addEventListener('change', () => {
        const value = relaxedCheckbox.checked;
        appSettings.relaxedSearch = value;
        appSettings.smartSearch = value;
        if (value) {
          localStorage.setItem(RELAXED_KEY, '1');
        } else {
          localStorage.removeItem(RELAXED_KEY);
        }
        if (window.App && typeof window.App.performSearch === 'function') {
          window.App.performSearch();
        }
      });
    }

    if (opreshCheckbox) {
      opreshCheckbox.checked = !!appSettings.opreshMode;
      opreshCheckbox.addEventListener('change', () => {
        const value = opreshCheckbox.checked;
        appSettings.opreshMode = value;
        if (value) {
          localStorage.setItem(OPRESH_KEY, '1');
        } else {
          localStorage.removeItem(OPRESH_KEY);
        }
      });
    }

    const close = () => {
      menu.hidden = true;
    };
    const open = () => {
      menu.hidden = false;

      const rect = btn.getBoundingClientRect();
      menu.style.top = `${rect.bottom + window.scrollY + 4}px`;
      menu.style.right = `${window.innerWidth - rect.right - window.scrollX}px`;

      if (input)
        input.value =
          localStorage.getItem(COLOR_KEY) ||
          defaultColorForTheme(
            document.documentElement.getAttribute('data-theme') || 'light'
          );
      syncThemeSwitch(
        document.documentElement.getAttribute('data-theme') || 'light'
      );
      if (artCheckbox) artCheckbox.checked = !!appSettings.addArtLabel;
      if (relaxedCheckbox)
        relaxedCheckbox.checked = !!appSettings.relaxedSearch;
      if (opreshCheckbox) opreshCheckbox.checked = !!appSettings.opreshMode;
      if (errorEl) errorEl.textContent = '';
    };

    btn.onclick = e => {
      e.stopPropagation();
      menu.hidden ? open() : close();
    };

    document.addEventListener('click', e => {
      if (menu.hidden) return;
      if (e.target.closest('#settingsMenu') || e.target.closest('#settingsBtn'))
        return;
      close();
    });

    applyBtn.onclick = () => {
      const hex = normalizeHex(input.value);
      if (!hex) {
        if (errorEl) errorEl.textContent = 'HEX #rrggbb';
        return;
      }
      localStorage.setItem(COLOR_KEY, hex);
      applyColor(hex);
      close();
    };

    resetBtn.onclick = () => {
      localStorage.removeItem(COLOR_KEY);
      const hex = defaultColorForTheme(
        document.documentElement.getAttribute('data-theme') || 'light'
      );
      applyColor(hex);
      if (input) input.value = hex;
      close();
    };
  };

  document.addEventListener('DOMContentLoaded', init);
})();
