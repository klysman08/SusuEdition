//! Decodificação de áudio (Symphonia, 100% Rust — funciona igual no Android).
//!
//! Para análise não precisamos de qualidade de reprodução: o áudio é convertido para
//! **mono a 11.025 Hz** em streaming (filtro *sinc* janelado),
//! o que reduz a memória ~8× em relação ao PCM estéreo de 44,1 kHz.

use symphonia::core::codecs::CodecParameters;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::core::meta::MetadataOptions;

/// Taxa usada na análise (batidas e waveform).
pub const ANALYSIS_RATE: u32 = 11_025;

#[derive(Debug, thiserror::Error)]
pub enum AudioError {
    #[error("formato de áudio não suportado")]
    Unsupported,
    #[error("falha ao decodificar o áudio: {0}")]
    Decode(String),
}

impl From<SymError> for AudioError {
    fn from(e: SymError) -> Self {
        match e {
            SymError::Unsupported(_) => AudioError::Unsupported,
            other => AudioError::Decode(other.to_string()),
        }
    }
}

pub struct DecodedAudio {
    /// Mono, `ANALYSIS_RATE` Hz, amostras em [-1, 1].
    pub samples: Vec<f32>,
    pub source_rate: u32,
    pub channels: usize,
}

impl DecodedAudio {
    pub fn duration_sec(&self) -> f64 {
        self.samples.len() as f64 / ANALYSIS_RATE as f64
    }
}

/// Reamostrador por *sinc* janelado: corta o que passa da metade da taxa de saída antes de
/// reduzir. Uma média simples deixaria os agudos (chimbal) virarem ruído espalhado pela
/// faixa analisada, disfarçado de ataque de caixa.
struct Resampler {
    /// Amostras de entrada por amostra de saída.
    step: f64,
    /// Metade do filtro, em amostras de entrada.
    reach: f64,
    /// Filtro de 0 a `reach`, com `TABLE` pontos por amostra de entrada.
    table: Vec<f32>,
    /// Entrada recente; `start` é a posição absoluta de `buf[0]`.
    buf: Vec<f32>,
    start: usize,
    produced: usize,
}

const TABLE: usize = 256;
/// Metade do filtro em amostras de saída.
const FILTER_REACH: f64 = 8.0;

impl Resampler {
    fn new(from: u32, to: u32) -> Self {
        let step = from as f64 / to as f64;
        // Reduzindo, corta em 0,9 × Nyquist da saída; ampliando, no da entrada.
        let cutoff = 0.9 / step.max(1.0);
        let reach = FILTER_REACH * step.max(1.0);
        let table = (0..=(reach * TABLE as f64).ceil() as usize + 1)
            .map(|i| {
                let x = i as f64 / TABLE as f64;
                let sinc = if x < 1e-9 {
                    1.0
                } else {
                    (std::f64::consts::PI * cutoff * x).sin() / (std::f64::consts::PI * cutoff * x)
                };
                let window = 0.5 + 0.5 * (std::f64::consts::PI * (x / reach).min(1.0)).cos();
                (cutoff * sinc * window) as f32
            })
            .collect();
        Self {
            step,
            reach,
            table,
            buf: Vec::new(),
            start: 0,
            produced: 0,
        }
    }

    fn push(&mut self, input: impl Iterator<Item = f32>, out: &mut Vec<f32>) {
        self.buf.extend(input);
        self.drain(false, out);
    }

    /// Últimas amostras: o que falta depois do fim conta como silêncio.
    fn finish(&mut self, out: &mut Vec<f32>) {
        self.drain(true, out);
    }

    fn drain(&mut self, flush: bool, out: &mut Vec<f32>) {
        let end = self.start + self.buf.len();
        loop {
            let center = self.produced as f64 * self.step;
            let past_end = center + self.reach >= end as f64;
            if if flush {
                center >= end as f64
            } else {
                past_end
            } {
                break;
            }
            let first = ((center - self.reach).ceil().max(0.0) as usize).max(self.start);
            let last = ((center + self.reach).floor() as usize).min(end - 1);
            let sum: f32 = self.buf[first - self.start..=last - self.start]
                .iter()
                .enumerate()
                .map(|(k, v)| {
                    let x = ((first + k) as f64 - center).abs() * TABLE as f64;
                    v * self.table[x as usize]
                })
                .sum();
            out.push(sum);
            self.produced += 1;
        }
        // Descarta de tempos em tempos o que nenhuma saída futura usa.
        let keep = (self.produced as f64 * self.step - self.reach).max(0.0) as usize;
        if keep > self.start + (1 << 16) {
            self.buf.drain(..(keep - self.start).min(self.buf.len()));
            self.start = keep;
        }
    }
}

/// Decodifica a faixa de áudio principal para mono em `ANALYSIS_RATE`.
pub fn decode_to_analysis<S: MediaSource + 'static>(
    source: S,
    hint_ext: Option<&str>,
) -> Result<DecodedAudio, AudioError> {
    decode_stream(
        MediaSourceStream::new(Box::new(source), Default::default()),
        hint_ext,
    )
}

/// Como `decode_to_analysis`, mas reabre a fonte para tentar de novo sem a dica de
/// extensão quando ela atrapalha (arquivo renomeado, MIME genérico).
pub fn decode_to_analysis_with<S: MediaSource + 'static>(
    open: impl Fn() -> std::io::Result<S>,
    hint_ext: Option<&str>,
) -> Result<DecodedAudio, AudioError> {
    let first = decode_to_analysis(
        open().map_err(|e| AudioError::Decode(e.to_string()))?,
        hint_ext,
    );
    let mut decoded = match first {
        Err(AudioError::Unsupported) if hint_ext.is_some() => {
            decode_to_analysis(open().map_err(|e| AudioError::Decode(e.to_string()))?, None)
        }
        other => other,
    }?;
    // O player pula o silêncio que o codificador AAC põe no começo; o Symphonia não.
    // Sem descontar, todas as batidas ficariam 23 a 48 ms atrasadas.
    if let Some(delay) = open().ok().and_then(|mut s| mp4_start_delay(&mut s)) {
        let skip = ((delay * ANALYSIS_RATE as f64).round() as usize).min(decoded.samples.len());
        decoded.samples.drain(..skip);
    }
    Ok(decoded)
}

/// Maior `moov` lido para procurar a lista de edição (os normais têm até alguns MB).
const MAX_MOOV: u64 = 64 << 20;

/// Caixas de um trecho de MP4: `(tipo, conteúdo)`.
fn mp4_boxes(data: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    let mut rest = data;
    std::iter::from_fn(move || {
        let size = u32::from_be_bytes(rest.get(..4)?.try_into().ok()?) as usize;
        let size = if size == 0 { rest.len() } else { size };
        let kind = rest.get(4..8)?;
        let body = rest.get(8..size)?;
        rest = &rest[size..];
        Some((kind, body))
    })
}

/// Início da trilha de áudio de um MP4/M4A segundo a lista de edição, em segundos.
fn mp4_start_delay<S: std::io::Read + std::io::Seek>(source: &mut S) -> Option<f64> {
    use std::io::{Read, SeekFrom};
    let mut pos = 0u64;
    let mut head = [0u8; 16];
    let moov = loop {
        source.seek(SeekFrom::Start(pos)).ok()?;
        source.read_exact(&mut head[..8]).ok()?;
        if pos == 0 && &head[4..8] != b"ftyp" {
            return None;
        }
        let mut size = u32::from_be_bytes(head[..4].try_into().ok()?) as u64;
        let mut header = 8;
        if size == 1 {
            source.read_exact(&mut head[8..]).ok()?;
            size = u64::from_be_bytes(head[8..].try_into().ok()?);
            header = 16;
        }
        if &head[4..8] == b"moov" {
            let mut data = Vec::new();
            let len = size.checked_sub(header).filter(|n| *n <= MAX_MOOV)?;
            Read::take(&mut *source, len).read_to_end(&mut data).ok()?;
            break data;
        }
        if size < header {
            return None;
        }
        pos = pos.checked_add(size)?;
    };

    let find = |data: &[u8], kind: &[u8]| -> Option<Vec<u8>> {
        mp4_boxes(data)
            .find(|(k, _)| *k == kind)
            .map(|(_, body)| body.to_vec())
    };
    let be32 = |b: &[u8], at: usize| -> Option<u32> {
        Some(u32::from_be_bytes(b.get(at..at + 4)?.try_into().ok()?))
    };
    let be64 = |b: &[u8], at: usize| -> Option<u64> {
        Some(u64::from_be_bytes(b.get(at..at + 8)?.try_into().ok()?))
    };
    mp4_boxes(&moov)
        .filter(|(kind, _)| *kind == b"trak")
        .find_map(|(_, trak)| {
            let mdia = find(trak, b"mdia")?;
            if find(&mdia, b"hdlr")?.get(8..12)? != b"soun" {
                return None;
            }
            let mdhd = find(&mdia, b"mdhd")?;
            let timescale = be32(&mdhd, if mdhd.first()? == &1 { 20 } else { 12 })?;
            let elst = find(&find(trak, b"edts")?, b"elst")?;
            // Primeira edição: duração e, em seguida, o ponto da mídia onde ela começa.
            let start = if elst.first()? == &1 {
                be64(&elst, 16)? as i64
            } else {
                be32(&elst, 12)? as i32 as i64
            };
            (start > 0 && timescale > 0).then(|| start as f64 / timescale as f64)
        })
        .filter(|delay| *delay < 1.0)
}

fn decode_stream(
    mss: MediaSourceStream,
    hint_ext: Option<&str>,
) -> Result<DecodedAudio, AudioError> {
    let mut hint = Hint::new();
    if let Some(ext) = hint_ext {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe().probe(
        &hint,
        mss,
        FormatOptions::default(),
        MetadataOptions::default(),
    )?;

    let track = format
        .default_track(TrackType::Audio)
        .ok_or(AudioError::Unsupported)?;
    let track_id = track.id;
    let Some(CodecParameters::Audio(params)) = track.codec_params.clone() else {
        return Err(AudioError::Unsupported);
    };
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(&params, &AudioDecoderOptions::default())?;

    let mut out = Vec::new();
    let mut interleaved: Vec<f32> = Vec::new();
    let mut resampler: Option<Resampler> = None;
    let mut source_rate = params.sample_rate.unwrap_or(0);
    let mut channels = 1usize;

    loop {
        let packet = match format.next_packet() {
            Ok(Some(p)) => p,
            Ok(None) => break,
            Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(SymError::ResetRequired) => break,
            Err(e) => return Err(e.into()),
        };
        if packet.track_id != track_id {
            continue;
        }
        let buf = match decoder.decode(&packet) {
            Ok(b) => b,
            // Pacotes corrompidos são ignorados (comum em MP3 com lixo no início).
            Err(SymError::DecodeError(_)) => continue,
            Err(e) => return Err(e.into()),
        };
        let spec = buf.spec();
        channels = spec.channels().count().max(1);
        if resampler.is_none() {
            source_rate = spec.rate();
            resampler = Some(Resampler::new(source_rate, ANALYSIS_RATE));
            out.reserve(params.sample_rate.map_or(0, |_| 1 << 20));
        }
        interleaved.clear();
        buf.copy_to_vec_interleaved(&mut interleaved);
        let rs = resampler.as_mut().expect("inicializado acima");
        let inv = 1.0 / channels as f32;
        let mono = interleaved
            .chunks_exact(channels)
            .map(|frame| frame.iter().sum::<f32>() * inv);
        rs.push(mono, &mut out);
    }

    if let Some(rs) = resampler.as_mut() {
        rs.finish(&mut out);
    }
    if out.is_empty() {
        return Err(AudioError::Decode("nenhuma amostra decodificada".into()));
    }
    Ok(DecodedAudio {
        samples: out,
        source_rate,
        channels,
    })
}

/// Picos normalizados (0..1) em `buckets` faixas — desenho da waveform.
pub fn peaks(samples: &[f32], buckets: usize) -> Vec<f32> {
    if samples.is_empty() || buckets == 0 {
        return Vec::new();
    }
    let n = buckets.min(samples.len());
    let mut out: Vec<f32> = (0..n)
        .map(|i| {
            let a = i * samples.len() / n;
            let b = ((i + 1) * samples.len() / n).max(a + 1);
            samples[a..b].iter().fold(0.0f32, |m, x| m.max(x.abs()))
        })
        .collect();
    let max = out.iter().cloned().fold(0.0f32, f32::max);
    if max > 0.0 {
        for p in &mut out {
            *p = (*p / max * 1000.0).round() / 1000.0;
        }
    }
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Cursor;

    /// WAV PCM 16-bit em memória.
    pub fn wav(samples: &[f32], rate: u32, channels: u16) -> Vec<u8> {
        let data_len = (samples.len() * 2) as u32;
        let mut v = Vec::with_capacity(44 + data_len as usize);
        v.extend_from_slice(b"RIFF");
        v.extend_from_slice(&(36 + data_len).to_le_bytes());
        v.extend_from_slice(b"WAVEfmt ");
        v.extend_from_slice(&16u32.to_le_bytes());
        v.extend_from_slice(&1u16.to_le_bytes());
        v.extend_from_slice(&channels.to_le_bytes());
        v.extend_from_slice(&rate.to_le_bytes());
        v.extend_from_slice(&(rate * channels as u32 * 2).to_le_bytes());
        v.extend_from_slice(&(channels * 2).to_le_bytes());
        v.extend_from_slice(&16u16.to_le_bytes());
        v.extend_from_slice(b"data");
        v.extend_from_slice(&data_len.to_le_bytes());
        for s in samples {
            v.extend_from_slice(&((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
        }
        v
    }

    #[test]
    fn decodes_stereo_wav_to_mono_analysis_rate() {
        let rate = 44_100;
        let secs = 2.0;
        let frames = (rate as f64 * secs) as usize;
        let mut inter = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let s = (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5;
            inter.push(s);
            inter.push(s);
        }
        let decoded = decode_to_analysis(Cursor::new(wav(&inter, rate, 2)), Some("wav")).unwrap();
        assert_eq!(decoded.source_rate, rate);
        assert_eq!(decoded.channels, 2);
        assert!(
            (decoded.duration_sec() - secs).abs() < 0.01,
            "duração {}",
            decoded.duration_sec()
        );
    }

    /// Volume (RMS) de um tom de `hz` depois de reduzido para a taxa de análise.
    fn tone_level(rate: u32, hz: f64) -> f32 {
        let samples: Vec<f32> = (0..rate)
            .map(|i| (i as f64 * hz * std::f64::consts::TAU / rate as f64).sin() as f32 * 0.5)
            .collect();
        let out = decode_to_analysis(Cursor::new(wav(&samples, rate, 1)), Some("wav"))
            .unwrap()
            .samples;
        (out.iter().map(|v| v * v).sum::<f32>() / out.len() as f32).sqrt()
    }

    #[test]
    fn resampling_keeps_the_band_and_drops_what_would_alias() {
        for rate in [44_100, 48_000] {
            let kept = tone_level(rate, 1_000.0);
            assert!((kept - 0.3535).abs() < 0.01, "1 kHz a {rate}: {kept}");
            let dropped = tone_level(rate, 9_000.0);
            assert!(dropped < 0.004, "9 kHz a {rate}: {dropped}");
        }
    }

    #[test]
    fn retries_without_a_misleading_hint() {
        let rate = 22_050;
        let samples: Vec<f32> = (0..rate).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        let bytes = wav(&samples, rate, 1);
        // Um WAV com a dica "mp3" (arquivo renomeado) ainda é lido.
        let decoded =
            decode_to_analysis_with(|| Ok(Cursor::new(bytes.clone())), Some("mp3")).unwrap();
        assert!((decoded.duration_sec() - 1.0).abs() < 0.01);
    }

    #[test]
    fn reads_the_start_delay_of_an_m4a() {
        let boxed = |kind: &[u8; 4], body: &[u8]| -> Vec<u8> {
            let mut v = ((body.len() + 8) as u32).to_be_bytes().to_vec();
            v.extend_from_slice(kind);
            v.extend_from_slice(body);
            v
        };
        let track = |handler: &[u8; 4], start: i32| {
            let mut hdlr = vec![0u8; 8];
            hdlr.extend_from_slice(handler);
            hdlr.extend_from_slice(&[0; 13]);
            let mut mdhd = vec![0u8; 12];
            mdhd.extend_from_slice(&44_100u32.to_be_bytes());
            mdhd.extend_from_slice(&[0; 8]);
            let mut elst = vec![0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0];
            elst.extend_from_slice(&start.to_be_bytes());
            elst.extend_from_slice(&[0, 1, 0, 0]);
            let mdia = [boxed(b"mdhd", &mdhd), boxed(b"hdlr", &hdlr)].concat();
            boxed(
                b"trak",
                &[
                    boxed(b"edts", &boxed(b"elst", &elst)),
                    boxed(b"mdia", &mdia),
                ]
                .concat(),
            )
        };
        let file = |start: i32| {
            [
                boxed(b"ftyp", b"M4A "),
                boxed(b"mdat", &[9; 40]),
                boxed(
                    b"moov",
                    &[track(b"vide", 9_000), track(b"soun", start)].concat(),
                ),
            ]
            .concat()
        };
        let delay = mp4_start_delay(&mut Cursor::new(file(2_112))).unwrap();
        assert!((delay - 2_112.0 / 44_100.0).abs() < 1e-9);
        // Começo normal, edição vazia e outros formatos: nada a descontar.
        assert_eq!(mp4_start_delay(&mut Cursor::new(file(0))), None);
        assert_eq!(mp4_start_delay(&mut Cursor::new(file(-1))), None);
        assert_eq!(
            mp4_start_delay(&mut Cursor::new(b"RIFF1234".to_vec())),
            None
        );
    }

    #[test]
    fn rejects_garbage() {
        assert!(decode_to_analysis(Cursor::new(vec![7u8; 4096]), None).is_err());
    }

    #[test]
    fn peaks_are_normalized() {
        let s: Vec<f32> = (0..1000)
            .map(|i| if i < 500 { 0.25 } else { -0.5 })
            .collect();
        let p = peaks(&s, 4);
        assert_eq!(p, vec![0.5, 0.5, 1.0, 1.0]);
    }
}
