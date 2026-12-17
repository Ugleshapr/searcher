(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.DesignationMatcher = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Визуальные омоглифы: коды в таблицах и наименованиях бывают на кириллице и латинице вперемешку.
  const CYR_TO_LAT = {
    А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C',
    Т: 'T', У: 'Y', Х: 'X', І: 'I', Ј: 'J', Ё: 'E',
  };

  const SYNONYMS = [
    [/межфазн/g, 'межполюсн'],
    [/номинальн\w*/g, 'номинальн'],
  ];

  const STOP_WORDS = new Set([
    'по', 'и', 'для', 'в', 'с', 'на', 'или', 'а', 'к', 'из', 'от', 'до', 'при',
    'мм', 'кв', 'кa', 'ка', 'кг', 'в', 'а', 'г', 'м', 'шт', 'не', 'более', 'менее',
  ]);

  function codeNorm(value) {
    return String(value ?? '')
      .toUpperCase()
      .replace(/Ё/g, 'E')
      .replace(/[АВЕКМНОРСТУХІЈ]/g, ch => CYR_TO_LAT[ch] || ch)
      .replace(/,/g, '.')
      .replace(/[^A-Z0-9./_-]+/g, '')
      .replace(/^[-_.\/]+|[-_.\/]+$/g, '');
  }

  function normalizeTextToken(token) {
    const hasCyr = /[А-Яа-яЁё]/.test(token);
    const hasLat = /[A-Za-z]/.test(token);
    const hasDigit = /\d/.test(token);
    if (!hasCyr || (!hasLat && !hasDigit)) {
      return token.toLowerCase().replace(/ё/g, 'е');
    }
    // Смешанные коды вида DС220 / AC230/DС220 или У3: приводим омоглифы к латинице.
    return token
      .toUpperCase()
      .replace(/Ё/g, 'E')
      .replace(/[АВЕКМНОРСТУХІЈ]/g, ch => CYR_TO_LAT[ch] || ch)
      .toLowerCase()
      .replace(/ё/g, 'е');
  }

  function textNorm(value) {
    return String(value ?? '')
      .replace(/&nbsp;/g, ' ')
      .replace(/[A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9.,/_-]*/g, normalizeTextToken)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function words(value) {
    return textNorm(value)
      .replace(/[^a-zа-я0-9]+/g, ' ')
      .split(' ')
      .map(w => w.trim())
      .filter(w => w.length >= 2 && !STOP_WORDS.has(w));
  }

  function normalizeTitle(value) {
    let s = words(value).join(' ');
    for (const [re, repl] of SYNONYMS) s = s.replace(re, repl);
    return s;
  }

  function stem(word) {
    return word.length >= 5 ? word.slice(0, 5) : word;
  }

  function normalizedWords(value) {
    return normalizeTitle(value).split(' ').filter(Boolean);
  }

  function tokenizeProductName(name) {
    const tokens = new Set();
    const raw = String(name ?? '').split(/[^A-Za-zА-Яа-яЁё0-9]+/).filter(Boolean);
    for (const token of raw) {
      const norm = codeNorm(token);
      if (norm) tokens.add(norm);
      // TM0S -> TM, 0, S; короткие "У3" не дробим, чтобы не плодить одиночные цифры
      if (
        token.length > 2 &&
        /[A-Za-zА-Яа-яЁё]/.test(token) &&
        /\d/.test(token)
      ) {
        const parts = token.match(/[A-Za-zА-Яа-яЁё]+|\d+/g) || [];
        for (const part of parts) {
          const p = codeNorm(part);
          if (p) tokens.add(p);
        }
      }
    }
    return tokens;
  }

  function extractLineDescription(line) {
    let text = String(line?.t ?? '').trim();
    const code = line?.c ? String(line.c).trim() : '';
    if (!code) return text;
    // убираем ведущее тире списка и код с разделителем
    text = text.replace(/^[-–—]\s*/, '');
    const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^${escaped}\\s*[-–—:]?\\s*`, 'i');
    text = text.replace(re, '').trim();
    // если кроме кода ничего нет, возвращаем исходную строку
    return text || String(line?.t ?? '').trim();
  }

  function buildSpecs(specs) {
    return (specs || []).map(spec => {
      const title = String(spec?.title ?? '');
      const value = String(spec?.value ?? '');
      return {
        titleNorm: normalizeTitle(title),
        titleWords: new Set(words(title)),
        titleStems: new Set(normalizedWords(title).map(stem)),
        valueText: textNorm(value),
        valueTokens: codeNorm(value),
        rawValue: value,
      };
    });
  }

  function findMatchingSpecs(label, specList) {
    const labelNorm = normalizeTitle(label);
    const labelWords = new Set(normalizedWords(label).map(stem));
    if (!labelNorm || !labelWords.size) return [];

    let bestScore = 0;
    const scored = [];
    for (const spec of specList) {
      let score = 0;
      if (spec.titleNorm && spec.titleNorm === labelNorm) {
        score = 100;
      } else {
        let overlap = 0;
        for (const w of labelWords) {
          if (spec.titleStems.has(w) || spec.titleNorm.includes(w)) overlap++;
        }
        if (overlap > 0) {
          score = overlap * 10 - Math.abs(spec.titleWords.size - labelWords.size);
          if (overlap === labelWords.size && spec.titleWords.size <= labelWords.size + 2) {
            score += 15;
          }
        }
      }
      if (score > 4) scored.push({ score, spec });
      if (score > bestScore) bestScore = score;
    }

    if (!scored.length) return [];
    const top = scored
      .filter(item => item.score >= bestScore - 4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(item => item.spec);
    return top;
  }

  function scoreOption(line, ctx) {
    const codeRaw = line?.c ? String(line.c).trim() : '';
    const code = codeRaw ? codeNorm(codeRaw) : '';
    const fullText = textNorm(line?.t ?? '');
    const description = textNorm(extractLineDescription(line));

    let nameScore = 0;
    if (code) {
      if (ctx.tokens.has(code)) {
        if (code.length >= 2) nameScore = 20;
        else if (/[A-Z]/.test(code)) nameScore = 8;
        else nameScore = 5;
      } else if (
        code.length >= 2 &&
        /[A-Z]/i.test(code) &&
        [...ctx.tokens].some(tok => tok.length > code.length && tok.startsWith(code))
      ) {
        nameScore = 8;
      }
    }

    if (!nameScore && description.length >= 4) {
      const descWords = words(description);
      if (descWords.length >= 1 && descWords.every(w => ctx.nameWords.has(w))) {
        nameScore = descWords.length >= 2 ? 12 : 8;
      }
    }

    let specScore = 0;
    for (const spec of ctx.matchedSpecs) {
      if (!spec.valueText && !spec.valueTokens) continue;
      const valueText = spec.valueText;
      const valueTokens = spec.valueTokens;

      if (code && valueTokens && valueTokens === code) {
        specScore = Math.max(specScore, 30);
      }
      if (description && description.length >= 3 && valueText) {
        if (description === valueText) {
          specScore = Math.max(specScore, 30);
        } else if (
          description.length >= 4 &&
          (valueText === description ||
            valueText.includes(description) ||
            description.includes(valueText)) &&
          Math.min(description.length, valueText.length) >= 3
        ) {
          specScore = Math.max(specScore, 22);
        }
      }
      if (code && valueText) {
        const valueParts = valueText.split(/[\/,;\s]+/).map(part => codeNorm(part)).filter(Boolean);
        if (valueParts.includes(code)) specScore = Math.max(specScore, 24);
      }
      // описание вида "нет" / "есть" в значении "Нет" / "0 - нет"
      if (!specScore && description && valueText === description) {
        specScore = 30;
      }
    }

    let total = Math.max(nameScore, specScore);
    // Слабые совпадения одиночной цифры в общем коде не должны перебивать совпадение по характеристике.
    if (nameScore >= 8 && specScore > 0) total += 10;
    return { total, nameScore, specScore };
  }

  function selectOption(row, specList, ctx) {
    const lines = Array.isArray(row?.lines) ? row.lines : [];
    if (!lines.length) return -1;

    const matchedSpecs = findMatchingSpecs(row.label || '', specList);
    const localCtx = {
      tokens: ctx.tokens,
      nameWords: ctx.nameWords,
      matchedSpecs,
    };

    const scored = lines.map((line, idx) => ({
      idx,
      ...scoreOption(line, localCtx),
    }));

    // кандидаты с кодом/совпадением; заметки без кода и без совпадений не выбираем
    let best = null;
    let second = null;

    // одинаковые описания-дубли не должны создавать ложную неоднозначность
    const uniqueByScore = new Map();
    for (const item of scored) {
      if (item.total <= 0) continue;
      const textKey = textNorm(lines[item.idx]?.t ?? '').replace(/^[-–—]\s*/, '');
      if (!uniqueByScore.has(textKey)) {
        uniqueByScore.set(textKey, { ...item, duplicates: [item.idx] });
      } else {
        uniqueByScore.get(textKey).duplicates.push(item.idx);
      }
    }

    const candidates = [...uniqueByScore.values()].sort((a, b) => b.total - a.total);
    best = candidates[0] || null;
    second = candidates[1] || null;

    if (!best) return -1;
    if (best.total < 8) return -1;
    if (second && second.total === best.total) return -1;

    // если совпали строки, различающиеся только нумерацией/описанием - берём первую
    return best.idx;
  }

  function matchRows(rows, { productName = '', specs = [] } = {}) {
    const ctx = {
      tokens: tokenizeProductName(productName),
      nameWords: new Set(words(productName)),
    };
    const specList = buildSpecs(specs);
    return (rows || []).map(row => selectOption(row, specList, ctx));
  }

  return { matchRows, codeNorm, textNorm, words, tokenizeProductName };
});
