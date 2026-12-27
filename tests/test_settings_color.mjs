import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const settingsSource = fs.readFileSync(
  path.join(repoRoot, 'web/src/modules/utils/settings.js'),
  'utf8'
);

function accentVariables({ theme, color }) {
  const storage = new Map();
  if (theme) storage.set('plTheme', theme);
  if (color) storage.set('plAccentColor', color);

  const style = new Map();
  const listeners = new Map();
  const root = {
    attrs: {},
    style: { setProperty: (key, value) => style.set(key, value) },
    setAttribute(key, value) {
      this.attrs[key] = value;
    },
    getAttribute(key) {
      return this.attrs[key] ?? null;
    },
    classList: { add() {}, remove() {} },
  };

  const context = {
    window: {},
    console,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    document: {
      documentElement: root,
      addEventListener: (event, callback) => listeners.set(event, callback),
      querySelectorAll: () => [],
      getElementById: () => null,
    },
  };

  vm.runInNewContext(settingsSource, context);
  listeners.get('DOMContentLoaded')();

  return {
    primary: style.get('--color-primary'),
    hover: style.get('--color-primary-hover'),
  };
}

test('hover акцента сохраняет оттенок, а не меняет его на противоположный', () => {
  assert.deepEqual(accentVariables({ theme: 'light', color: '#21808d' }), {
    primary: '#21808d',
    hover: '#2dadbf',
  });
  assert.deepEqual(accentVariables({ theme: 'dark', color: '#58a366' }), {
    primary: '#58a366',
    hover: '#7fba8a',
  });
  assert.equal(
    accentVariables({ theme: 'light', color: '#c0152f' }).hover,
    '#e82a47'
  );
});
