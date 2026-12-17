// Форматирование выбранных позиций COPY / ОПРЕШ.
// Чистый модуль: используется браузером (window.DinFormat) и node-тестами.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DinFormat = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function clean(value) {
    return String(value == null ? '' : value).replace(/[\t\r\n]+/g, ' ').trim();
  }

  function numericQty(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function formatQty(value) {
    const n = numericQty(value);
    return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  }

  function formatRow(item, options) {
    const name = clean(item.name);
    const sku = clean(item.sku != null ? item.sku : item.article);
    const qty = numericQty(item.qty);
    if (!name && !sku) return '';
    if (options.opresh) {
      const brand = clean(options.brand || 'КЭАЗ');
      return `${name}\t${formatQty(qty)}\t${brand}\t${sku}`;
    }
    if (qty > 1) return `${name}\t${sku}\t${formatQty(qty)}`;
    return `${name}\t${sku}`;
  }

  function splitForCopy(items) {
    const list = Array.isArray(items) ? items : [];
    const main = [];
    const separate = [];
    for (const item of list) {
      if (!item) continue;
      if (item.source === 'shield') {
        main.push(item);
      } else if (item.status === 'separate') {
        separate.push(item);
      } else {
        main.push(item);
      }
    }
    // Внутри main: исходные выбранные позиции, затем сгенерированные подбором.
    const manual = main.filter(i => i.source !== 'shield');
    const generated = main.filter(i => i.source === 'shield');
    return { main: [...manual, ...generated], separate };
  }

  function formatItems(items, options) {
    const opts = options || {};
    const { main, separate } = splitForCopy(items);
    const mainLines = main.map(i => formatRow(i, opts)).filter(Boolean);
    const sepLines = separate.map(i => formatRow(i, opts)).filter(Boolean);
    // Комментарии намеренно не попадают в буфер (они только в UI).
    if (mainLines.length && sepLines.length) {
      return `${mainLines.join('\n')}\n\n${sepLines.join('\n')}`;
    }
    return [...mainLines, ...sepLines].join('\n');
  }

  return { formatItems, formatRow, splitForCopy, formatQty };
});
