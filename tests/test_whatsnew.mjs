import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

async function loadWhatsNewClass() {
  const source = fs.readFileSync('web/src/modules/ui/WhatsNew.js', 'utf8');
  const encoded = Buffer.from(source, 'utf8').toString('base64');
  const mod = await import(`data:text/javascript;base64,${encoded}`);
  return mod.WhatsNew;
}

test('whatsnew parser: top release only, marker id, history preserved', async () => {
  const WhatsNew = await loadWhatsNewClass();
  const md = fs.readFileSync('web/src/addons/whatsnew/Release.md', 'utf8');
  const releases = WhatsNew.parseReleases(md);

  assert.ok(releases.length > 10);
  assert.equal(releases[0].id, '2026-12-mpt-update-fix');
  assert.equal(releases[0].version, 'v2.7.1');
  assert.equal(releases[0].title, 'Надёжное автообновление');
  assert.ok(releases[0].markdown.includes('### Исправления'));
  assert.ok(!releases[0].markdown.includes('# v2.7.0'));
  assert.equal(releases[1].id, '2026-12-mpt-registry');
  assert.equal(releases[1].version, 'v2.7.0');
  assert.equal(releases[1].title, 'Реестр МПТ в характеристиках');
  assert.equal(releases[2].id, '2026-12-vr32-dims');
  assert.equal(releases[2].version, 'v2.6.3');
  assert.equal(releases[2].title, 'Габариты ВР32');
  assert.equal(releases[3].id, '2026-12-din-picker');
  assert.equal(releases[3].version, 'v2.6.2');
  assert.equal(releases[3].title, 'Подбор DIN-щита и COPY');
  assert.equal(releases[4].id, '2026-12-whatsnew-theme');
  assert.equal(releases[4].version, 'v2.5');
  assert.equal(releases[4].title, 'Что нового, ТН ВЭД и обозначения');
  assert.equal(releases[5].version, 'v2.4');
  assert.equal(releases[5].id, 'v2.4');
  assert.ok(releases.some(r => r.version === 'v2.3.22'));
});

test('whatsnew markdown renderer escapes html and formats lists/code/bold', async () => {
  const WhatsNew = await loadWhatsNewClass();
  const html = WhatsNew.renderMarkdown(`### Что нового

- Пункт с \`code\` и **важным**
- <script>alert(1)</script>`);

  assert.ok(html.includes('<h3>Что нового</h3>'));
  assert.ok(html.includes('<ul>'));
  assert.ok(html.includes('<li>Пункт с <code>code</code> и <strong>важным</strong></li>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('whatsnew markdown renderer nests indented list items', async () => {
  const WhatsNew = await loadWhatsNewClass();
  const html = WhatsNew.renderMarkdown(`- Родитель
  - Подпункт 1
  - Подпункт 2
- Следующий пункт`);

  assert.ok(html.includes('<li>Родитель<ul><li>Подпункт 1</li><li>Подпункт 2</li></ul></li>'));
  assert.ok(html.includes('<li>Следующий пункт</li>'));
});
