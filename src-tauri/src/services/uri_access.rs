//! Android: mantém a leitura das mídias escolhidas depois que o app fecha.
//!
//! O seletor do sistema (`ACTION_GET_CONTENT`) concede leitura da URI `content://` só
//! enquanto o processo do app vive. Projetos de vídeo e colagens guardam essa URI para
//! reabrir as mídias depois; sem uma permissão "persistida" (`takePersistableUriPermission`)
//! elas aparecem como não encontradas assim que o app é fechado. Nem toda URI aceita
//! (o provedor decide): quando não dá, nada muda.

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

#[cfg(target_os = "android")]
mod android {
    use jni::objects::{JObject, JValue};
    use jni::{JNIEnv, JavaVM};

    const FLAG_GRANT_READ_URI_PERMISSION: i32 = 0x0000_0001;

    pub fn persist(uris: &[String]) -> usize {
        let wanted: Vec<&String> = uris
            .iter()
            .filter(|u| u.starts_with("content://"))
            .collect();
        if wanted.is_empty() {
            return 0;
        }
        let ctx = ndk_context::android_context();
        // SAFETY: ponteiros da JVM e do contexto da aplicação registrados pelo tao na partida.
        let Ok(vm) = (unsafe { JavaVM::from_raw(ctx.vm().cast()) }) else {
            return 0;
        };
        let Ok(mut env) = vm.attach_current_thread() else {
            return 0;
        };
        // SAFETY: referência global ao contexto da aplicação, válida enquanto o app roda.
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        let resolver = match env
            .call_method(
                &context,
                "getContentResolver",
                "()Landroid/content/ContentResolver;",
                &[],
            )
            .and_then(|v| v.l())
        {
            Ok(r) => r,
            Err(_) => {
                clear_exception(&mut env);
                return 0;
            }
        };

        let mut kept = 0;
        for uri in wanted {
            // Um quadro de referências locais por URI: projetos com centenas de mídias
            // não estouram a tabela de referências da JVM.
            let ok = env
                .with_local_frame(8, |env| -> jni::errors::Result<()> {
                    let s = env.new_string(uri)?;
                    let juri = env
                        .call_static_method(
                            "android/net/Uri",
                            "parse",
                            "(Ljava/lang/String;)Landroid/net/Uri;",
                            &[JValue::Object(&s)],
                        )?
                        .l()?;
                    env.call_method(
                        &resolver,
                        "takePersistableUriPermission",
                        "(Landroid/net/Uri;I)V",
                        &[
                            JValue::Object(&juri),
                            JValue::Int(FLAG_GRANT_READ_URI_PERMISSION),
                        ],
                    )?;
                    Ok(())
                })
                .is_ok();
            if ok {
                kept += 1;
            } else {
                // SecurityException: esta URI não oferece acesso persistente (ou já expirou).
                clear_exception(&mut env);
            }
        }
        kept
    }

    fn clear_exception(env: &mut JNIEnv) {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
    }
}
