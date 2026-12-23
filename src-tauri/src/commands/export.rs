//! Comandos de exportação: o WebView envia os bytes do MP4 em pedaços (escrita
//! posicional num temporário) e, no fim, o arquivo vai para o destino final.

use std::io::Write;
use std::str::FromStr;

use serde::Serialize;
use tauri::ipc::Request;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::error::{AppError, AppResult};
use crate::services::export::{ExportRegistry, sanitize_file_name, unique_path};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportInfo {
    /// Espaço livre onde o temporário é escrito.
    pub free_bytes: Option<u64>,
    /// Pasta padrão de destino; no Android 10+, a pasta da galeria. `None`: o usuário
    /// escolhe ao salvar.
    pub default_dir: Option<String>,
}

/// Pasta padrão no desktop: `Vídeos/SusuEdition`; para `kind = "image"`, `Imagens/SusuEdition`;
/// para `kind = "audio"` (áudio extraído de um vídeo), `Músicas/SusuEdition`.
fn default_dir<R: Runtime>(app: &AppHandle<R>, kind: Option<&str>) -> Option<std::path::PathBuf> {
    if cfg!(mobile) {
        return None;
    }
    let base = match kind {
        Some("image") => app.path().picture_dir(),
        Some("audio") => app.path().audio_dir(),
        _ => app.path().video_dir(),
    };
    base.ok().map(|d| d.join("SusuEdition"))
}

/// Pasta na galeria do Android (mesma escolha de `DevicePlugin.kt`).
fn gallery_dir(kind: Option<&str>) -> Option<String> {
    #[cfg(target_os = "android")]
    {
        let base = match kind {
            Some("image") => "Pictures",
            Some("audio") => "Music",
            _ => "Movies",
        };
        crate::services::device::has_gallery().then(|| format!("{base}/SusuEdition"))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = kind;
        None
    }
}

/// Copia o arquivo pronto para a galeria do Android e devolve a URI dele.
#[cfg(target_os = "android")]
async fn save_to_gallery<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    file_name: &str,
    kind: Option<&str>,
) -> AppResult<String> {
    let registry = app.state::<ExportRegistry>();
    let file_name = sanitize_file_name(file_name);
    let payload = serde_json::json!({
        "path": registry.temp_path(id)?.to_string_lossy(),
        "mime": mime_of(&file_name),
        "fileName": file_name,
        "kind": kind.unwrap_or("video"),
    });
    let reply = crate::services::device::call(app, "saveToGallery", payload).await?;
    let uri = reply
        .as_ref()
        .and_then(|r| r.get("uri"))
        .and_then(|u| u.as_str())
        .ok_or_else(|| AppError::Unsupported("a galeria não devolveu o arquivo".into()))?
        .to_string();
    registry.forget(id);
    Ok(uri)
}

/// Tipo do arquivo pela extensão (`sanitize_file_name` garante uma conhecida).
#[cfg(any(target_os = "android", test))]
fn mime_of(file_name: &str) -> &'static str {
    match file_name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        _ => "video/mp4",
    }
}

#[tauri::command]
pub fn export_info<R: Runtime>(
    app: AppHandle<R>,
    registry: State<'_, ExportRegistry>,
    kind: Option<String>,
) -> ExportInfo {
    ExportInfo {
        free_bytes: fs4::available_space(registry.temp_dir()).ok(),
        default_dir: gallery_dir(kind.as_deref())
            .or_else(|| default_dir(&app, kind.as_deref()).map(|d| d.to_string_lossy().into())),
    }
}

#[tauri::command]
pub fn export_begin(registry: State<'_, ExportRegistry>) -> AppResult<String> {
    registry.begin()
}

/// Corpo: bytes (ou `{ b64 }` no Android). Cabeçalhos: `x-export-id`, `x-position`.
#[tauri::command]
pub fn export_write(registry: State<'_, ExportRegistry>, request: Request<'_>) -> AppResult<()> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unsupported(format!("cabeçalho ausente: {name}")))
    };
    let id = header("x-export-id")?;
    let position: u64 = header("x-position")?
        .parse()
        .map_err(|_| AppError::Unsupported("x-position inválido".into()))?;
    let bytes = super::body::bytes(&request)?;
    registry.write(id, position, &bytes)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishedExport {
    pub temp_path: String,
    pub bytes: u64,
}

#[tauri::command]
pub fn export_finish(registry: State<'_, ExportRegistry>, id: String) -> AppResult<FinishedExport> {
    let (path, bytes) = registry.finish(&id)?;
    Ok(FinishedExport {
        temp_path: path.to_string_lossy().into_owned(),
        bytes,
    })
}

/// Salva no destino: `None` = pasta padrão (Vídeos ou Imagens/SusuEdition; galeria no Android),
/// caminho local ou URI `content://`.
/// Retorna o caminho/URI final.
#[tauri::command]
pub async fn export_save<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    file_name: String,
    destination: Option<String>,
    kind: Option<String>,
) -> AppResult<String> {
    #[cfg(target_os = "android")]
    if destination.is_none() {
        return save_to_gallery(&app, &id, &file_name, kind.as_deref()).await;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let registry = app.state::<ExportRegistry>();
        match destination {
            None => {
                let dir = default_dir(&app, kind.as_deref()).ok_or_else(|| {
                    AppError::Unsupported("sem pasta padrão: escolha o destino".into())
                })?;
                let dest = unique_path(&dir, &sanitize_file_name(&file_name));
                registry.move_to(&id, &dest)?;
                Ok(dest.to_string_lossy().into_owned())
            }
            Some(dest) if dest.starts_with("content://") || dest.starts_with("file://") => {
                let src = registry.temp_path(&id)?;
                let mut opts = OpenOptions::new();
                opts.write(true).create(true).truncate(true);
                let target = FilePath::from_str(&dest).expect("infalível");
                let mut out = app.fs().open(target, opts)?;
                let mut input = std::fs::File::open(&src)?;
                std::io::copy(&mut input, &mut out)?;
                out.flush()?;
                registry.forget(&id);
                Ok(dest)
            }
            Some(dest) => {
                let path = std::path::PathBuf::from(&dest);
                if path.exists() {
                    std::fs::remove_file(&path)?;
                }
                registry.move_to(&id, &path)?;
                Ok(dest)
            }
        }
    })
    .await
    .map_err(|e| AppError::Unsupported(e.to_string()))?
}

#[tauri::command]
pub fn export_discard(registry: State<'_, ExportRegistry>, id: String) {
    registry.discard(&id);
}

/// Abre um arquivo exportado (URI `content://`) no app padrão do Android.
///
/// O plugin opener abre o link sem conceder ao outro app a leitura do arquivo nem dizer
/// o tipo, e o player não consegue ler o documento salvo pelo seletor do sistema.
#[tauri::command]
pub fn export_open_uri(uri: String, mime: Option<String>) -> AppResult<()> {
    #[cfg(target_os = "android")]
    {
        android::view(&uri, mime.as_deref())
            .map_err(|e| AppError::Unsupported(format!("não foi possível abrir o arquivo: {e}")))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (uri, mime);
        Err(AppError::Unsupported("disponível só no Android".into()))
    }
}

#[cfg(target_os = "android")]
mod android {
    use jni::JavaVM;
    use jni::objects::{JObject, JValue};

    const FLAG_GRANT_READ_URI_PERMISSION: i32 = 0x0000_0001;
    const FLAG_ACTIVITY_NEW_TASK: i32 = 0x1000_0000;

    /// `Intent.ACTION_VIEW` com o tipo do arquivo e leitura concedida ao app escolhido.
    pub fn view(uri: &str, mime: Option<&str>) -> Result<(), String> {
        let ctx = ndk_context::android_context();
        // SAFETY: ponteiros da JVM e do contexto da aplicação registrados pelo tao na partida.
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        // SAFETY: referência global ao contexto da aplicação, válida enquanto o app roda.
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };

        let result = (|| -> jni::errors::Result<()> {
            let uri_str = env.new_string(uri)?;
            let juri = env
                .call_static_method(
                    "android/net/Uri",
                    "parse",
                    "(Ljava/lang/String;)Landroid/net/Uri;",
                    &[JValue::Object(&uri_str)],
                )?
                .l()?;
            let jmime: JObject = match mime {
                Some(m) => env.new_string(m)?.into(),
                None => {
                    let resolver = env
                        .call_method(
                            &context,
                            "getContentResolver",
                            "()Landroid/content/ContentResolver;",
                            &[],
                        )?
                        .l()?;
                    env.call_method(
                        &resolver,
                        "getType",
                        "(Landroid/net/Uri;)Ljava/lang/String;",
                        &[JValue::Object(&juri)],
                    )?
                    .l()?
                }
            };
            let action = env.new_string("android.intent.action.VIEW")?;
            let intent = env.new_object(
                "android/content/Intent",
                "(Ljava/lang/String;)V",
                &[JValue::Object(&action)],
            )?;
            env.call_method(
                &intent,
                "setDataAndType",
                "(Landroid/net/Uri;Ljava/lang/String;)Landroid/content/Intent;",
                &[JValue::Object(&juri), JValue::Object(&jmime)],
            )?;
            env.call_method(
                &intent,
                "addFlags",
                "(I)Landroid/content/Intent;",
                &[JValue::Int(
                    FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
                )],
            )?;
            env.call_method(
                &context,
                "startActivity",
                "(Landroid/content/Intent;)V",
                &[JValue::Object(&intent)],
            )?;
            Ok(())
        })();

        result.map_err(|e| {
            // Exceção Java (ex.: nenhum app abre esse tipo): limpa e devolve a mensagem.
            if env.exception_check().unwrap_or(false) {
                let ex = env.exception_occurred().ok();
                let _ = env.exception_clear();
                if let Some(ex) = ex {
                    let msg = env
                        .call_method(&ex, "toString", "()Ljava/lang/String;", &[])
                        .and_then(|v| v.l())
                        .ok()
                        .and_then(|o| env.get_string(&o.into()).ok().map(String::from));
                    if let Some(msg) = msg {
                        return msg;
                    }
                }
            }
            e.to_string()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mime_follows_the_sanitized_extension() {
        assert_eq!(mime_of(&sanitize_file_name("férias")), "video/mp4");
        assert_eq!(mime_of("colagem.JPG"), "image/jpeg");
        assert_eq!(mime_of("colagem.png"), "image/png");
        assert_eq!(mime_of("trilha.m4a"), "audio/mp4");
        assert_eq!(mime_of("trilha.wav"), "audio/wav");
    }
}
