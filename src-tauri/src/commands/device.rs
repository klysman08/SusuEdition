//! Recursos do aparelho (Android). No desktop os comandos existem e não fazem nada.

use serde::Deserialize;
use serde_json::json;
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
use crate::services::device::call;

#[tauri::command]
pub async fn device_haptic<R: Runtime>(app: AppHandle<R>, kind: String) -> AppResult<()> {
    call(&app, "haptic", json!({ "kind": kind })).await?;
    Ok(())
}

/// Tema do app: ícones das barras do sistema e cor de fundo da janela.
#[tauri::command]
pub async fn device_appearance<R: Runtime>(app: AppHandle<R>, dark: bool) -> AppResult<()> {
    call(&app, "appearance", json!({ "dark": dark })).await?;
    Ok(())
}

#[derive(Deserialize)]
struct Picked {
    uris: Vec<String>,
}

/// Seletor de arquivos do Android com acesso que pode ser mantido (ver `DevicePlugin.kt`).
/// `None` nas outras plataformas: lá vale o seletor do plugin `dialog`.
#[tauri::command]
pub async fn device_pick_documents<R: Runtime>(
    app: AppHandle<R>,
    mimes: Vec<String>,
    multiple: bool,
) -> AppResult<Option<Vec<String>>> {
    let args = json!({ "mimes": mimes, "multiple": multiple });
    let Some(reply) = call(&app, "pickDocuments", args).await? else {
        return Ok(None);
    };
    let picked: Picked =
        serde_json::from_value(reply).map_err(|e| AppError::Unsupported(e.to_string()))?;
    Ok(Some(picked.uris))
}

/// Compartilha um arquivo já salvo (URI `content://`).
#[tauri::command]
pub async fn device_share<R: Runtime>(
    app: AppHandle<R>,
    uri: String,
    title: Option<String>,
) -> AppResult<()> {
    call(&app, "share", json!({ "uri": uri, "title": title })).await?;
    Ok(())
}

/// Início de um trabalho longo que deve continuar com o app fora da tela.
#[tauri::command]
pub async fn device_task_start<R: Runtime>(app: AppHandle<R>, title: String) -> AppResult<()> {
    call(&app, "taskStart", json!({ "title": title })).await?;
    Ok(())
}

#[tauri::command]
pub async fn device_task_progress<R: Runtime>(app: AppHandle<R>, percent: u8) -> AppResult<()> {
    call(&app, "taskProgress", json!({ "percent": percent })).await?;
    Ok(())
}

/// Fim do trabalho. Com `title`, mostra uma notificação com o resultado.
#[tauri::command]
pub async fn device_task_end<R: Runtime>(
    app: AppHandle<R>,
    title: Option<String>,
    text: Option<String>,
) -> AppResult<()> {
    call(&app, "taskEnd", json!({ "title": title, "text": text })).await?;
    Ok(())
}
