//! Corpo binário dos comandos que recebem bytes do WebView (exportação, thumbnails,
//! fotos convertidas).
//!
//! No desktop o IPC usa o protocolo customizado e os bytes chegam crus
//! (`InvokeBody::Raw`). No Android o WebView não deixa ler o corpo de requisições,
//! então o Tauri usa `postMessage` com JSON: o frontend manda `{ "b64": "..." }`
//! (base64 é ~10× mais rápido de serializar que um array de números). O array de
//! números (o que o Tauri faz sozinho com um `Uint8Array`) continua aceito como último recurso.

use std::borrow::Cow;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tauri::ipc::{InvokeBody, Request};

use crate::error::{AppError, AppResult};

pub fn bytes<'a>(request: &'a Request<'_>) -> AppResult<Cow<'a, [u8]>> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        InvokeBody::Json(value) => from_json(value).map(Cow::Owned),
    }
}

fn from_json(value: &serde_json::Value) -> AppResult<Vec<u8>> {
    let invalid = || AppError::Unsupported("corpo deve ser binário ou { b64 }".into());
    match value {
        serde_json::Value::Object(map) => {
            let b64 = map
                .get("b64")
                .and_then(|v| v.as_str())
                .ok_or_else(invalid)?;
            STANDARD
                .decode(b64)
                .map_err(|e| AppError::Unsupported(format!("base64 inválido: {e}")))
        }
        serde_json::Value::Array(items) => items
            .iter()
            .map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()))
            .collect::<Option<Vec<u8>>>()
            .ok_or_else(invalid),
        _ => Err(invalid()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn decodes_base64_object() {
        assert_eq!(
            from_json(&json!({ "b64": "AAEC/w==" })).unwrap(),
            vec![0, 1, 2, 255]
        );
    }

    #[test]
    fn accepts_number_array() {
        assert_eq!(
            from_json(&json!([0, 1, 2, 255])).unwrap(),
            vec![0, 1, 2, 255]
        );
    }

    #[test]
    fn rejects_other_shapes() {
        assert!(from_json(&json!([256])).is_err());
        assert!(from_json(&json!({ "data": "x" })).is_err());
        assert!(from_json(&json!({ "b64": "***" })).is_err());
        assert!(from_json(&json!("AAEC")).is_err());
    }
}
