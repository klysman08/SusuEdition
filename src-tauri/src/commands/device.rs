//! Recursos do aparelho (Android). No desktop os comandos existem e não fazem nada.

use serde_json::json;
use tauri::{AppHandle, Runtime};

use crate::error::AppResult;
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
