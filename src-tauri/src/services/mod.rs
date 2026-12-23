//! Lógica nativa, independente do frontend (testável com `cargo test`).
//!
//! - `media_types` — tipos serializados para o frontend
//! - `registry`    — mídias importadas na sessão (`id → caminho/content://`)
//! - `cache`       — thumbnails e metadados em disco
//! - `image`       — EXIF, dimensões e thumbnails de fotos
//! - `device`      — Android: vibração, galeria, compartilhar e segundo plano
//! - `jobs`        — fila paralela de processamento
//! - `project`     — projetos salvos (JSON em disco)
//! - `uri_access`  — Android: leitura das mídias escolhidas mantida depois que o app fecha
//!
//! Planejado: `waveform` e `beat` (M2).

pub mod audio;
pub mod beat;
pub mod cache;
pub mod device;
pub mod export;
pub mod image;
pub mod jobs;
pub mod media_types;
pub mod project;
pub mod registry;
pub mod uri_access;
