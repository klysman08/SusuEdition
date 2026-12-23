//! Analisa arquivos de áudio como o app faz e imprime uma linha JSON por arquivo.
//! Usado por `scripts/bench/beat-eval.py`:
//! `cargo run --release --example analyze_audio -- musica.wav outra.mp3`

use std::fs::File;

use susuedition_lib::services::audio::{ANALYSIS_RATE, decode_to_analysis_with, peaks};
use susuedition_lib::services::beat;

fn main() {
    for path in std::env::args().skip(1) {
        let ext = path.rsplit('.').next().map(str::to_string);
        let started = std::time::Instant::now();
        let decoded = match decode_to_analysis_with(|| File::open(&path), ext.as_deref()) {
            Ok(d) => d,
            Err(e) => {
                eprintln!("{path}: {e}");
                continue;
            }
        };
        let decode_ms = started.elapsed().as_millis();
        let started = std::time::Instant::now();
        let analysis = beat::analyze(&decoded.samples, ANALYSIS_RATE);
        println!(
            "{}",
            serde_json::json!({
                "path": path,
                "durationSec": decoded.duration_sec(),
                "decodeMs": decode_ms,
                "beatMs": started.elapsed().as_millis(),
                "peaks": peaks(&decoded.samples, 4000),
                "bpm": analysis.bpm,
                "beatsPerBar": analysis.beats_per_bar,
                "beats": analysis.beats,
            })
        );
    }
}
