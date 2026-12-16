use serde::{Deserialize, Serialize};

/// Magic-префикс нового формата base.bin/base.bin.br.
/// Позволяет новому WASM отличать новый формат от старого кэша без stock.
pub const BASE_FORMAT_MAGIC: &[u8] = b"KZDB0002";
pub const STOCK_WAREHOUSES: usize = 4;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Item {
    pub name: String,
    pub article: String,
    pub price: String,
    pub name_norm: String,
    pub article_norm: String,
    pub name_delim: String,
    pub article_delim: String,
    pub docs: String,
    pub features: String,
    pub quantity: u32,
    #[serde(default)]
    pub amp: Option<u32>,
    #[serde(default)]
    pub stock: [u32; STOCK_WAREHOUSES],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub name: String,
    pub article: String,
    pub price: String,
    pub docs: String,
    pub features: String,
    pub quantity: u32,
    #[serde(default)]
    pub stock: [u32; STOCK_WAREHOUSES],
    pub score: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResponse {
    pub total: usize,
    pub results: Vec<SearchResult>,
    pub all_articles: Vec<String>,
}
