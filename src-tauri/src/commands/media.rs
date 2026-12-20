//! Comandos de mídia: registro, processamento de fotos e cache de metadados/thumbnails.

use serde::Serialize;
use tauri::ipc::{Channel, Request};
use tauri::{AppHandle, Runtime, State};

use crate::error::{AppError, AppResult};
use crate::services::cache::MediaCache;
use crate::services::jobs;
use crate::services::media_types::{AudioAnalysis, MediaMeta, ProcessEvent, RegisteredMedia};
use crate::services::registry::MediaRegistry;

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum RegisterOutcome {
    Ok {
        #[serde(flatten)]
        media: RegisteredMedia,
    },
    #[serde(rename_all = "camelCase")]
    Error { uri: String, error: String },
}

/// Registra caminhos/URIs escolhidos pelo usuário. Rápido: só abre o arquivo e lê o cabeçalho.
#[tauri::command]
pub async fn media_register<R: Runtime>(
    app: AppHandle<R>,
    uris: Vec<String>,
) -> AppResult<Vec<RegisterOutcome>> {
    tauri::async_runtime::spawn_blocking(move || {
        // Android: sem isso, a mídia só reabre (projeto salvo, colagem) enquanto o app
        // não for fechado. Reabrir chama de novo, o que não muda nada.
        let kept = crate::services::uri_access::persist_read_access(&uris);
        if kept > 0 {
            log::debug!("acesso persistente a {kept} de {} mídias", uris.len());
        }
        let registry = tauri::Manager::state::<MediaRegistry>(&app);
        uris.into_iter()
            .map(|uri| match registry.register(&app, &uri) {
                Ok(media) => RegisterOutcome::Ok { media },
                Err(e) => RegisterOutcome::Error {
                    uri,
                    error: e.to_string(),
                },
            })
            .collect()
    })
    .await
    .map_err(|e| AppError::Unsupported(e.to_string()))
}

#[tauri::command]
pub fn media_unregister(registry: State<'_, MediaRegistry>, ids: Vec<String>) {
    registry.unregister(&ids);
}

/// Processa fotos (metadados + thumbnail) em paralelo. Os resultados chegam pelo canal
/// conforme ficam prontos; o comando retorna imediatamente.
#[tauri::command]
pub fn media_process_images<R: Runtime>(
    app: AppHandle<R>,
    ids: Vec<String>,
    on_event: Channel<ProcessEvent>,
) {
    jobs::spawn_image_jobs(app, ids, on_event);
}

/// Metadados em cache (vídeos processados anteriormente pelo WebView).
#[tauri::command]
pub fn media_cache_get(cache: State<'_, MediaCache>, ids: Vec<String>) -> Vec<Option<MediaMeta>> {
    ids.iter().map(|id| cache.get_meta(id)).collect()
}

/// Recebe a cópia convertida pelo WebView (JPEG de uma foto HEIC, WAV de um áudio que o
/// Symphonia não lê). Ela fica no cache e passa a ser servida no lugar do original.
/// Corpo: bytes. Cabeçalhos: `x-media-id`, `x-ext` (`jpg` ou `wav`). Retorna o novo MIME.
#[tauri::command]
pub fn media_put_converted(
    cache: State<'_, MediaCache>,
    registry: State<'_, MediaRegistry>,
    request: Request<'_>,
) -> AppResult<String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| AppError::Unsupported(format!("cabeçalho ausente: {name}")))
    };
    let id = header("x-media-id")?;
    let ext = header("x-ext")?;
    registry.entry(&id)?;
    let bytes = super::body::bytes(&request)?;
    let (path, mime) = cache.put_converted(&id, &ext, &bytes)?;
    registry.attach_converted(&id, path, mime)?;
    Ok(mime.to_string())
}

/// Grava a análise de áudio feita pelo WebView (vídeo cujo áudio o Symphonia não lê).
#[tauri::command]
pub fn audio_cache_put(
    cache: State<'_, MediaCache>,
    id: String,
    analysis: AudioAnalysis,
) -> AppResult<()> {
    cache.put_audio(&id, &analysis)
}

/// Grava no cache o thumbnail gerado pelo WebView (vídeos).
/// Corpo: bytes do thumbnail. Cabeçalhos: `x-media-id`, `x-media-meta` (JSON, URI-encoded).
#[tauri::command]
pub fn media_cache_put(cache: State<'_, MediaCache>, request: Request<'_>) -> AppResult<()> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|v| {
                percent_encoding::percent_decode_str(v)
                    .decode_utf8_lossy()
                    .into_owned()
            })
            .ok_or_else(|| AppError::Unsupported(format!("cabeçalho ausente: {name}")))
    };
    let id = header("x-media-id")?;
    let meta: MediaMeta = serde_json::from_str(&header("x-media-meta")?)
        .map_err(|e| AppError::Unsupported(e.to_string()))?;
    let bytes = super::body::bytes(&request)?;
    cache.put(&id, &meta, &bytes)
}
