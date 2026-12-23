//! Recursos do Android usados pela interface (`DevicePlugin.kt`): resposta tátil, cores das
//! barras do sistema, seletor de arquivos, galeria, compartilhar e exportação em segundo plano.
//!
//! Nas outras plataformas `call` não faz nada e devolve `None`.

use serde::Serialize;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Runtime};

use crate::error::AppResult;

#[cfg(target_os = "android")]
struct Device<R: Runtime>(tauri::plugin::PluginHandle<R>);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("device")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                let handle =
                    _api.register_android_plugin("com.klysman.susuedition", "DevicePlugin")?;
                _app.manage(Device(handle));
            }
            Ok(())
        })
        .build()
}

/// Chama um comando do plugin Android e espera a resposta.
pub async fn call<R: Runtime>(
    app: &AppHandle<R>,
    command: &str,
    payload: impl Serialize,
) -> AppResult<Option<serde_json::Value>> {
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let device = app.state::<Device<R>>();
        device
            .0
            .run_mobile_plugin_async(command, payload)
            .await
            .map(Some)
            .map_err(|e| crate::error::AppError::Unsupported(e.to_string()))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, command, payload);
        Ok(None)
    }
}

/// A galeria aceita arquivos sem permissão a partir do Android 10 (API 29).
#[cfg(target_os = "android")]
pub fn has_gallery() -> bool {
    use std::sync::OnceLock;
    static SDK: OnceLock<i32> = OnceLock::new();
    *SDK.get_or_init(|| sdk_version().unwrap_or(0)) >= 29
}

#[cfg(target_os = "android")]
fn sdk_version() -> Option<i32> {
    // SAFETY: ponteiro da JVM registrado pelo tao na partida.
    let vm = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }.ok()?;
    let mut env = vm.attach_current_thread().ok()?;
    env.get_static_field("android/os/Build$VERSION", "SDK_INT", "I")
        .and_then(|v| v.i())
        .ok()
}
