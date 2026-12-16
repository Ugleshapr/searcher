pub mod model;
pub mod normalizer;
pub mod fuzzy;
pub mod engine;

use engine::SearchEngine;
use model::{Item, BASE_FORMAT_MAGIC, STOCK_WAREHOUSES};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use once_cell::sync::Lazy;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

static GLOBAL_ENGINE: Lazy<Mutex<Option<SearchEngine>>> = Lazy::new(|| Mutex::new(None));

/// Старый формат Item без stock — для совместимости с уже закэшированным
/// base.bin.br в IndexedDB у пользователей.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct LegacyItem {
    name: String,
    article: String,
    price: String,
    name_norm: String,
    article_norm: String,
    name_delim: String,
    article_delim: String,
    docs: String,
    features: String,
    quantity: u32,
    amp: Option<u32>,
}

impl From<LegacyItem> for Item {
    fn from(legacy: LegacyItem) -> Self {
        let mut stock = [0u32; STOCK_WAREHOUSES];
        // Раньше остаток был один — это был склад Москва.
        stock[0] = legacy.quantity;
        Item {
            name: legacy.name,
            article: legacy.article,
            price: legacy.price,
            name_norm: legacy.name_norm,
            article_norm: legacy.article_norm,
            name_delim: legacy.name_delim,
            article_delim: legacy.article_delim,
            docs: legacy.docs,
            features: legacy.features,
            quantity: legacy.quantity,
            amp: legacy.amp,
            stock,
        }
    }
}

fn decode_items(bytes: &[u8]) -> Result<Vec<Item>, String> {
    if let Some(payload) = bytes.strip_prefix(BASE_FORMAT_MAGIC) {
        return bincode::deserialize(payload)
            .map_err(|e| format!("Bincode deserialize error: {e}"));
    }

    // Старый формат без magic-заголовка (кэш IndexedDB прошлых версий).
    if let Ok(legacy) = bincode::deserialize::<Vec<LegacyItem>>(bytes) {
        return Ok(legacy.into_iter().map(Item::from).collect());
    }

    // На случай raw-bincode нового формата без magic.
    bincode::deserialize::<Vec<Item>>(bytes)
        .map_err(|e| format!("Bincode deserialize error: {e}"))
}

pub fn set_engine(engine: SearchEngine) {
    let mut g = GLOBAL_ENGINE.lock().unwrap();
    *g = Some(engine);
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn init_engine_from_bincode(bytes: &[u8]) -> Result<usize, String> {
    let items = decode_items(bytes)?;
    let count = items.len();
    set_engine(SearchEngine::new(items));
    Ok(count)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn init_engine_from_brotli(compressed_bytes: &[u8]) -> Result<usize, String> {
    let mut decompressed = Vec::new();
    brotli_decompressor::BrotliDecompress(&mut &compressed_bytes[..], &mut decompressed)
        .map_err(|e| format!("Brotli decompress error: {e}"))?;
    init_engine_from_bincode(&decompressed)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn search_json(query: &str, limit: usize, smart_mode: Option<bool>) -> String {
    let g = GLOBAL_ENGINE.lock().unwrap();
    if let Some(ref engine) = *g {
        let resp = engine.search(query, limit, smart_mode.unwrap_or(false));
        serde_json::to_string(&resp).unwrap_or_else(|_| "{\"total\":0,\"results\":[],\"all_articles\":[]}".to_string())
    } else {
        "{\"total\":0,\"results\":[],\"all_articles\":[]}".to_string()
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn get_total_count() -> usize {
    let g = GLOBAL_ENGINE.lock().unwrap();
    if let Some(ref engine) = *g {
        engine.items.len()
    } else {
        0
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn get_all_items_json() -> String {
    let g = GLOBAL_ENGINE.lock().unwrap();
    if let Some(ref engine) = *g {
        serde_json::to_string(&engine.items).unwrap_or_else(|_| "[]".to_string())
    } else {
        "{\"total\":0,\"results\":[],\"all_articles\":[]}".to_string()
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn search_articles_json(query: &str, smart_mode: Option<bool>) -> String {
    let g = GLOBAL_ENGINE.lock().unwrap();
    if let Some(ref engine) = *g {
        let resp = engine.search(query, 0, smart_mode.unwrap_or(false));
        serde_json::to_string(&resp.all_articles).unwrap_or_else(|_| "[]".to_string())
    } else {
        "[]".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_item() -> Item {
        Item {
            name: "Товар".to_string(),
            article: "100000".to_string(),
            price: "1.00".to_string(),
            name_norm: "товар".to_string(),
            article_norm: "100000".to_string(),
            name_delim: "товар".to_string(),
            article_delim: "100000".to_string(),
            docs: String::new(),
            features: String::new(),
            quantity: 15,
            amp: None,
            stock: [10, 3, 2, 0],
        }
    }

    #[test]
    fn decode_new_format_with_magic() {
        let items = vec![sample_item()];
        let payload = bincode::serialize(&items).unwrap();
        let mut bytes = BASE_FORMAT_MAGIC.to_vec();
        bytes.extend_from_slice(&payload);

        let decoded = decode_items(&bytes).unwrap();
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded[0].stock, [10, 3, 2, 0]);
    }

    #[test]
    fn decode_legacy_format_puts_quantity_into_moscow() {
        let legacy = LegacyItem {
            name: "Товар".to_string(),
            article: "100000".to_string(),
            price: "1.00".to_string(),
            name_norm: "товар".to_string(),
            article_norm: "100000".to_string(),
            name_delim: "товар".to_string(),
            article_delim: "100000".to_string(),
            docs: String::new(),
            features: String::new(),
            quantity: 7,
            amp: None,
        };
        let bytes = bincode::serialize(&vec![legacy]).unwrap();
        let decoded = decode_items(&bytes).unwrap();
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded[0].stock, [7, 0, 0, 0]);
        assert_eq!(decoded[0].quantity, 7);
    }
}
