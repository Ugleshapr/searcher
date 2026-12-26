import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.join(repoRoot, 'web');
const htmlFiles = ['index.html', 'DIN/index.html', 'OptiBoxM/index.html'];

function localRefs(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const refs = [];
  const re = /\b(?:src|href)\s*=\s*"([^"]+)"/gi;
  let match;
  while ((match = re.exec(html))) {
    const raw = match[1].trim();
    if (!raw) continue;
    if (/^(?:https?:|data:|blob:|mailto:|javascript:|#|\/\/)/i.test(raw)) continue;
    const clean = raw.split(/[?#]/)[0];
    if (!clean) continue;
    refs.push(clean);
  }
  return refs;
}

test('HTML references resolve to local files', () => {
  const missing = [];
  for (const rel of htmlFiles) {
    const htmlPath = path.join(webRoot, rel);
    assert.ok(fs.existsSync(htmlPath), `нет файла ${rel}`);
    for (const ref of localRefs(htmlPath)) {
      const target = ref.startsWith('/')
        ? path.join(webRoot, ref)
        : path.resolve(path.dirname(htmlPath), ref);
      if (!fs.existsSync(target)) missing.push(`${rel}: ${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('active web files have no external CDN dependencies', () => {
  const files = [
    'index.html',
    'DIN/index.html',
    'OptiBoxM/index.html',
    'worker.js',
  ];
  const jsDir = path.join(webRoot, 'src');
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) files.push(path.relative(webRoot, full));
    }
  };
  walk(jsDir);

  const cdnRe = /cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|r2cdn\.perplexity\.ai/;
  const offenders = [];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(webRoot, rel), 'utf8');
    if (cdnRe.test(text)) offenders.push(rel);
  }
  assert.deepEqual(offenders, []);
});
test('CSS url() references resolve to local files', () => {
  const missing = [];
  const urlRe = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
  for (const rel of htmlFiles) {
    const htmlPath = path.join(webRoot, rel);
    for (const ref of localRefs(htmlPath)) {
      if (!/\.css$/i.test(ref)) continue;
      const cssPath = ref.startsWith('/')
        ? path.join(webRoot, ref)
        : path.resolve(path.dirname(htmlPath), ref);
      if (!fs.existsSync(cssPath)) continue;
      const css = fs.readFileSync(cssPath, 'utf8');
      let match;
      while ((match = urlRe.exec(css))) {
        const raw = match[1].trim();
        if (!raw || /^(?:data:|https?:|blob:|#|\/\/)/i.test(raw)) continue;
        const clean = raw.split(/[?#]/)[0];
        if (!clean) continue;
        const target = clean.startsWith('/')
          ? path.join(webRoot, clean)
          : path.resolve(path.dirname(cssPath), clean);
        if (!fs.existsSync(target)) {
          missing.push(`${rel} -> ${path.relative(webRoot, cssPath)} -> ${raw}`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
});
