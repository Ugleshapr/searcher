use crate::model::{Item, SearchResult, SearchResponse};
use crate::normalizer::{apply_search_aliases, normalize_for_fuzzy_search, swap_keyboard_layout};
use crate::fuzzy::matches_in_item_delim;
use once_cell::sync::Lazy;
use fancy_regex::Regex;

static RE_AMP_STR: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(\d{2,4})\s*[aа](?![a-zа-яё])").unwrap()
});

static RE_AMP_ICU: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(\d{1,4})\s*[aа]\s*[-–—]\s*(\d{2,5})\b").unwrap()
});

static RE_FUSE_U3: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:^|[^a-z0-9а-яё])(y3|у3)(?:$|[^a-z0-9а-яё])").unwrap()
});

/// Бонус исполнениям с катушкой 220–230 В в запросах-категориях контакторов.
const CONTACTOR_COIL_BONUS: i32 = 500;

/// Бонус глухой одностворчатой двери в запросах-категориях дверей.
const DOOR_SINGLE_BLIND_BONUS: i32 = 500;

pub fn extract_amp_from_str(s: &str) -> Option<u32> {
    if let Ok(Some(caps)) = RE_AMP_STR.captures(s) {
        if let Some(m) = caps.get(1) {
            return m.as_str().parse::<u32>().ok();
        }
    }
    None
}

pub fn has_amp_icu_pair(s: &str) -> bool {
    for cap_res in RE_AMP_ICU.captures_iter(s) {
        if let Ok(caps) = cap_res {
            if let (Some(m1), Some(m2)) = (caps.get(1), caps.get(2)) {
                if let (Ok(a), Ok(b)) = (m1.as_str().parse::<u32>(), m2.as_str().parse::<u32>()) {
                    if b == a * 10 {
                        return true;
                    }
                }
            }
        }
    }
    false
}

pub struct SearchEngine {
    pub items: Vec<Item>,
}

impl SearchEngine {
    pub fn new(items: Vec<Item>) -> Self {
        Self { items }
    }

    pub fn search(&self, query: &str, limit: usize, smart_mode: bool) -> SearchResponse {
        let q_trimmed = query.trim();
        if q_trimmed.is_empty() {
            return SearchResponse { total: 0, results: Vec::new(), all_articles: Vec::new() };
        }

        let q_aliased = apply_search_aliases(q_trimmed);

        // Токенизация: split(/[^a-zA-Zа-яА-ЯёЁ0-9/]+/)
        let raw_tokens: Vec<&str> = q_aliased
            .split(|c: char| !c.is_alphanumeric() && c != '/')
            .filter(|s| !s.is_empty())
            .take(18)
            .collect();

        let parts: Vec<String> = raw_tokens
            .iter()
            .map(|t| {
                let slice = if t.len() > 64 { &t[..64] } else { t };
                normalize_for_fuzzy_search(slice)
            })
            .filter(|p| !p.is_empty())
            .collect();

        if parts.is_empty() {
            return SearchResponse { total: 0, results: Vec::new(), all_articles: Vec::new() };
        }

        // Вариант запроса в другой раскладке клавиатуры.
        // Нужен и smart-поиску, и правилам контакторных катушек ниже.
        let q_swapped = swap_keyboard_layout(q_trimmed);
        let q_swapped_aliased = apply_search_aliases(&q_swapped);
        let swapped_tokens: Vec<&str> = q_swapped_aliased
            .split(|c: char| !c.is_alphanumeric() && c != '/')
            .filter(|s| !s.is_empty())
            .take(18)
            .collect();
        let swapped_parts: Vec<String> = swapped_tokens
            .iter()
            .map(|t| {
                let slice = if t.len() > 64 { &t[..64] } else { t };
                normalize_for_fuzzy_search(slice)
            })
            .filter(|p| !p.is_empty())
            .collect();

        // Для запросов-категорий контакторов поднимаем исполнения с катушкой 220–230 В,
        // но только если пользователь не указал явно другую катушку.
        let q_lower = q_trimmed.to_lowercase();
        let q_swapped_lower = q_swapped.to_lowercase();
        let coil_boost_allowed = (is_contactor_family_query(&q_lower)
            || is_contactor_family_query(&q_swapped_lower)
            || parts.iter().any(|p| p == "km")
            || swapped_parts.iter().any(|p| p == "km"))
            && !has_explicit_other_coil(&parts)
            && !has_explicit_other_coil(&swapped_parts);

        // Для запросов-категорий дверей поднимаем глухие одностворчатые двери,
        // если пользователь не указал явно другой тип двери.
        let door_boost_allowed = (is_door_family_query(&q_lower)
            || is_door_family_query(&q_swapped_lower))
            && !has_explicit_other_door_type(&q_lower)
            && !has_explicit_other_door_type(&q_swapped_lower);

        let has_letters = q_trimmed.chars().any(|c| c.is_alphabetic());
        let digit_count = q_trimmed.chars().filter(|c| c.is_ascii_digit()).count();
        let permit_article = !has_letters && digit_count > 0 && digit_count % 6 == 0;
        let q_amp = extract_amp_from_str(&q_aliased);

        // Проверка режима "список артикулов"
        let is_multi_art = parts.len() >= 2 && parts.iter().all(|p| p.len() == 6 && p.chars().all(|c| c.is_ascii_digit()));
        if is_multi_art {
            let results = self.search_multiple_articles(&parts);
            let total = results.len();
            let all_articles = results.iter().map(|r| r.article.clone()).collect();
            return SearchResponse { total, results, all_articles };
        }

        let is_fuse_query = parts.iter().any(|p| {
            p == "пkt" || p == "pkt" || p == "пt" || p == "pt" || p == "пkh" || p == "pkn"
        });
        let user_explicit_u1 = parts.iter().any(|p| p == "y1" || p == "у1");

        // 1. Фильтрация кандидатов
        let mut candidates: Vec<(&Item, i32)> = Vec::new();

        if !smart_mode {
            for it in &self.items {
                let matched_all = parts.iter().all(|p| {
                    it.name_norm.contains(p) || (permit_article && it.article_norm.contains(p))
                });

                if matched_all {
                    candidates.push((it, 0));
                }
            }
        } else {
            // Smart Search: устойчивость к опечаткам (раскладка посчитана выше)
            struct SmartToken {
                primary: String,
                swapped: Option<String>,
                is_sku_or_numeric: bool,
            }

            let smart_tokens: Vec<SmartToken> = parts
                .iter()
                .enumerate()
                .map(|(i, p)| {
                    let sw = if parts.len() == swapped_parts.len() {
                        swapped_parts.get(i).cloned()
                    } else {
                        swapped_parts.iter().find(|s| *s != p).cloned()
                    };
                    let sw_final = sw.filter(|s| s != p && !s.is_empty());
                    let is_sku_or_numeric = p.chars().all(|c| c.is_ascii_digit()) || p.chars().count() < 4;
                    SmartToken {
                        primary: p.clone(),
                        swapped: sw_final,
                        is_sku_or_numeric,
                    }
                })
                .collect();

            for it in &self.items {
                let mut matched_all = true;
                let mut smart_initial_score = 0;

                for st in &smart_tokens {
                    // 1. Точное совпадение с исходным токеном
                    let in_name = it.name_norm.contains(&st.primary);
                    let in_art = permit_article && it.article_norm.contains(&st.primary);
                    if in_name || in_art {
                        smart_initial_score += 1000;
                        continue;
                    }

                    // 2. Точное совпадение с токеном из другой раскладки
                    if let Some(ref sw) = st.swapped {
                        let sw_in_name = it.name_norm.contains(sw);
                        let sw_in_art = permit_article && it.article_norm.contains(sw);
                        if sw_in_name || sw_in_art {
                            smart_initial_score += 900;
                            continue;
                        }
                    }

                    // 3. Строгая защита: артикулы, числа и токены < 4 символов требуют строгого совпадения
                    if st.is_sku_or_numeric {
                        matched_all = false;
                        break;
                    }

                    // 4. Нечеткий поиск (fuzzy matching с ограничением расстояния Дамерау-Левенштейна)
                    let mut dist_opt = matches_in_item_delim(&st.primary, &it.name_delim);
                    if dist_opt.is_none() {
                        if let Some(ref sw) = st.swapped {
                            dist_opt = matches_in_item_delim(sw, &it.name_delim);
                        }
                    }

                    if let Some(dist) = dist_opt {
                        if dist <= 2 {
                            smart_initial_score += if dist == 1 { 250 } else { 150 };
                            continue;
                        }
                    }

                    matched_all = false;
                    break;
                }

                if matched_all {
                    candidates.push((it, smart_initial_score));
                }
            }
        }

        // 2. Ранжирование
        for (it, score) in &mut candidates {
            let nd = &it.name_delim;
            let ad = &it.article_delim;
            let hay = if permit_article { ad } else { nd };

            // Базовый скоринг токенов
            for p in &parts {
                let in_name = it.name_norm.contains(p);
                let in_art = permit_article && it.article_norm.contains(p);

                if in_name || in_art {
                    *score += 1000;
                }

                // Word boundary match.
                // A single alphabetic character (D/R/M/S) is too weak for a
                // boundary bonus: it gives extra credit to variant suffixes
                // like "D1250H-D-MR2" over the base "D1250H-MR2".
                let allow_boundary_bonus =
                    p.chars().count() > 1 || !p.chars().any(|c| c.is_alphabetic());
                if allow_boundary_bonus && self.word_regex_match(nd, p) {
                    *score += 300;
                }
                if allow_boundary_bonus && permit_article && self.word_regex_match(ad, p) {
                    *score += 200;
                }

                // Num token match
                if p.chars().all(|c| c.is_ascii_digit()) {
                    if self.num_token_match(nd, p) {
                        *score += 300;
                    }
                    if permit_article && self.num_token_match(ad, p) {
                        *score += 200;
                    }
                }

                // Position bonus
                if let Some(byte_pos) = hay.find(p) {
                    let char_pos = hay[..byte_pos].chars().count() as i32;
                    if char_pos < 120 {
                        *score += 120 - char_pos;
                    }
                }
            }

            // Фразовый бонус
            if parts.len() >= 2 {
                if self.phrase_matches(nd, &parts) {
                    *score += 800;
                }
            }

            // Бонус за сохранение порядка токенов в запросе (+150 за пару)
            if parts.len() >= 2 {
                for i in 0..parts.len() - 1 {
                    let p1 = &parts[i];
                    let p2 = &parts[i + 1];
                    if let Some(pos1) = hay.find(p1) {
                        let search_start = pos1 + p1.len();
                        if search_start <= hay.len() {
                            if hay[search_start..].contains(p2) {
                                *score += 150;
                            }
                        }
                    }
                }
            }

            // Приоритет исполнения У3 для высоковольтных предохранителей (+100)
            if is_fuse_query && !user_explicit_u1 {
                let is_fuse_item = it.name_norm.contains("пkt")
                    || it.name_norm.contains("pkt")
                    || it.name_norm.contains("пt")
                    || it.name_norm.contains("pt")
                    || it.name_norm.contains("пkh");

                if is_fuse_item && RE_FUSE_U3.is_match(nd).unwrap_or(false) {
                    *score += 100;
                }
            }

            // Правила ранжирования (категории, слова, штрафы)
            self.apply_rank_rules(it, score, coil_boost_allowed, door_boost_allowed);

            // Близость номинала (320A vs 315A)
            if let Some(qa) = q_amp {
                if let Some(ia) = it.amp.or_else(|| extract_amp_from_str(nd)) {
                    let diff = (qa as i32 - ia as i32).abs();
                    if diff == 0 {
                        *score += 600;
                    } else if diff <= 5 {
                        *score += 250;
                    } else if diff <= 10 {
                        *score += 80;
                    } else if diff >= 20 {
                        *score -= 120;
                    }
                } else {
                    *score -= 50;
                }
            }
        }

        // 3. Сортировка
        candidates.sort_by(|(a, score_a), (b, score_b)| {
            if score_b != score_a {
                return score_b.cmp(score_a);
            }

            let best_pos = |it: &Item| -> usize {
                let hay = if permit_article { &it.article_delim } else { &it.name_delim };
                let mut best = usize::MAX;
                for p in &parts {
                    if let Some(byte_idx) = hay.find(p) {
                        let char_idx = hay[..byte_idx].chars().count();
                        if char_idx < best {
                            best = char_idx;
                        }
                    }
                }
                best
            };

            let ap = best_pos(a);
            let bp = best_pos(b);
            if ap != bp {
                return ap.cmp(&bp);
            }

            a.name_norm.chars().count().cmp(&b.name_norm.chars().count())
        });

        // 4. Формирование результатов
        let total = candidates.len();
        let all_articles: Vec<String> = candidates.iter().map(|(it, _)| it.article.clone()).collect();
        let end_idx = if limit == 0 { total } else { limit.min(total) };
        let results = candidates[..end_idx]
            .iter()
            .map(|(it, sc)| SearchResult {
                name: it.name.clone(),
                article: it.article.clone(),
                price: it.price.clone(),
                docs: it.docs.clone(),
                features: it.features.clone(),
                quantity: it.quantity,
                stock: it.stock,
                score: *sc,
            })
            .collect();

        SearchResponse {
            total,
            results,
            all_articles,
        }
    }

    fn search_multiple_articles(&self, parts: &[String]) -> Vec<SearchResult> {
        let mut res = Vec::new();
        for p in parts {
            for it in &self.items {
                if &it.article_norm == p {
                    res.push(SearchResult {
                        name: it.name.clone(),
                        article: it.article.clone(),
                        price: it.price.clone(),
                        docs: it.docs.clone(),
                        features: it.features.clone(),
                        quantity: it.quantity,
                        stock: it.stock,
                        score: 10000,
                    });
                }
            }
        }
        res
    }

    pub fn word_regex_match(&self, nd: &str, tok: &str) -> bool {
        let mut start = 0;
        while let Some(pos) = nd[start..].find(tok) {
            let actual_pos = start + pos;
            let before = if actual_pos == 0 {
                ' '
            } else {
                nd[..actual_pos].chars().last().unwrap_or(' ')
            };
            let end_idx = actual_pos + tok.len();
            let after = if end_idx >= nd.len() {
                ' '
            } else {
                nd[end_idx..].chars().next().unwrap_or(' ')
            };
            let b_ok = !before.is_alphanumeric() && before != '_';
            let a_ok = !after.is_alphanumeric() && after != '_';
            if b_ok && a_ok {
                return true;
            }
            if let Some(ch) = nd[actual_pos..].chars().next() {
                start = actual_pos + ch.len_utf8();
            } else {
                break;
            }
        }
        false
    }

    pub fn num_token_match(&self, nd: &str, tok: &str) -> bool {
        let mut start = 0;
        while let Some(pos) = nd[start..].find(tok) {
            let actual_pos = start + pos;
            let before = if actual_pos == 0 {
                ' '
            } else {
                nd[..actual_pos].chars().last().unwrap_or(' ')
            };
            let end_idx = actual_pos + tok.len();
            let after = if end_idx >= nd.len() {
                ' '
            } else {
                nd[end_idx..].chars().next().unwrap_or(' ')
            };
            let b_ok = !before.is_ascii_digit();
            let a_ok = !after.is_ascii_digit();
            if b_ok && a_ok {
                return true;
            }
            if let Some(ch) = nd[actual_pos..].chars().next() {
                start = actual_pos + ch.len_utf8();
            } else {
                break;
            }
        }
        false
    }

    fn phrase_matches(&self, nd: &str, parts: &[String]) -> bool {
        let mut cur = 0;
        for (i, p) in parts.iter().enumerate() {
            if let Some(pos) = nd[cur..].find(p) {
                let actual_pos = cur + pos;
                if i > 0 {
                    let between = &nd[cur..actual_pos];
                    if between.chars().any(|c| c.is_alphanumeric()) {
                        return false;
                    }
                }
                cur = actual_pos + p.len();
            } else {
                return false;
            }
        }
        true
    }

    fn apply_rank_rules(
        &self,
        it: &Item,
        score: &mut i32,
        coil_boost_allowed: bool,
        door_boost_allowed: bool,
    ) {
        let raw_lower = it.name.to_lowercase();
        let nd_lower = &it.name_delim;

        // "новый" -> +1200 (только как отдельное слово!)
        if self.word_regex_match(&raw_lower, "новый") || self.word_regex_match(nd_lower, "новый") {
            *score += 1200;
        }

        // Категории -> +250
        for w in &["контактор", "выключатель", "переключатель", "предохранитель", "разъединитель"] {
            if self.word_regex_match(&raw_lower, w) || self.word_regex_match(nd_lower, w) {
                *score += 250;
            }
        }

        // Подстроки -> +100
        if raw_lower.contains("340010") || nd_lower.contains("340010") {
            *score += 100;
        }

        // amp/icu пара (например 20А-200) -> +250
        if has_amp_icu_pair(&it.name) || has_amp_icu_pair(nd_lower) {
            *score += 250;
        }

        // Штрафы
        for p in &["om4", "ом4", "reg", "рег", "t3", "т3"] {
            if self.word_regex_match(&raw_lower, p) || self.word_regex_match(nd_lower, p) {
                *score -= 700;
            }
        }

        if raw_lower.contains("бзав") || raw_lower.contains("ferraz") {
            *score -= 300;
        }

        if it.docs.trim().is_empty() {
            *score -= 400;
        }

        // Запрос-категория контакторов: ходовая катушка 220–230 В идёт наверх.
        if coil_boost_allowed
            && (raw_lower.contains("контактор") || raw_lower.contains("пускатель"))
            && self.has_preferred_contactor_coil(nd_lower)
        {
            *score += CONTACTOR_COIL_BONUS;
        }

        // Запрос-категория дверей: глухая одностворчатая — самый ходовой вариант.
        if door_boost_allowed
            && raw_lower.contains("дверь")
            && raw_lower.contains("одностворчатая")
            && raw_lower.contains("глухая")
        {
            *score += DOOR_SINGLE_BLIND_BONUS;
        }
    }

    fn has_preferred_contactor_coil(&self, nd: &str) -> bool {
        const MARKERS: [&str; 7] = ["220ac", "230ac", "220b", "230b", "a230", "e230", "d220"];
        MARKERS.iter().any(|m| self.word_regex_match(nd, m))
    }
}

/// Слова-категории, для которых катушка 220–230 В — самый ходовой вариант.
fn is_contactor_family_query(text: &str) -> bool {
    text.contains("контактор")
        || text.contains("пм12")
        || text.contains("пмл")
        || text.contains("optistart")
}

fn is_door_family_query(text: &str) -> bool {
    text.contains("двер")
}

/// В запросе явно указан другой тип двери (обзорная, двустворчатая, секционная и т.п.).
fn has_explicit_other_door_type(text: &str) -> bool {
    [
        "обзор",
        "стекл",
        "двуствор",
        "двухствор",
        "секцион",
        "полноразмер",
    ]
    .iter()
    .any(|w| text.contains(w))
}

/// В запросе явно указана другая катушка (24 В, 380 В, A024 и т.п.).
/// 220/230 и коды A230/E230/D220 «другими» не считаются.
fn has_explicit_other_coil(parts: &[String]) -> bool {
    const OTHER_VOLTAGES: [&str; 16] = [
        "12", "24", "36", "42", "48", "60", "110", "127", "380", "400", "415", "440", "500", "660",
        "690", "1000",
    ];
    parts.iter().any(|p| {
        let core = p
            .trim_end_matches("ac")
            .trim_end_matches("dc")
            .trim_end_matches('b')
            .trim_end_matches('v');
        if OTHER_VOLTAGES.contains(&core) {
            return true;
        }
        if core.len() == 4 {
            let mut chars = core.chars();
            if let Some(first) = chars.next() {
                if matches!(first, 'a' | 'd' | 'e') && chars.clone().all(|c| c.is_ascii_digit()) {
                    let digits: String = chars.collect();
                    return digits != "220" && digits != "230";
                }
            }
        }
        false
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_test_item(name: &str, article: &str) -> Item {
        let name_norm = normalize_for_fuzzy_search(name);
        let article_norm = normalize_for_fuzzy_search(article);
        let name_delim = crate::normalizer::canon_keep_delims(name);
        let article_delim = crate::normalizer::canon_keep_delims(article);
        Item {
            name: name.to_string(),
            article: article.to_string(),
            price: "100.00".to_string(),
            name_norm,
            article_norm,
            name_delim,
            article_delim,
            docs: "doc.pdf".to_string(),
            features: "".to_string(),
            quantity: 10,
            amp: None,
            stock: [10, 0, 0, 0],
        }
    }

    #[test]
    fn test_smart_search_layout_swap() {
        let items = vec![
            create_test_item("Выключатель автоматический ВА57-35 16А", "100001"),
            create_test_item("Контактор КТ-6023 160А", "100002"),
        ];
        let engine = SearchEngine::new(items);

        // Ввод в английской раскладке: "dsrk.xfntkm" -> "выключатель"
        let res_exact = engine.search("dsrk.xfntkm", 10, false);
        assert_eq!(res_exact.total, 0);

        let res_smart = engine.search("dsrk.xfntkm", 10, true);
        assert_eq!(res_smart.total, 1);
        assert_eq!(res_smart.results[0].article, "100001");
    }

    #[test]
    fn test_smart_search_typo_tolerance() {
        let items = vec![
            create_test_item("Выключатель автоматический ВА57-35 16А", "100001"),
        ];
        let engine = SearchEngine::new(items);

        // Опечатка "автомотический" -> 1 ошибка (о вместо а)
        let res_exact = engine.search("автомотический", 10, false);
        assert_eq!(res_exact.total, 0);

        let res_smart = engine.search("автомотический", 10, true);
        assert_eq!(res_smart.total, 1);
        assert_eq!(res_smart.results[0].article, "100001");
    }

    #[test]
    fn test_single_letter_variant_does_not_outrank_base_model() {
        let items = vec![
            create_test_item(
                "Выключатель автоматический OptiMat D1250H-D-MR2-У3",
                "321644",
            ),
            create_test_item("Выключатель автоматический OptiMat D1250H-MR2-У3", "307839"),
        ];
        let engine = SearchEngine::new(items);

        let res = engine.search("OptiMat D MR2 1250", 10, false);
        assert!(res.total >= 2);
        assert_eq!(res.results[0].article, "307839");
    }

    #[test]
    fn test_sku_and_short_token_strictness() {
        let items = vec![
            create_test_item("Выключатель ВА 16А", "260791"),
        ];
        let engine = SearchEngine::new(items);

        // Поиск по артикулу с опечаткой в 1 цифру НЕ должен находить товар
        let res = engine.search("260792", 10, true);
        assert_eq!(res.total, 0);

        // Точный артикул находит
        let res_exact = engine.search("260791", 10, true);
        assert_eq!(res_exact.total, 1);

        // Короткий токен с опечаткой (<4 символов) не должен матчиться нечетко
        let res_short = engine.search("17А", 10, true);
        assert_eq!(res_short.total, 0);
    }

    #[test]
    fn test_contactor_query_prefers_220v_coil() {
        let items = vec![
            create_test_item("Контактор ПМЛ-1100-10А-24AC-УХЛ4-Б", "100001"),
            create_test_item("Контактор ПМЛ-1100-10А-220AC-УХЛ4-Б", "100002"),
            create_test_item("Контактор КМ-10910-9А-24В-1НО", "100003"),
            create_test_item("Контактор КМ-10910-9А-230В-1НО", "100004"),
            create_test_item("Контактор OptiStart K-F-09-30-01-A024", "100005"),
            create_test_item("Контактор OptiStart K-F-09-30-01-A230", "100006"),
            create_test_item("Контактор OptiStart K-F-09-30-01-D220", "100007"),
        ];
        let engine = SearchEngine::new(items);

        let res = engine.search("контактор", 10, false);
        assert_eq!(res.total, 7);
        let top: Vec<&str> = res.results.iter().take(4).map(|r| r.article.as_str()).collect();
        for expected in ["100002", "100004", "100006", "100007"] {
            assert!(top.contains(&expected), "220-230 В должен быть в топе: {:?}", top);
        }
    }

    #[test]
    fn test_pm12_query_prefers_220v_coil() {
        let items = vec![
            create_test_item("Контактор ПМ12-010100 УХЛ4 В, 24В, (1з) КЭАЗ", "200001"),
            create_test_item("Контактор ПМ12-010100 УХЛ4 В, 220В, (1з) КЭАЗ", "200002"),
        ];
        let engine = SearchEngine::new(items);

        let res = engine.search("пм12", 10, false);
        assert_eq!(res.total, 2);
        assert_eq!(res.results[0].article, "200002");
    }

    #[test]
    fn test_explicit_other_coil_disables_contactor_boost() {
        let other = |p: &[&str]| {
            has_explicit_other_coil(&p.iter().map(|s| s.to_string()).collect::<Vec<_>>())
        };

        assert!(other(&["km", "380"]));
        assert!(other(&["km", "380b"]));
        assert!(other(&["kohtaktop", "24b"]));
        assert!(other(&["kohtaktop", "a024"]));
        assert!(other(&["kohtaktop", "d400"]));
        assert!(!other(&["kohtaktop", "a230"]));
        assert!(!other(&["kohtaktop", "e230"]));
        assert!(!other(&["kohtaktop", "220b"]));
        assert!(!other(&["kohtaktop", "230"]));
    }

    #[test]
    fn test_explicit_380_does_not_return_220v_contactors() {
        let items = vec![
            create_test_item("Контактор ПМЛ-1100-10А-220AC-УХЛ4-Б", "300001"),
            create_test_item("Контактор ПМЛ-1100-10А-380AC-УХЛ4-Б", "300002"),
        ];
        let engine = SearchEngine::new(items);

        let res = engine.search("пмл 380", 10, false);
        assert_eq!(res.total, 1);
        assert_eq!(res.results[0].article, "300002");
    }

    #[test]
    fn test_door_query_prefers_single_leaf_blind_door() {
        let items = vec![
            create_test_item("Дверь секционная 150х400 мм OptiBox M", "400001"),
            create_test_item("Дверь обзорная со стеклом 1600х400 мм OptiBox M", "400002"),
            create_test_item("Дверь двустворчатая глухая 1800х600 мм IP55 OptiBox M", "400003"),
            create_test_item(
                "Дверь одностворчатая глухая 1600х1000 мм IP55 OptiBox M",
                "400004",
            ),
        ];
        let engine = SearchEngine::new(items);

        let res = engine.search("дверь", 10, false);
        assert_eq!(res.total, 4);
        assert_eq!(res.results[0].article, "400004");

        let glass = engine.search("дверь обзорная", 10, false);
        assert_eq!(glass.total, 1);
        assert_eq!(glass.results[0].article, "400002");
    }

    #[test]
    fn test_plata_alias_maps_to_panel() {
        let items = vec![
            create_test_item("Панель монтажная В1800хШ400 мм OptiBox M", "500001"),
            create_test_item("Плата монтажная OptiBox Pro для корпуса 8 модулей", "500002"),
        ];
        let engine = SearchEngine::new(items);

        let res = engine.search("плата", 10, false);
        assert_eq!(res.total, 1);
        assert_eq!(res.results[0].article, "500001");
    }
}
