//! Comandos de áudio: análise da música (waveform, BPM e batidas).

use tauri::ipc::Request;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::error::{AppError, AppResult};
use crate::services::audio::{ANALYSIS_RATE, DecodedAudio, decode_to_analysis_with, peaks};
use crate::services::beat;
use crate::services::cache::MediaCache;
use crate::services::media_types::AudioAnalysis;
use crate::services::registry::MediaRegistry;

/// Quantidade de picos da waveform (≈ 1 a cada 60 ms numa faixa de 4 min).
const PEAK_BUCKETS: usize = 4000;

/// Decodifica a música e detecta batidas. Resultado em cache por id do arquivo.
#[tauri::command]
pub async fn audio_analyze<R: Runtime>(app: AppHandle<R>, id: String) -> AppResult<AudioAnalysis> {
    tauri::async_runtime::spawn_blocking(move || analyze_blocking(&app, &id))
        .await
        .map_err(|e| AppError::Unsupported(e.to_string()))?
}

/// Waveform e mapa rítmico do áudio já decodificado.
fn describe(decoded: &DecodedAudio) -> AudioAnalysis {
    let rhythm = beat::analyze(&decoded.samples, ANALYSIS_RATE);
    AudioAnalysis {
        version: AudioAnalysis::VERSION,
        duration_sec: decoded.duration_sec(),
        source_rate: decoded.source_rate,
        channels: decoded.channels,
        peaks: peaks(&decoded.samples, PEAK_BUCKETS),
        bpm: rhythm.bpm,
        beats_per_bar: rhythm.beats_per_bar,
        beats: rhythm.beats,
    }
}

/// Analisa um áudio que só o WebView soube decodificar (HE-AAC dentro de um vídeo).
/// Corpo: PCM 16 bits mono em `ANALYSIS_RATE`. Cabeçalhos: `x-media-id`, `x-source-rate`,
/// `x-channels`.
#[tauri::command]
pub fn audio_analyze_pcm(
    cache: State<'_, MediaCache>,
    request: Request<'_>,
) -> AppResult<AudioAnalysis> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unsupported(format!("cabeçalho ausente: {name}")))
    };
    let number = |name: &str| -> AppResult<u32> {
        header(name)?
            .parse()
            .map_err(|_| AppError::Unsupported(format!("{name} inválido")))
    };
    let id = header("x-media-id")?;
    let bytes = super::body::bytes(&request)?;
    let analysis = describe(&DecodedAudio {
        samples: bytes
            .chunks_exact(2)
            .map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32_768.0)
            .collect(),
        source_rate: number("x-source-rate")?,
        channels: number("x-channels")? as usize,
    });
    cache.put_audio(id, &analysis)?;
    Ok(analysis)
}

fn analyze_blocking<R: Runtime>(app: &AppHandle<R>, id: &str) -> AppResult<AudioAnalysis> {
    let cache = app.state::<MediaCache>();
    if let Some(cached) = cache.get_audio(id) {
        return Ok(cached);
    }
    let registry = app.state::<MediaRegistry>();
    let entry = registry.entry(id)?;
    let ext = entry.mime.rsplit('/').next().map(|m| match m {
        "mpeg" => "mp3",
        "mp4" | "x-m4a" | "m4a" => "m4a",
        "x-wav" | "wave" => "wav",
        other => other,
    });

    let started = std::time::Instant::now();
    let decoded = decode_to_analysis_with(
        || {
            registry
                .open_new(app, id)
                .map_err(|e| std::io::Error::other(e.to_string()))
        },
        ext,
    )
    .map_err(|e| AppError::Unsupported(e.to_string()))?;
    let analysis = describe(&decoded);
    log::info!(
        "áudio {id}: {:.1}s, {:?} BPM, {} batidas em {} ms",
        analysis.duration_sec,
        analysis.bpm,
        analysis.beats.len(),
        started.elapsed().as_millis()
    );
    if let Err(e) = cache.put_audio(id, &analysis) {
        log::warn!("falha ao gravar análise de áudio {id}: {e}");
    }
    Ok(analysis)
}
