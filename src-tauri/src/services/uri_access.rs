//! Android: o que só o `ContentResolver` sabe fazer com as URIs `content://` do seletor —
//! manter a leitura depois que o app fecha e descobrir o nome do arquivo.
//!
//! O seletor do sistema (`ACTION_GET_CONTENT`) concede leitura da URI `content://` só
//! enquanto o processo do app vive. Projetos de vídeo e colagens guardam essa URI para
//! reabrir as mídias depois; sem uma permissão "persistida" (`takePersistableUriPermission`)
//! elas aparecem como não encontradas assim que o app é fechado. Nem toda URI aceita
//! (o provedor decide): as fotos e os vídeos da galeria aceitam; músicas, só pelo seletor
//! próprio do app (`DevicePlugin.pickDocuments`). Quando não dá, nada muda.

/// Tenta manter a leitura de cada URI `content://`. Devolve quantas ficaram com acesso
/// persistido. Fora do Android não há nada a fazer.
pub fn persist_read_access(uris: &[String]) -> usize {
    #[cfg(target_os = "android")]
    {
        android::persist(uris)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = uris;
        0
    }
}

/// Nome do arquivo de cada URI, na mesma ordem. `None` quando o próprio caminho já traz o
/// nome (fora do Android) ou o provedor não informa: `…/document/audio%3A66800` não diz
/// que a música se chama "Verão.mp3".
pub fn display_names(uris: &[String]) -> Vec<Option<String>> {
    #[cfg(target_os = "android")]
    {
        android::display_names(uris)
    }
    #[cfg(not(target_os = "android"))]
    {
        vec![None; uris.len()]
    }
}

#[cfg(target_os = "android")]
mod android {
    use jni::objects::{JObject, JString, JValue};
    use jni::{JNIEnv, JavaVM};

    const FLAG_GRANT_READ_URI_PERMISSION: i32 = 0x0000_0001;

    /// Executa `f` com a JVM anexada a esta thread e o `ContentResolver` do app.
    fn with_resolver<T>(f: impl FnOnce(&mut JNIEnv, &JObject) -> T) -> Option<T> {
        let ctx = ndk_context::android_context();
        // SAFETY: ponteiros da JVM e do contexto da aplicação registrados pelo tao na partida.
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
        let mut env = vm.attach_current_thread().ok()?;
        // SAFETY: referência global ao contexto da aplicação, válida enquanto o app roda.
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        let resolver = env
            .call_method(
                &context,
                "getContentResolver",
                "()Landroid/content/ContentResolver;",
                &[],
            )
            .and_then(|v| v.l());
        match resolver {
            Ok(resolver) => Some(f(&mut env, &resolver)),
            Err(_) => {
                clear_exception(&mut env);
                None
            }
        }
    }

    /// Chama `f` com a `android.net.Uri` já montada. Um quadro de referências locais por
    /// URI: projetos com centenas de mídias não estouram a tabela de referências da JVM.
    /// `None` se o Android recusou (a exceção é descartada).
    fn with_uri<T>(
        env: &mut JNIEnv,
        uri: &str,
        f: impl FnOnce(&mut JNIEnv, &JObject) -> jni::errors::Result<T>,
    ) -> Option<T> {
        let result = env.with_local_frame(16, |env| {
            let s = env.new_string(uri)?;
            let juri = env
                .call_static_method(
                    "android/net/Uri",
                    "parse",
                    "(Ljava/lang/String;)Landroid/net/Uri;",
                    &[JValue::Object(&s)],
                )?
                .l()?;
            f(env, &juri)
        });
        if result.is_err() {
            clear_exception(env);
        }
        result.ok()
    }

    pub fn persist(uris: &[String]) -> usize {
        let wanted: Vec<&String> = content_uris(uris).collect();
        if wanted.is_empty() {
            return 0;
        }
        with_resolver(|env, resolver| {
            wanted
                .into_iter()
                .filter(|uri| {
                    // SecurityException: esta URI não oferece acesso persistente (ou já expirou).
                    with_uri(env, uri, |env, juri| {
                        env.call_method(
                            resolver,
                            "takePersistableUriPermission",
                            "(Landroid/net/Uri;I)V",
                            &[
                                JValue::Object(juri),
                                JValue::Int(FLAG_GRANT_READ_URI_PERMISSION),
                            ],
                        )
                        .map(|_| ())
                    })
                    .is_some()
                })
                .count()
        })
        .unwrap_or(0)
    }

    pub fn display_names(uris: &[String]) -> Vec<Option<String>> {
        let none = || vec![None; uris.len()];
        if content_uris(uris).next().is_none() {
            return none();
        }
        with_resolver(|env, resolver| {
            uris.iter()
                .map(|uri| {
                    if !uri.starts_with("content://") {
                        return None;
                    }
                    with_uri(env, uri, |env, juri| query_name(env, resolver, juri)).flatten()
                })
                .collect()
        })
        .unwrap_or_else(none)
    }

    /// `resolver.query(uri, ["_display_name"], …)`: a coluna de `OpenableColumns`.
    fn query_name(
        env: &mut JNIEnv,
        resolver: &JObject,
        uri: &JObject,
    ) -> jni::errors::Result<Option<String>> {
        let column = env.new_string("_display_name")?;
        let columns = env.new_object_array(1, "java/lang/String", &column)?;
        let null = JObject::null();
        let cursor = env
            .call_method(
                resolver,
                "query",
                "(Landroid/net/Uri;[Ljava/lang/String;Ljava/lang/String;[Ljava/lang/String;Ljava/lang/String;)Landroid/database/Cursor;",
                &[
                    JValue::Object(uri),
                    JValue::Object(&columns),
                    JValue::Object(&null),
                    JValue::Object(&null),
                    JValue::Object(&null),
                ],
            )?
            .l()?;
        if cursor.is_null() {
            return Ok(None);
        }
        let name = read_first(env, &cursor);
        if name.is_err() {
            clear_exception(env);
        }
        env.call_method(&cursor, "close", "()V", &[])?;
        Ok(name?.filter(|n| !n.trim().is_empty()))
    }

    fn read_first(env: &mut JNIEnv, cursor: &JObject) -> jni::errors::Result<Option<String>> {
        if !env.call_method(cursor, "moveToFirst", "()Z", &[])?.z()? {
            return Ok(None);
        }
        let value = env
            .call_method(
                cursor,
                "getString",
                "(I)Ljava/lang/String;",
                &[JValue::Int(0)],
            )?
            .l()?;
        if value.is_null() {
            return Ok(None);
        }
        Ok(Some(env.get_string(&JString::from(value))?.into()))
    }

    fn content_uris(uris: &[String]) -> impl Iterator<Item = &String> {
        uris.iter().filter(|u| u.starts_with("content://"))
    }

    fn clear_exception(env: &mut JNIEnv) {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
    }
}
