import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReloadUrl,
  extractHtmlVersion,
} from '../web/src/modules/ui/AppVersionGuard.js';

test('app version guard: reload URL alternates / and /index.html', () => {
  const fromRoot = new URL(
    buildReloadUrl('https://ugleshapr.github.io/searcher/', 'V2.7.1', 12345)
  );
  assert.equal(fromRoot.pathname, '/searcher/index.html');
  assert.equal(fromRoot.searchParams.get('_v'), 'V2.7.1-12345');

  const backToRoot = new URL(
    buildReloadUrl(
      'https://ugleshapr.github.io/searcher/index.html?foo=1#bar',
      'V2.7.2',
      777
    )
  );
  assert.equal(backToRoot.pathname, '/searcher/');
  assert.equal(backToRoot.searchParams.get('foo'), '1');
  assert.equal(backToRoot.searchParams.get('_v'), 'V2.7.2-777');
  assert.equal(backToRoot.hash, '#bar');
});

test('app version guard: extracts data-app-version from HTML', () => {
  assert.equal(
    extractHtmlVersion('<html lang="ru" data-app-version="V2.7.1">'),
    'V2.7.1'
  );
  assert.equal(
    extractHtmlVersion("<html data-app-version='V2.7.2'>"),
    'V2.7.2'
  );
  assert.equal(extractHtmlVersion('<html>'), '');
});
