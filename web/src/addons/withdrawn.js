// src/addons/withdrawn.js
(function () {
  let loaded = false;
  let withdrawnSet = null;   // Set нормализованных артикулов
  let withdrawnIndex = null; // Map нормализованный→{ art, name, replace, replaceArt }

  
  async function ensureLoaded(normalizer) {
  if (loaded) return;

  if (!window.App || !App.dataLoader) throw new Error('App.dataLoader недоступен');
  // грузим как "static" → сначала IndexedDB, иначе fetch + кладём в кеш
  // Query string входит в ключ статического кеша IndexedDB —
  // меняй его при замене CSV, иначе старый файл останется у клиентов.
  const rows = await App.dataLoader.loadCSV('keaz-old-products.csv?v=2026-12-03-2', { cachePolicy: 'static' });

  const set = new Set();
  const map = new Map();

  for (const r of rows) {
    const artRaw  = (r && (r['Артикул'] ?? r['артикул'])) ?? '';
    const nameRaw = (r && (r['Наименование'] ?? r['наименование'])) ?? '';
    const repRaw  = (r && (r['Замена'] ?? r['замена'])) ?? '';
    const repArtRaw = (r && (r['АЗамена'] ?? r['азамена'])) ?? '';
    const artNorm = normalizer.normalizeForFuzzySearch(String(artRaw || ''));
    if (!artNorm) continue;
    set.add(artNorm);
    map.set(artNorm, {
      art: String(artRaw || '').trim(),
      name: String(nameRaw || '').trim(),
      replace: String(repRaw || '').trim(),
      replaceArt: String(repArtRaw || '').trim()
    });
  }

  withdrawnSet = set;
  withdrawnIndex = map;
  loaded = true;
}


  function splitParts(normalizer, q) {
    return String(q)
      .split(/[^a-zA-Zа-яА-ЯёЁ0-9/]+/)
      .filter(Boolean)
      .map(p => normalizer.normalizeForFuzzySearch(p.slice(0, 64)))
      .filter(Boolean);
  }

  function isPermitArticle(rawQuery) {
    const hasLetters = /[a-zA-Zа-яА-ЯёЁ]/.test(rawQuery);
    const digitCount = String(rawQuery).replace(/\D/g, '').length;
    return !hasLetters && digitCount > 0 && digitCount % 6 === 0;
  }

  function isMultiArticle(parts) {
    return parts.length >= 2 && parts.every(p => /^\d{6}$/.test(p));
  }

  function isExactArticleQuery(parts) {
    return parts.length > 0 && parts.every(p => /^\d{6}$/.test(p));
  }

  function markWithdrawn(filtered) {
    for (const it of filtered) {
      if (!it) continue;
      const meta = withdrawnIndex?.get(it.__article);
      if (!meta) {
        it.__withdrawn = it.__withdrawn || false;
        continue;
      }
      it.__withdrawn = true;
      if (!it.__replaceArt) it.__replaceArt = meta.replaceArt;
      if (!it.__replaceName) it.__replaceName = meta.replace;
    }
  }

  function addVirtualRows(app, parts) {
    const have = new Set(app.filteredData.map(it => it.__article));
    for (const code of parts) {
      if (have.has(code)) continue;
      const meta = withdrawnIndex?.get(code);
      if (!meta) continue;
      app.filteredData.push({
        'Наименование': meta.name || '',
        'Артикул': meta.art || code,
        'Цена': '',
        'Документы': '',
        'Характеристики': '',
        'Количество': '0',

        __name: app.normalizer.normalizeForFuzzySearch(meta.name || ''),
        __article: code,
        __name_delim: app.normalizer.canonKeepDelims(meta.name || ''),
        __article_delim: app.normalizer.canonKeepDelims(meta.art || code),
        __price: '',
        __docs: [],
        __featHtml: '',
        __qty: 0,
        __qtyHint: null,
        __withdrawn: true,
        __replaceArt: meta.replaceArt || '',
        __replaceName: meta.replace || ''
      });
    }
  }

  // Для запроса из 6-значных артикулов показываем только точные совпадения:
  // иначе к «103545» подмешивается похожий «357614».
  function filterExact(app, parts) {
    const wanted = new Set(parts);
    const exact = app.filteredData.filter(it => wanted.has(it.__article));
    if (!exact.length) return;
    const order = new Map(parts.map((p, i) => [p, i]));
    exact.sort((a, b) => (order.get(a.__article) ?? 0) - (order.get(b.__article) ?? 0));
    app.filteredData = exact;
  }

  async function augment(app, rawQuery) {
    if (!rawQuery) return;
    const permit = isPermitArticle(rawQuery);
    if (!permit) return; // текстовый сценарий — ничего не делаем

    await ensureLoaded(app.normalizer);

    const parts = splitParts(app.normalizer, app.normalizer.applyUZAliases(rawQuery));
    const numericSeq = parts.filter(p => /^\d+$/.test(p));

    if (isMultiArticle(parts)) {
      addVirtualRows(app, [...new Set(parts)]);
      markWithdrawn(app.filteredData);
      filterExact(app, [...new Set(parts)]);
      return;
    }

    // Обычный режим с разрешённым артикулом — добиваем «чисто выведенные»
    addVirtualRows(app, numericSeq);
    markWithdrawn(app.filteredData);
    if (isExactArticleQuery(parts)) filterExact(app, parts);
  }

  window.Withdrawn = { augment };
})();
