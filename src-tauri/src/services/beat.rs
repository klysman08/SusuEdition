//! Mapa rítmico da música: andamento, batidas, compassos, energia e mudanças de seção.
//!
//! 1. **Ataques** por *spectral flux* em faixas logarítmicas (STFT 1024 / hop 128 a
//!    11.025 Hz ≈ 86 quadros/s), separados em graves (bumbo, baixo), médios (caixa, voz) e
//!    agudos (chimbal). Cada grupo é normalizado sozinho: sem isso o chimbal, que ocupa
//!    muito mais faixas, esconderia o bumbo.
//! 2. **Andamento** por autocorrelação conferida em 1, 2 e 4 batidas: padrões sincopados
//!    (reggaeton, baião) repetem no compasso, não em ¾ de batida.
//! 3. **Batidas** por programação dinâmica (Ellis, 2007).
//! 4. **Compasso** (3 ou 4 tempos) por Viterbi: o tempo 1 é onde caem o bumbo, a troca de
//!    acorde e as entradas de seção; a caixa costuma marcar os tempos 2 e 4.
//! 5. **Seções** (refrão, drop, pausa) por mudança de timbre e volume entre os trechos
//!    antes e depois de cada batida; **energia** pelo volume e preenchimento do espectro.

use std::sync::Arc;

use rustfft::num_complex::Complex32;
use rustfft::{Fft, FftPlanner};
use serde::{Deserialize, Serialize};

const WIN: usize = 1024;
const HOP: usize = 128;
const BANDS: usize = 24;
const BAND_MIN_HZ: f64 = 35.0;
const BAND_MAX_HZ: f64 = 5_200.0;
/// Limites dos grupos de faixas (centro da faixa).
const LOW_HZ: f64 = 170.0;
const HIGH_HZ: f64 = 2_500.0;
/// O fluxo compara com 2 quadros atrás: ataques reais crescem por ~20 ms.
const FLUX_LAG: usize = 2;
const FLUX_GAIN: f32 = 12.0;

const MIN_BPM: f64 = 60.0;
const MAX_BPM: f64 = 190.0;
const PRIOR_BPM: f64 = 118.0;
/// Largura da prioridade de tempo, em oitavas.
const PRIOR_OCTAVES: f64 = 0.8;
/// Quanto a DP penaliza intervalos diferentes do período (librosa usa 100).
const TIGHTNESS: f64 = 100.0;

/// Janela longa para as notas (chroma): resolve semitons a partir de ~100 Hz.
const CHROMA_WIN: usize = 4096;
const CHROMA_HOP: usize = 1024;
/// Penalidade para o compasso "pular" de fase no meio da música.
const BAR_JUMP: f64 = 9.0;
/// Vantagem média que o contratempo precisa ter para virar a batida.
const PHASE_MARGIN: f64 = 0.5;
/// Batidas comparadas de cada lado para achar uma mudança de seção.
const SECTION_BEATS: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beat {
    pub time_sec: f64,
    /// Força relativa 0..1 (ataques fortes ≈ 1).
    pub strength: f32,
    /// Intensidade da música neste ponto, 0..1.
    pub energy: f32,
    /// Tempo do compasso: 0 = tempo 1.
    pub position: u8,
    /// Mudança de seção 0..1 (refrão, drop, pausa).
    pub boundary: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BeatAnalysis {
    pub bpm: Option<f64>,
    /// Tempos por compasso (3 ou 4).
    pub beats_per_bar: u8,
    pub beats: Vec<Beat>,
}

impl BeatAnalysis {
    fn none() -> Self {
        Self {
            bpm: None,
            beats_per_bar: 4,
            beats: Vec::new(),
        }
    }
}

fn hann(n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / n as f32).cos())
        .collect()
}

/// Módulo do espectro de cada quadro, entregue a `visit(quadro, módulos)`.
fn stft(samples: &[f32], win: usize, hop: usize, mut visit: impl FnMut(usize, &[f32])) -> usize {
    if samples.len() < win {
        return 0;
    }
    let frames = (samples.len() - win) / hop + 1;
    let fft: Arc<dyn Fft<f32>> = FftPlanner::new().plan_fft_forward(win);
    let window = hann(win);
    let norm = 2.0 / win as f32;
    let mut buf = vec![Complex32::new(0.0, 0.0); win];
    let mut scratch = vec![Complex32::new(0.0, 0.0); fft.get_inplace_scratch_len()];
    let mut mags = vec![0.0f32; win / 2 + 1];
    for f in 0..frames {
        let start = f * hop;
        for (i, c) in buf.iter_mut().enumerate() {
            *c = Complex32::new(samples[start + i] * window[i], 0.0);
        }
        fft.process_with_scratch(&mut buf, &mut scratch);
        for (m, c) in mags.iter_mut().zip(&buf) {
            *m = c.norm() * norm;
        }
        visit(f, &mags);
    }
    frames
}

/// Filtros triangulares em escala logarítmica: `(primeiro bin, pesos)`, e o centro em Hz.
fn band_filters(rate: f64) -> Vec<(usize, Vec<f32>, f64)> {
    let bin_hz = rate / WIN as f64;
    let edge = |i: usize| {
        BAND_MIN_HZ * (BAND_MAX_HZ / BAND_MIN_HZ).powf(i as f64 / (BANDS + 1) as f64) / bin_hz
    };
    (0..BANDS)
        .map(|b| {
            let (lo, mid, hi) = (edge(b), edge(b + 1), edge(b + 2));
            let first = lo.floor() as usize;
            let last = (hi.ceil() as usize).min(WIN / 2);
            let mut weights: Vec<f32> = (first..=last)
                .map(|k| {
                    let k = k as f64;
                    let up = (k - lo) / (mid - lo).max(1.0);
                    let down = (hi - k) / (hi - mid).max(1.0);
                    up.min(down).clamp(0.0, 1.0) as f32
                })
                .collect();
            // Nos graves uma faixa pode ser mais estreita que um bin: pega o mais próximo.
            if weights.iter().sum::<f32>() < 0.5 {
                let near = (mid.round() as usize).clamp(first, last) - first;
                weights[near] = 1.0;
            }
            (first, weights, mid * bin_hz)
        })
        .collect()
}

struct Features {
    fps: f64,
    /// Energia log-comprimida, `BANDS` valores por quadro.
    bands: Vec<f32>,
    /// Ataques normalizados por grupo.
    low: Vec<f32>,
    rest: Vec<f32>,
    /// Ataques combinados (desvio padrão 1).
    onset: Vec<f32>,
}

/// Remove a tendência local (média móvel) e devolve o resultado e o desvio padrão.
fn detrend(env: &[f32], fps: f64) -> (Vec<f32>, f64) {
    let half = ((fps * 0.25).round() as usize).max(1);
    let mut prefix = vec![0.0f64; env.len() + 1];
    for (i, v) in env.iter().enumerate() {
        prefix[i + 1] = prefix[i] + *v as f64;
    }
    let out: Vec<f32> = (0..env.len())
        .map(|i| {
            let a = i.saturating_sub(half);
            let b = (i + half + 1).min(env.len());
            let mean = (prefix[b] - prefix[a]) / (b - a) as f64;
            (env[i] as f64 - mean).max(0.0) as f32
        })
        .collect();
    let std = std_dev(&out);
    (out, std)
}

fn std_dev(v: &[f32]) -> f64 {
    let n = v.len().max(1) as f64;
    let mean = v.iter().map(|x| *x as f64).sum::<f64>() / n;
    (v.iter().map(|x| (*x as f64 - mean).powi(2)).sum::<f64>() / n).sqrt()
}

fn features(samples: &[f32], rate: u32) -> Option<Features> {
    let fps = rate as f64 / HOP as f64;
    let filters = band_filters(rate as f64);
    let mut bands: Vec<f32> = Vec::new();
    // Fluxo por grupo: graves, médios e agudos.
    let mut flux: [Vec<f32>; 3] = Default::default();
    let group = |hz: f64| {
        if hz < LOW_HZ {
            0
        } else if hz < HIGH_HZ {
            1
        } else {
            2
        }
    };
    let mut attacks = [0.0f32; FLUX_LAG * BANDS];
    let mut sizes = [0.0f32; 3];
    for (_, _, hz) in &filters {
        sizes[group(*hz)] += 1.0;
    }
    let frames = stft(samples, WIN, HOP, |f, mags| {
        let mut sums = [0.0f32; 3];
        for (b, (first, weights, hz)) in filters.iter().enumerate() {
            let energy: f32 = weights
                .iter()
                .zip(&mags[*first..])
                .map(|(w, m)| w * m)
                .sum();
            bands.push((1.0 + 100.0 * energy).ln());
            // Pouca compressão no ataque: um bumbo vale mais que a entrada suave do baixo.
            let attack = (1.0 + FLUX_GAIN * energy).ln();
            if f >= FLUX_LAG {
                sums[group(*hz)] += (attack - attacks[(f % FLUX_LAG) * BANDS + b]).max(0.0);
            }
            attacks[(f % FLUX_LAG) * BANDS + b] = attack;
        }
        for g in 0..3 {
            flux[g].push(sums[g] / sizes[g]);
        }
    });
    if frames < 8 {
        return None;
    }

    let detrended = flux.map(|env| detrend(&env, fps));
    let loudest = detrended.iter().map(|d| d.1).fold(0.0, f64::max);
    if !loudest.is_finite() || loudest < 1e-5 {
        return None;
    }
    // Grupo quase mudo (sem grave, por exemplo) não vira ruído amplificado.
    let scaled = |g: usize, weight: f64| -> Vec<f32> {
        let (env, std) = &detrended[g];
        let presence = (std / loudest * 3.0).min(1.0);
        let k = if *std > 1e-9 {
            weight * presence / std
        } else {
            0.0
        };
        env.iter().map(|v| (*v as f64 * k) as f32).collect()
    };
    let low = scaled(0, 1.0);
    let mid = scaled(1, 1.0);
    let high = scaled(2, 1.0);
    let rest: Vec<f32> = mid.iter().zip(&high).map(|(m, h)| m + 0.5 * h).collect();
    let mut onset: Vec<f32> = (0..frames)
        .map(|i| 1.2 * low[i] + 0.9 * mid[i] + 0.5 * high[i])
        .collect();
    let std = std_dev(&onset) as f32;
    if std < 1e-6 {
        return None;
    }
    onset.iter_mut().for_each(|v| *v /= std);
    Some(Features {
        fps,
        bands,
        low,
        rest,
        onset,
    })
}

/// Período da batida (em quadros, fracionário).
fn estimate_period(onset: &[f32], fps: f64) -> Option<f64> {
    // Suaviza (±2 quadros): ataques estreitos perderiam correlação com períodos fracionários.
    let kernel = [0.1f32, 0.23, 0.34, 0.23, 0.1];
    let n = onset.len();
    let o: Vec<f32> = (0..n)
        .map(|i| {
            kernel
                .iter()
                .enumerate()
                .filter_map(|(k, w)| {
                    (i + k)
                        .checked_sub(2)
                        .and_then(|j| onset.get(j))
                        .map(|v| v * w)
                })
                .sum()
        })
        .collect();
    let mean = o.iter().sum::<f32>() / n as f32;
    let o: Vec<f32> = o.iter().map(|v| v - mean).collect();

    let longest = (fps * 60.0 / MIN_BPM).ceil() as usize;
    if n <= longest * 2 {
        return None;
    }
    let lags = (longest * 4 + 8).min(n / 2);
    let zero = o.iter().map(|v| (v * v) as f64).sum::<f64>() / n as f64;
    let corr: Vec<f64> = (0..lags)
        .map(|lag| {
            let r = o[..n - lag]
                .iter()
                .zip(&o[lag..])
                .map(|(a, b)| a * b)
                .sum::<f32>() as f64;
            r / (n - lag) as f64 / zero.max(1e-12)
        })
        .collect();
    // Maior correlação perto de `lag` (a folga cresce com o múltiplo: o andamento oscila).
    let near = |lag: f64, slack: f64| -> Option<f64> {
        let a = (lag - slack).round().max(1.0) as usize;
        let b = (lag + slack).round() as usize;
        (b < corr.len()).then(|| corr[a..=b].iter().cloned().fold(f64::MIN, f64::max))
    };

    let mut best: Option<(f64, f64)> = None;
    let mut period = fps * 60.0 / MAX_BPM;
    while period <= longest as f64 {
        let comb = |parts: &[(f64, f64)]| {
            let (mut sum, mut weight) = (0.0, 0.0);
            for (k, w) in parts {
                if let Some(r) = near(period * k, 0.5 * k) {
                    sum += w * r;
                    weight += w;
                }
            }
            sum / weight.max(1e-9)
        };
        let four = comb(&[(1.0, 1.0), (2.0, 1.0), (4.0, 1.0), (0.5, 0.25)]);
        // Compasso de 3: aqui a própria batida precisa aparecer, senão qualquer terço de
        // compasso serviria.
        let three = comb(&[(1.0, 2.0), (2.0, 1.0), (3.0, 1.0), (6.0, 1.0), (0.5, 0.25)]);
        let bpm = fps * 60.0 / period;
        let prior = (-0.5 * ((bpm / PRIOR_BPM).log2() / PRIOR_OCTAVES).powi(2)).exp();
        let score = four.max(three) * prior;
        if best.is_none_or(|(s, _)| score > s) {
            best = Some((score, period));
        }
        period += 0.25;
    }
    let (score, period) = best?;
    if score <= 0.0 {
        return None;
    }
    // Refino: o pico de 4 batidas dá o período com 4× mais resolução.
    for k in [4.0, 2.0, 1.0] {
        let center = period * k;
        let a = (center - k).round().max(1.0) as usize;
        let b = (center + k).round() as usize;
        if b + 1 >= corr.len() {
            continue;
        }
        let peak = (a..=b).max_by(|x, y| corr[*x].total_cmp(&corr[*y]))?;
        let (y0, y1, y2) = (corr[peak - 1], corr[peak], corr[peak + 1]);
        let d = y0 - 2.0 * y1 + y2;
        let shift = if d.abs() > 1e-12 {
            (0.5 * (y0 - y2) / d).clamp(-0.5, 0.5)
        } else {
            0.0
        };
        return Some((peak as f64 + shift) / k);
    }
    Some(period)
}

/// Programação dinâmica de Ellis: devolve os quadros das batidas.
fn track_beats(o: &[f32], period: f64) -> Vec<usize> {
    let n = o.len();
    let mut cum = vec![0.0f64; n];
    let mut back: Vec<Option<usize>> = vec![None; n];
    let lo_off = (2.0 * period).round() as usize;
    let hi_off = (period / 2.0).round().max(1.0) as usize;
    let penalty: Vec<f64> = (0..=lo_off)
        .map(|d| TIGHTNESS * (d.max(1) as f64 / period).ln().powi(2))
        .collect();

    for t in 0..n {
        let local = o[t] as f64;
        if t < hi_off {
            cum[t] = local;
            continue;
        }
        let lo = t.saturating_sub(lo_off);
        let hi = t - hi_off;
        let mut best = f64::NEG_INFINITY;
        let mut arg = None;
        for (tau, prev) in cum.iter().enumerate().take(hi + 1).skip(lo) {
            let v = prev - penalty[t - tau];
            if v > best {
                best = v;
                arg = Some(tau);
            }
        }
        cum[t] = local + best.max(0.0);
        back[t] = arg.filter(|_| best > 0.0);
    }

    // A última batida é o melhor ponto no último período.
    let tail = n.saturating_sub(period.ceil() as usize);
    let Some(mut t) = (tail..n).max_by(|a, b| cum[*a].total_cmp(&cum[*b])) else {
        return Vec::new();
    };
    let mut beats = vec![t];
    while let Some(prev) = back[t] {
        beats.push(prev);
        t = prev;
    }
    beats.reverse();
    beats
}

/// Maior valor em `v[frame ± 2]`.
fn peak_at(v: &[f32], frame: usize) -> f32 {
    v[frame.saturating_sub(2)..(frame + 3).min(v.len())]
        .iter()
        .cloned()
        .fold(0.0, f32::max)
}

/// Instante do ataque com precisão menor que um quadro.
fn refine(o: &[f32], frame: usize) -> f64 {
    let a = frame.saturating_sub(1).max(1);
    let b = (frame + 1).min(o.len().saturating_sub(2));
    if a > b {
        return frame as f64;
    }
    let peak = (a..=b)
        .max_by(|x, y| o[*x].total_cmp(&o[*y]))
        .unwrap_or(frame);
    let (y0, y1, y2) = (o[peak - 1] as f64, o[peak] as f64, o[peak + 1] as f64);
    let d = y0 - 2.0 * y1 + y2;
    // Sem um pico claro, a batida fica onde a regularidade a colocou.
    if y1 < 0.3 || y1 < y0 || y1 < y2 || d.abs() < 1e-9 {
        return frame as f64;
    }
    peak as f64 + (0.5 * (y0 - y2) / d).clamp(-0.5, 0.5)
}

/// Padroniza (média 0, desvio 1), limitando valores extremos.
fn zscore(v: &[f64]) -> Vec<f64> {
    let n = v.len().max(1) as f64;
    let mean = v.iter().sum::<f64>() / n;
    let std = (v.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / n).sqrt();
    if std < 1e-9 {
        return vec![0.0; v.len()];
    }
    v.iter()
        .map(|x| ((x - mean) / std).clamp(-2.0, 2.5))
        .collect()
}

/// Média de cada coluna nas linhas `from..to` de uma matriz de `dim` colunas.
fn mean_rows(m: &[f32], dim: usize, from: usize, to: usize) -> Vec<f64> {
    let mut out = vec![0.0f64; dim];
    let to = to.min(m.len() / dim);
    if from >= to {
        return out;
    }
    for row in m[from * dim..to * dim].chunks_exact(dim) {
        for (o, v) in out.iter_mut().zip(row) {
            *o += *v as f64;
        }
    }
    out.iter_mut().for_each(|v| *v /= (to - from) as f64);
    out
}

/// Perfil de notas (12 classes) por quadro de `CHROMA_HOP`.
fn chroma(samples: &[f32], rate: f64) -> Vec<f32> {
    let bin_hz = rate / CHROMA_WIN as f64;
    let classes: Vec<Option<usize>> = (0..=CHROMA_WIN / 2)
        .map(|k| {
            let hz = k as f64 * bin_hz;
            (90.0..2_000.0)
                .contains(&hz)
                .then(|| (69.0 + 12.0 * (hz / 440.0).log2()).round().rem_euclid(12.0) as usize)
        })
        .collect();
    let mut out = Vec::new();
    stft(samples, CHROMA_WIN, CHROMA_HOP, |_, mags| {
        let mut row = [0.0f32; 12];
        for (class, m) in classes.iter().zip(mags) {
            if let Some(c) = class {
                row[*c] += (1.0 + 100.0 * m).ln();
            }
        }
        // Tira o fundo comum às notas: sobra o que distingue um acorde do outro.
        let floor = row.iter().cloned().fold(f32::MAX, f32::min);
        out.extend(row.iter().map(|v| v - floor));
    });
    out
}

fn cosine_distance(a: &[f64], b: &[f64]) -> f64 {
    let dot: f64 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let na = a.iter().map(|x| x * x).sum::<f64>().sqrt();
    let nb = b.iter().map(|x| x * x).sum::<f64>().sqrt();
    if na < 1e-6 || nb < 1e-6 {
        return 0.0;
    }
    1.0 - dot / (na * nb)
}

/// Quanto a harmonia muda em cada batida (acorde das 2 batidas antes × 2 depois).
fn harmonic_change(samples: &[f32], rate: f64, times: &[f64], period_sec: f64) -> Vec<f64> {
    let notes = chroma(samples, rate);
    let row = |t: f64| {
        let center = (t * rate - CHROMA_WIN as f64 / 2.0) / CHROMA_HOP as f64;
        center.round().max(0.0) as usize
    };
    times
        .iter()
        .map(|&t| {
            // Folga de meia janela: o quadro não pode misturar os dois lados da batida.
            let gap = (0.3 * CHROMA_WIN as f64 / rate).min(period_sec * 0.4);
            let span = 2.0 * period_sec;
            let before = mean_rows(&notes, 12, row(t - span), row(t - gap) + 1);
            let after = mean_rows(&notes, 12, row(t + gap), row(t + span) + 1);
            cosine_distance(&before, &after)
        })
        .collect()
}

/// Confere se as batidas não ficaram no contratempo (chimbal do house, caixa quando o
/// andamento detectado é a metade). Compara o bumbo e a troca de acorde nas batidas e no
/// meio do caminho entre elas; se o meio ganha em algum trecho, devolve os ataques
/// reforçados na fase certa, para rastrear as batidas de novo.
fn settle_phase(
    samples: &[f32],
    rate: u32,
    f: &Features,
    frames: &[usize],
    period: f64,
) -> Option<Vec<f32>> {
    let n = frames.len();
    let half = period / 2.0;
    // Pares e ímpares alternados: batida, meio, batida, meio…
    let points: Vec<usize> = (0..2 * n)
        .map(|k| {
            let base = frames[k / 2];
            match (k % 2, frames.get(k / 2 + 1)) {
                (0, _) => base,
                (_, Some(next)) => (base + next) / 2,
                (_, None) => base + half.round() as usize,
            }
        })
        .filter(|t| *t < f.onset.len())
        .collect();
    let times: Vec<f64> = points
        .iter()
        .map(|&t| (t * HOP + WIN / 2) as f64 / rate as f64)
        .collect();
    let low = zscore(
        &points
            .iter()
            .map(|&t| peak_at(&f.low, t) as f64)
            .collect::<Vec<_>>(),
    );
    let harmony = zscore(&harmonic_change(
        samples,
        rate as f64,
        &times,
        period / f.fps,
    ));
    let evidence: Vec<f64> = low.iter().zip(&harmony).map(|(l, h)| l + 0.8 * h).collect();
    // O meio só conta pelo que passa da folga: baixo em colcheias empata os dois lados.
    // Viterbi com duas fases; trocar custa caro, então só um trecho longo convence.
    let mut score = [0.0f64; 2];
    let mut from: Vec<[u8; 2]> = Vec::with_capacity(n);
    for pair in evidence.chunks(2) {
        let gain = [pair[0] + PHASE_MARGIN, pair.get(1).copied().unwrap_or(0.0)];
        let mut next = [0.0; 2];
        let mut row = [0u8; 2];
        for p in 0..2 {
            let other = score[1 - p] - BAR_JUMP;
            row[p] = if score[p] >= other { p } else { 1 - p } as u8;
            next[p] = score[p].max(other) + gain[p];
        }
        from.push(row);
        score = next;
    }
    let mut p = usize::from(score[1] > score[0] + 1.0);
    let mut phases = vec![0usize; from.len()];
    for i in (0..from.len()).rev() {
        phases[i] = p;
        p = from[i][p] as usize;
    }
    if phases.iter().all(|p| *p == 0) {
        return None;
    }
    let mut guided: Vec<f32> = f.onset.iter().map(|v| v * 0.4).collect();
    for (i, phase) in phases.iter().enumerate() {
        if let Some(&t) = points.get(2 * i + phase) {
            let end = (t + 3).min(guided.len());
            for (k, g) in guided
                .iter_mut()
                .enumerate()
                .take(end)
                .skip(t.saturating_sub(2))
            {
                *g = f.onset[k] + 0.6;
            }
        }
    }
    Some(guided)
}

/// Fase do compasso de cada batida (0 = tempo 1) e o placar médio, para `per_bar` tempos.
fn track_bars(
    low: &[f64],
    back: &[f64],
    harmony: &[f64],
    change: &[f64],
    per_bar: usize,
) -> (Vec<u8>, f64) {
    let n = low.len();
    let observe = |i: usize, pos: usize| -> f64 {
        let first = low[i] + 1.3 * harmony[i] + 0.9 * change[i] - 0.7 * back[i];
        match (per_bar, pos) {
            (_, 0) => first,
            // O tempo 3 também leva bumbo, mas raramente a troca de acorde.
            (4, 2) => 0.4 * low[i] - 0.4 * harmony[i] - 0.5 * back[i],
            (4, _) => 0.7 * back[i] - 0.6 * low[i] - 0.4 * harmony[i],
            _ => 0.3 * back[i] - 0.5 * low[i] - 0.5 * harmony[i],
        }
    };
    let mut score: Vec<f64> = (0..per_bar).map(|p| observe(0, p)).collect();
    let mut from: Vec<Vec<u8>> = Vec::with_capacity(n);
    for i in 1..n {
        let (jump, top) = score
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(p, s)| (p, s - BAR_JUMP))
            .unwrap_or((0, 0.0));
        let mut next = vec![0.0; per_bar];
        let mut row = vec![0u8; per_bar];
        for p in 0..per_bar {
            let step = (p + per_bar - 1) % per_bar;
            let (prev, value) = if score[step] >= top {
                (step, score[step])
            } else {
                (jump, top)
            };
            next[p] = value + observe(i, p);
            row[p] = prev as u8;
        }
        from.push(row);
        score = next;
    }
    let (mut p, total) = score
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .map(|(p, s)| (p, *s))
        .unwrap_or((0, 0.0));
    let mut out = vec![0u8; n];
    for i in (0..n).rev() {
        out[i] = p as u8;
        if i > 0 {
            p = from[i - 1][p] as usize;
        }
    }
    (out, total / n.max(1) as f64)
}

/// Quanto o som muda em cada batida: a média das batidas seguintes contra a das anteriores.
///
/// A janela curta localiza a virada. A longa cobre um ciclo inteiro de acordes: se nela a
/// mudança quase some, era só a troca de acorde de uma música constante, não uma seção nova.
fn section_novelty(rows: &[Vec<f64>]) -> Vec<f64> {
    let n = rows.len();
    let dim = rows.first().map_or(0, Vec::len);
    let mut prefix = vec![vec![0.0f64; dim]];
    for r in rows {
        let last = prefix.last().expect("começa com uma linha");
        prefix.push(last.iter().zip(r).map(|(a, b)| a + b).collect());
    }
    let mean = |a: usize, b: usize, k: usize| (prefix[b][k] - prefix[a][k]) / (b - a) as f64;
    let change = |i: usize, reach: usize| {
        let a = i.saturating_sub(reach);
        let b = (i + reach).min(n);
        let sum: f64 = (0..dim)
            .map(|k| (mean(i, b, k) - mean(a, i, k)).powi(2))
            .sum();
        (sum / dim.max(1) as f64).sqrt()
    };
    (0..n)
        .map(|i| {
            if i < SECTION_BEATS / 2 || n - i < SECTION_BEATS / 2 {
                return 0.0;
            }
            let near = change(i, SECTION_BEATS);
            if change(i, 2 * SECTION_BEATS) < 0.4 * near {
                0.0
            } else {
                near
            }
        })
        .collect()
}

fn percentile(v: &[f64], p: f64) -> f64 {
    let mut s = v.to_vec();
    s.sort_by(f64::total_cmp);
    s.get(((s.len().max(1) - 1) as f64 * p).round() as usize)
        .copied()
        .unwrap_or(0.0)
}

/// Picos da novidade levados ao tempo 1 mais próximo: 0..1 por batida.
fn boundaries(novelty: &[f64], position: &[u8], per_bar: usize) -> Vec<f32> {
    let n = novelty.len();
    let mut out = vec![0.0f32; n];
    let mean = novelty.iter().sum::<f64>() / n.max(1) as f64;
    let spread = (novelty.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / n.max(1) as f64).sqrt();
    let threshold = (mean + 0.8 * spread).max(0.45);
    let top = percentile(novelty, 0.98).max(threshold);
    let reach = SECTION_BEATS - 2;
    for i in 0..n {
        let v = novelty[i];
        if v < threshold {
            continue;
        }
        let a = i.saturating_sub(reach);
        let b = (i + reach + 1).min(n);
        if novelty[a..b].iter().any(|x| *x > v) || novelty[a..i].contains(&v) {
            continue;
        }
        let half = per_bar / 2;
        let at = (i.saturating_sub(half)..=(i + half).min(n - 1))
            .filter(|k| position[*k] == 0)
            .min_by_key(|k| k.abs_diff(i))
            .unwrap_or(i);
        out[at] = out[at].max((v / top).min(1.0) as f32);
    }
    out
}

/// Intensidade 0..1 por batida: volume e preenchimento do espectro, que continuam
/// distinguindo verso e refrão mesmo em músicas masterizadas no limite.
fn energies(rows: &[Vec<f64>], boundary: &[f32]) -> Vec<f32> {
    let n = rows.len();
    let raw: Vec<f64> = rows
        .iter()
        .map(|r| r.iter().sum::<f64>() / r.len().max(1) as f64)
        .collect();
    let mean = |a: usize, b: usize| raw[a..b].iter().sum::<f64>() / (b - a).max(1) as f64;
    // Suaviza sem atravessar uma mudança de seção: a virada fica nítida.
    let mut starts = vec![0usize];
    starts.extend((1..n).filter(|i| boundary[*i] > 0.0));
    starts.push(n);
    let mut smooth = vec![0.0f64; n];
    for w in starts.windows(2) {
        let (a, b) = (w[0], w[1]);
        let whole = mean(a, b);
        for (i, s) in smooth.iter_mut().enumerate().take(b).skip(a) {
            let local = mean(i.saturating_sub(4).max(a), (i + 5).min(b));
            *s = 0.5 * whole + 0.5 * local;
        }
    }
    let lo = percentile(&smooth, 0.05);
    let hi = percentile(&smooth, 0.95);
    // Variação pequena demais para significar algo: neutro.
    if hi - lo < 0.06 * hi.max(1e-6) {
        return vec![0.5; n];
    }
    smooth
        .iter()
        .map(|v| ((v - lo) / (hi - lo)).clamp(0.0, 1.0) as f32)
        .collect()
}

fn round3(v: f32) -> f32 {
    (v * 1000.0).round() / 1000.0
}

/// Analisa amostras mono em `rate` Hz.
pub fn analyze(samples: &[f32], rate: u32) -> BeatAnalysis {
    let Some(f) = features(samples, rate) else {
        return BeatAnalysis::none();
    };
    let Some(period) = estimate_period(&f.onset, f.fps) else {
        return BeatAnalysis::none();
    };
    let mut frames = track_beats(&f.onset, period);
    if frames.len() < 2 {
        return BeatAnalysis::none();
    }
    if let Some(guided) = settle_phase(samples, rate, &f, &frames, period) {
        frames = track_beats(&guided, period);
    }

    // Remove batidas fracas nas pontas (silêncio/fade no início e no fim).
    let raw: Vec<f32> = frames.iter().map(|&t| peak_at(&f.onset, t)).collect();
    let rms = (f.onset.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / f.onset.len() as f64)
        .sqrt() as f32;
    let audible = |s: &f32| *s >= 0.5 * rms;
    let first = raw.iter().position(audible).unwrap_or(0);
    let last = raw.iter().rposition(audible).unwrap_or(raw.len() - 1);
    let raw = &raw[first..=last];
    frames = frames[first..=last].to_vec();
    let n = frames.len();
    if n < 2 {
        return BeatAnalysis::none();
    }

    let offset = (WIN / 2) as f64 / rate as f64;
    let times: Vec<f64> = frames
        .iter()
        .map(|&t| ((refine(&f.onset, t) * HOP as f64) / rate as f64 + offset).max(0.0))
        .collect();

    // Som médio de cada batida até a seguinte.
    let step = period.round() as usize;
    let rows: Vec<Vec<f64>> = (0..n)
        .map(|i| {
            let end = frames.get(i + 1).copied().unwrap_or(frames[i] + step);
            mean_rows(&f.bands, BANDS, frames[i], end)
        })
        .collect();
    let novelty = section_novelty(&rows);

    let as_f64 = |v: &[f32]| -> Vec<f64> { frames.iter().map(|&t| peak_at(v, t) as f64).collect() };
    let low = zscore(&as_f64(&f.low));
    let back = zscore(&as_f64(&f.rest));
    let harmony = zscore(&harmonic_change(
        samples,
        rate as f64,
        &times,
        period / f.fps,
    ));
    let change = zscore(&novelty);
    let (four, four_score) = track_bars(&low, &back, &harmony, &change, 4);
    let (three, three_score) = track_bars(&low, &back, &harmony, &change, 3);
    // Compasso de 3 é raro: só com vantagem clara.
    let (position, per_bar) = if three_score > four_score * 1.25 + 0.05 {
        (three, 3)
    } else {
        (four, 4)
    };

    let boundary = boundaries(&novelty, &position, per_bar);
    let energy = energies(&rows, &boundary);

    let mut sorted = raw.to_vec();
    sorted.sort_by(f32::total_cmp);
    let p95 = sorted[((sorted.len() - 1) as f64 * 0.95) as usize].max(1e-6);
    let beats = (0..n)
        .map(|i| Beat {
            time_sec: (times[i] * 10_000.0).round() / 10_000.0,
            strength: round3((raw[i] / p95).min(1.0)),
            energy: round3(energy[i]),
            position: position[i],
            boundary: round3(boundary[i]),
        })
        .collect();

    BeatAnalysis {
        bpm: Some((60.0 * f.fps / period * 10.0).round() / 10.0),
        beats_per_bar: per_bar as u8,
        beats,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::audio::ANALYSIS_RATE;

    /// Faixa sintética: "kick" (seno grave com decaimento) a cada batida + ruído de fundo.
    fn click_track(bpm: f64, secs: f64, offset: f64) -> (Vec<f32>, Vec<f64>) {
        let rate = ANALYSIS_RATE as f64;
        let n = (secs * rate) as usize;
        let mut seed = 12345u32;
        let mut s: Vec<f32> = (0..n)
            .map(|_| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                ((seed >> 16) as f32 / 65_535.0 - 0.5) * 0.02
            })
            .collect();
        let period = 60.0 / bpm;
        let mut times = Vec::new();
        let mut t = offset;
        while t < secs - 0.2 {
            times.push(t);
            let start = (t * rate) as usize;
            for i in 0..((0.12 * rate) as usize) {
                if start + i >= n {
                    break;
                }
                let x = i as f64 / rate;
                s[start + i] += ((std::f64::consts::TAU * 80.0 * x).sin() * (-x * 30.0).exp() * 0.8)
                    as f32
                    + ((std::f64::consts::TAU * 2500.0 * x).sin() * (-x * 200.0).exp() * 0.4)
                        as f32;
            }
            t += period;
        }
        (s, times)
    }

    fn check(bpm: f64) {
        let (samples, truth) = click_track(bpm, 30.0, 0.37);
        let a = analyze(&samples, ANALYSIS_RATE);
        let got = a.bpm.expect("deveria detectar BPM");
        assert!((got - bpm).abs() <= 2.0, "BPM esperado {bpm}, obtido {got}");
        assert!(
            a.beats.len() as f64 >= truth.len() as f64 * 0.85,
            "poucas batidas: {}",
            a.beats.len()
        );
        let tol = 0.035;
        let aligned = a
            .beats
            .iter()
            .filter(|b| truth.iter().any(|t| (t - b.time_sec).abs() <= tol))
            .count();
        assert!(
            aligned as f64 >= a.beats.len() as f64 * 0.9,
            "{aligned}/{} batidas alinhadas (bpm {bpm})",
            a.beats.len()
        );
        assert!(a.beats.iter().all(|b| (0.0..=1.0).contains(&b.strength)));
    }

    #[test]
    fn detects_120_bpm() {
        check(120.0);
    }

    #[test]
    fn detects_90_bpm_without_octave_error() {
        check(90.0);
    }

    #[test]
    fn detects_140_bpm() {
        check(140.0);
    }

    /// Música com bateria e um acorde novo por compasso: bumbo no tempo 1 (e no 3, em 4/4),
    /// caixa nos demais. `loud(compasso)` é o volume; acima de 0,5 (refrão) entram o chimbal e
    /// os harmônicos do acorde. Devolve as amostras, os tempos 1 e a duração do compasso.
    fn song(
        bpm: f64,
        per_bar: usize,
        bars: usize,
        pickup: usize,
        loud: impl Fn(usize) -> f64,
    ) -> (Vec<f32>, Vec<f64>, f64) {
        use std::f64::consts::TAU;
        const CHORDS: [f64; 4] = [220.0, 174.6, 261.6, 196.0];
        let rate = ANALYSIS_RATE as f64;
        let period = 60.0 / bpm;
        let beats = bars * per_bar;
        let start = 0.2;
        let mut s = vec![0.0f32; ((start + beats as f64 * period + 0.5) * rate) as usize];
        let mut seed = 7u32;
        let mut noise = move || {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            (seed >> 16) as f64 / 32_767.5 - 1.0
        };
        let mut downbeats = Vec::new();
        for b in 0..beats {
            // `pickup` batidas antes do primeiro tempo 1.
            let count = b + per_bar - pickup;
            let (bar, pos) = (count / per_bar, count % per_bar);
            let t = start + b as f64 * period;
            if pos == 0 {
                downbeats.push(t);
            }
            let kick = pos == 0 || (per_bar == 4 && pos == 2);
            let vol = loud(b / per_bar);
            let at = (t * rate) as usize;
            for i in 0..((period * rate) as usize) {
                let x = i as f64 / rate;
                let drum = if kick {
                    (TAU * 60.0 * x).sin() * (-x * 14.0).exp() * 0.7
                } else {
                    noise() * (-x * 28.0).exp() * 0.35
                };
                let full = vol > 0.5;
                let phase = TAU * CHORDS[bar % 4] * (at + i) as f64 / rate;
                let chord: f64 = (1..=if full { 12 } else { 2 })
                    .map(|h| (phase * h as f64).sin() * 0.12 / (h as f64).sqrt())
                    .sum();
                let hat = if full {
                    noise() * (-(x % (period / 2.0)) * 60.0).exp() * 0.2
                } else {
                    0.0
                };
                s[at + i] += ((drum + chord + hat) * vol) as f32;
            }
        }
        (s, downbeats, period * per_bar as f64)
    }

    /// Parte dos compassos verdadeiros que o detector marcou como tempo 1.
    fn downbeat_hits(a: &BeatAnalysis, truth: &[f64]) -> f64 {
        let near = |t: &&f64| {
            a.beats
                .iter()
                .any(|b| b.position == 0 && (b.time_sec - **t).abs() <= 0.06)
        };
        truth.iter().filter(near).count() as f64 / truth.len() as f64
    }

    #[test]
    fn finds_the_first_beat_of_each_bar() {
        // Começando no tempo 1 e no meio do compasso.
        for pickup in [0, 1, 3] {
            let (s, truth, _) = song(112.0, 4, 16, pickup, |_| 1.0);
            let a = analyze(&s, ANALYSIS_RATE);
            assert_eq!(a.beats_per_bar, 4);
            let hits = downbeat_hits(&a, &truth);
            assert!(hits >= 0.85, "pickup {pickup}: {hits:.2} dos compassos");
            assert!(a.beats.iter().all(|b| b.position < 4));
        }
    }

    #[test]
    fn recognizes_three_beats_per_bar() {
        let (s, truth, _) = song(140.0, 3, 24, 0, |_| 1.0);
        let a = analyze(&s, ANALYSIS_RATE);
        assert_eq!(a.beats_per_bar, 3);
        let hits = downbeat_hits(&a, &truth);
        assert!(hits >= 0.85, "{hits:.2} dos compassos");
    }

    #[test]
    fn marks_where_the_music_gets_louder() {
        let (s, _, bar) = song(120.0, 4, 24, 0, |bar| {
            if (8..16).contains(&bar) { 1.0 } else { 0.2 }
        });
        let a = analyze(&s, ANALYSIS_RATE);
        let marks: Vec<f64> = a
            .beats
            .iter()
            .filter(|b| b.boundary > 0.3)
            .map(|b| b.time_sec)
            .collect();
        for expected in [0.2 + 8.0 * bar, 0.2 + 16.0 * bar] {
            assert!(
                marks.iter().any(|t| (t - expected).abs() < 0.1),
                "faltou a mudança em {expected:.1} s: {marks:?}"
            );
        }
        assert!(marks.len() <= 3, "mudanças demais: {marks:?}");
        let mean = |from: f64, to: f64| {
            let e: Vec<f32> = a
                .beats
                .iter()
                .filter(|b| b.time_sec >= from && b.time_sec < to)
                .map(|b| b.energy)
                .collect();
            e.iter().sum::<f32>() / e.len() as f32
        };
        let (quiet, loud) = (mean(2.0, 7.0 * bar), mean(9.0 * bar, 15.0 * bar));
        assert!(loud > quiet + 0.3, "energia {quiet:.2} → {loud:.2}");
    }

    #[test]
    fn steady_music_has_no_sections() {
        let (s, _, bar) = song(120.0, 4, 24, 0, |_| 1.0);
        let a = analyze(&s, ANALYSIS_RATE);
        // Nas pontas não há um ciclo inteiro de acordes para comparar.
        let (from, to) = (4.0 * bar, 20.0 * bar);
        let marks: Vec<f64> = a
            .beats
            .iter()
            .filter(|b| b.boundary > 0.0 && b.time_sec > from && b.time_sec < to)
            .map(|b| b.time_sec)
            .collect();
        assert!(marks.is_empty(), "mudanças inexistentes: {marks:?}");
    }

    #[test]
    fn silence_has_no_beats() {
        let a = analyze(&vec![0.0; ANALYSIS_RATE as usize * 10], ANALYSIS_RATE);
        assert_eq!(a.bpm, None);
        assert!(a.beats.is_empty());
    }
}
