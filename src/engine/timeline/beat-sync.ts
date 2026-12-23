import { beatIndexes, medianInterval } from "./rhythm";
import type { BeatSyncPreset, RhythmBeat, TimelineSegment, Transition } from "./types";

/** Como um estilo de sincronia pesa cada característica da música. */
export interface BeatSyncProfile {
  /** Quanto a duração de cada mídia pode variar (0,6 ≈ da metade ao dobro). */
  flex: number;
  /** Peso da força do ataque na batida. */
  strength: number;
  /** Peso do tempo do compasso: tempo 1 > tempo 3 > tempos 2 e 4. */
  bar: number;
  /** Bônus para mudanças de seção (refrão, drop, pausa). */
  boundary: number;
  /** Oitavas que a energia da música encurta/alonga cada mídia (1 = metade/dobro). */
  pacing: number;
  /** Penalidade por fugir da duração-alvo (maior = ritmo mais uniforme). */
  regularity: number;
  /** Penalidade por durações "quebradas" (3, 5, 7 batidas em vez de 1, 2, 4 ou 8). */
  grid: number;
}

export const BEAT_SYNC_PRESETS: Record<BeatSyncPreset, BeatSyncProfile> = {
  /** Ritmo uniforme: cada mídia dura o mesmo número de batidas. */
  steady: { flex: 0.3, strength: 0.1, bar: 0.6, boundary: 0.8, pacing: 0, regularity: 3, grid: 1 },
  /** Acompanha a energia: rápido nas partes intensas, calmo nas suaves. */
  dynamic: { flex: 0.6, strength: 0.2, bar: 0.9, boundary: 2, pacing: 1, regularity: 1, grid: 1 },
  /** Corta no início dos compassos. */
  bars: { flex: 0.6, strength: 0.05, bar: 2.2, boundary: 1.5, pacing: 0.3, regularity: 0.8, grid: 0.8 },
  /** Persegue as batidas mais fortes, onde quer que estejam. */
  accents: { flex: 0.8, strength: 1.8, bar: 0.4, boundary: 1.2, pacing: 0.5, regularity: 0.5, grid: 0.4 },
};

export interface BeatSyncOptions {
  profile: BeatSyncProfile;
  /** Substitui `profile.flex` (ajuste fino do usuário). */
  flexibility?: number;
  minClipSec: number;
  /** Tempos por compasso (4 por padrão). */
  beatsPerBar?: number;
  /** Segundos por batida em cada instante (padrão: a mediana das batidas). */
  periodAt?: (timeSec: number) => number;
  /**
   * Segmentos com duração travada (ajuste manual): nunca mudam de tamanho. O corte que
   * abre uma sequência de travados continua livre para buscar uma batida; os demais
   * decorrem dele (início + duração).
   */
  locked?: readonly boolean[];
}

export interface BeatSyncStats {
  /** Cortes alinhados a uma batida. */
  snapped: number;
  /** Total de cortes entre segmentos. */
  cuts: number;
  /** Cortes no tempo 1 de um compasso. */
  bars: number;
}

const EPS = 1e-6;
/** Custo de deixar um corte fora de qualquer batida. */
const MISS_PENALTY = 1.2;
/** Custo de cortar no meio de duas batidas (só entra em jogo com mídias muito curtas). */
const HALF_BEAT_PENALTY = 0.35;
/** Quanto pesa, na primeira e na última mídia, fugir da duração-alvo. */
const EDGE_COST = 0.35;
/** Oitavas de variação por unidade de flexibilidade. */
const FLEX_OCTAVES = 1.7;
const r = (n: number) => Math.round(n * 1e6) / 1e6;

/** Durações que soam naturais, em batidas, conforme o compasso. */
const naturalBeats = (perBar: number) => (perBar === 3 ? [0.5, 1, 3, 6, 12] : [0.5, 1, 2, 4, 8, 16]);

/**
 * Duração mais próxima de `sec` que é um número natural de batidas (1, 2, 4, 8…). A
 * proximidade é proporcional: 1,4 está mais perto de 2 que de 1.
 */
export function musicalDuration(
  sec: number,
  period: number,
  { perBar = 4, minSec = 0, maxSec = Infinity }: { perBar?: number; minSec?: number; maxSec?: number } = {},
): number {
  let best = sec;
  let gap = Infinity;
  for (const n of naturalBeats(perBar)) {
    const d = n * period;
    if (d < minSec - EPS || d > maxSec + EPS) continue;
    const g = Math.abs(Math.log2(d / sec));
    if (g < gap - 1e-9) {
      gap = g;
      best = d;
    }
  }
  return best;
}

/** 0 = duração natural; perto de 1 = quebra o compasso. */
function oddness(beats: number, perBar: number): number {
  if (naturalBeats(perBar).includes(beats)) return 0;
  if (beats % (perBar * 2) === 0) return 0.1;
  if (beats % perBar === 0) return 0.25;
  if (perBar === 4 && beats % 2 === 0) return 0.4;
  return Number.isInteger(beats) ? (beats <= 3 ? 0.5 : 0.8) : beats === 1.5 ? 0.5 : 0.9;
}

interface Candidate {
  t: number;
  gain: number;
  /** Energia 0..1 da música neste ponto. */
  energy: number;
  beat: boolean;
  /** Tempo 1 de um compasso. */
  bar: boolean;
  /** Posição na sequência de batidas (meia batida = ,5); `NaN` fora da grade. */
  index: number;
}

/** Primeiro índice com `t >= x` (candidatos ordenados). */
function lowerBound(c: readonly Candidate[], x: number): number {
  let lo = 0;
  let hi = c.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c[mid]!.t < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Escolhe os cortes que melhor "casam" com a música (RF-V17/RF-V18).
 *
 * Em vez de empurrar cada corte para a batida vizinha, resolve todos de uma vez por
 * programação dinâmica: maximiza a soma do valor musical de cada corte (tempo do
 * compasso, mudança de seção, força da batida) menos o quanto cada mídia foge da sua
 * duração-alvo e de um número natural de batidas (1, 2, 4, 8). Com `pacing`, a
 * duração-alvo encolhe nas partes intensas da música e cresce nas calmas — o vídeo
 * acelera no refrão e respira nos trechos suaves.
 *
 * Restrições: duração mínima, vídeos nunca passam do que resta do clipe, o fim do
 * vídeo não muda e segmentos travados (`opts.locked`) mantêm a duração exata. As
 * posições originais também são candidatas (com penalidade), então sempre há solução;
 * sem batida boa por perto, o corte fica onde estava.
 *
 * Determinístico. O(cortes × candidatos × janela).
 *
 * @param beats batidas em tempo de timeline (0 = início do vídeo), ordenadas.
 * @param maxDurations duração máxima de cada segmento (`Infinity` para fotos).
 */
export function syncCutsToBeats(
  segments: readonly TimelineSegment[],
  beats: readonly RhythmBeat[],
  maxDurations: readonly number[],
  opts: BeatSyncOptions,
): { cuts: number[]; stats: BeatSyncStats } {
  const n = segments.length;
  const ideal = segments.slice(1).map((s) => s.startSec);
  const stats: BeatSyncStats = { snapped: 0, cuts: ideal.length, bars: 0 };
  const p = opts.profile;
  const flex = Math.max(0, opts.flexibility ?? p.flex);
  if (n < 2 || beats.length === 0 || flex <= 0) return { cuts: ideal, stats };

  const last = segments[n - 1]!;
  const fullEnd = last.startSec + last.durationSec;
  const period = medianInterval(beats);
  const periodAt = opts.periodAt ?? (() => period);
  const perBar = opts.beatsPerBar ?? 4;
  const base = segments.map((s) => s.durationSec);
  const isLocked = (i: number) => opts.locked?.[i] === true;
  /** Conta um corte que decorre de durações travadas. */
  const tally = (t: number) => {
    const b = beats.find((x) => Math.abs(x.timeSec - t) <= 1e-3);
    if (!b) return;
    stats.snapped++;
    if ((b.bar ?? 0) > 0) stats.bars++;
  };

  // Travados no fim ficam ancorados no final do vídeo: o problema termina antes deles.
  let count = n;
  let end = fullEnd;
  while (count > 0 && isLocked(count - 1)) {
    end = r(end - base[count - 1]!);
    count--;
  }
  // Cada segmento livre carrega a soma dos travados logo antes dele (`lead`): o corte
  // que abre a sequência é escolhido pela música e os travados vêm colados em seguida.
  const free: number[] = [];
  const lead: number[] = [];
  let acc = 0;
  for (let i = 0; i < count; i++) {
    if (isLocked(i)) acc += base[i]!;
    else {
      free.push(i);
      lead.push(acc);
      acc = 0;
    }
  }
  const G = free.length;
  if (G < 2) {
    // Nada para mover: todos os cortes decorrem das durações travadas.
    ideal.forEach(tally);
    return { cuts: ideal, stats };
  }

  // Faixa de duração permitida por segmento. O piso de 0,6 batida garante que a
  // batida mais próxima esteja sempre ao alcance.
  const factor = 2 ** (flex * FLEX_OCTAVES);
  const reach = segments.map((s) => periodAt(s.startSec) * 0.6);
  const lo = base.map((b, i) => Math.min(b, Math.max(opts.minClipSec, Math.min(b / factor, b - reach[i]!))));
  const hi = base.map((b, i) =>
    Math.max(b, Math.min(maxDurations[i] ?? Infinity, Math.max(b * factor, b + reach[i]!))),
  );
  // As pontas são o ajuste fino: se o trecho começa no meio de um compasso, a primeira
  // mídia pode durar metade (ou uma vez e meia) para as seguintes entrarem no tempo 1, e a
  // última compensa.
  for (const i of [free[0]!, free[G - 1]!]) {
    lo[i] = Math.min(lo[i]!, Math.max(opts.minClipSec, base[i]! / 2));
    hi[i] = Math.max(hi[i]!, Math.min(maxDurations[i] ?? Infinity, base[i]! * 1.5));
  }

  // Candidatos: batidas dentro do vídeo, meias batidas quando as mídias são curtas
  // demais para uma batida inteira, e as posições originais (corte "solto").
  const cands: Candidate[] = [];
  let energySum = 0;
  let energyCount = 0;
  const indexes = beatIndexes(beats, periodAt);
  beats.forEach((b, i) => {
    if (b.timeSec <= EPS || b.timeSec >= end - EPS) return;
    if (b.energy !== undefined) {
      energySum += b.energy;
      energyCount++;
    }
    cands.push({
      t: b.timeSec,
      gain: p.strength * b.strength + p.bar * (b.meter ?? b.bar ?? 0) + p.boundary * (b.boundary ?? 0),
      energy: b.energy ?? 0.5,
      beat: true,
      bar: (b.bar ?? 0) > 0,
      index: indexes[i]!,
    });
  });
  if (cands.length === 0) return { cuts: ideal, stats };
  const beatCands = cands.slice();
  const energyNear = (t: number) => {
    const k = lowerBound(beatCands, t);
    const a = beatCands[Math.max(0, k - 1)]!;
    const b = beatCands[Math.min(beatCands.length - 1, k)]!;
    return Math.abs(a.t - t) <= Math.abs(b.t - t) ? a.energy : b.energy;
  };
  const freeSec = free.reduce((sum, i) => sum + base[i]!, 0);
  if (freeSec / G < period * 1.6) {
    for (let i = 1; i < beatCands.length; i++) {
      const a = beatCands[i - 1]!;
      const b = beatCands[i]!;
      if (b.index - a.index !== 1) continue;
      cands.push({
        t: r((a.t + b.t) / 2),
        gain: -HALF_BEAT_PENALTY,
        energy: a.energy,
        beat: true,
        bar: false,
        index: a.index + 0.5,
      });
    }
  }
  for (let g = 0; g < G - 1; g++) {
    const t = ideal[free[g]!]!;
    const k = lowerBound(beatCands, t - 1e-4);
    if (k < beatCands.length && Math.abs(beatCands[k]!.t - t) <= 1e-4) continue;
    cands.push({ t, gain: -MISS_PENALTY, energy: energyNear(t), beat: false, bar: false, index: NaN });
  }
  cands.sort((a, b) => a.t - b.t || Number(b.beat) - Number(a.beat));

  // Ritmo guiado pela energia: alvo × 2^(−pacing × z), z ∈ [−1, 1].
  const meanEnergy = energyCount > 0 ? energySum / energyCount : 0.5;
  const pacing = energyCount > 0 ? p.pacing : 0;
  const lo2 = lo.map(Math.log2);
  const hi2 = hi.map(Math.log2);
  const base2 = base.map(Math.log2);
  /** Duração-alvo (log2) do segmento `i` começando num ponto com esta energia. */
  const target2 = (i: number, energy: number) => {
    if (pacing <= 0) return base2[i]!;
    const z = Math.min(1, Math.max(-1, (energy - meanEnergy) * 2));
    return Math.min(hi2[i]!, Math.max(lo2[i]!, base2[i]! - pacing * z));
  };
  const odd = new Map<number, number>();
  /** Custo da duração entre dois pontos da grade, em batidas. */
  const gridCost = (from: number, to: number) => {
    const d = to - from;
    if (Number.isNaN(d)) return 0.3 * p.grid;
    let v = odd.get(d);
    if (v === undefined) odd.set(d, (v = p.grid * oddness(d, perBar)));
    return v;
  };
  const cost = (duration2: number, wanted2: number) => {
    const d = duration2 - wanted2;
    return p.regularity * d * d;
  };
  // Onde o vídeo começa e termina na contagem de batidas (se for em cima de uma).
  const edgeIndex = (t: number) => {
    let near = -1;
    beats.forEach((b, i) => {
      if (b.manual) return;
      if (near < 0 || Math.abs(b.timeSec - t) < Math.abs(beats[near]!.timeSec - t)) near = i;
    });
    if (near < 0) return NaN;
    const away = (t - beats[near]!.timeSec) / periodAt(t);
    return Math.abs(away - Math.round(away)) < 0.12 ? indexes[near]! + Math.round(away) : NaN;
  };

  const C = cands.length;
  const cutCount = G - 1;
  const back = new Int32Array(cutCount * C).fill(-1);
  let prev = new Float64Array(C).fill(-Infinity);
  let cur = new Float64Array(C).fill(-Infinity);

  // Primeiro corte livre: parte de t = 0 (mais os travados do início).
  const s0 = free[0]!;
  const off0 = lead[0]!;
  const start2 = target2(s0, energyNear(off0));
  const startIndex = edgeIndex(off0);
  for (let k = lowerBound(cands, off0 + lo[s0]! - EPS); k < C && cands[k]!.t <= off0 + hi[s0]! + EPS; k++) {
    const c = cands[k]!;
    prev[k] = c.gain - EDGE_COST * cost(Math.log2(c.t - off0), start2) - gridCost(startIndex, c.index);
  }
  for (let g = 1; g < cutCount; g++) {
    cur.fill(-Infinity);
    const row = g * C;
    const si = free[g]!;
    const off = lead[g]!;
    const min = lo[si]! + off - EPS;
    const max = hi[si]! + off + EPS;
    // Os dois limites só avançam: a janela desliza junto com `j`.
    let from = 0;
    for (let j = 0; j < C; j++) {
      const v = prev[j]!;
      if (v === -Infinity) continue;
      const a = cands[j]!;
      const wanted = target2(si, a.energy);
      while (from < C && cands[from]!.t < a.t + min) from++;
      for (let k = Math.max(j + 1, from); k < C; k++) {
        const b = cands[k]!;
        const span = b.t - a.t;
        if (span > max) break;
        const score = v + b.gain - cost(Math.log2(span - off), wanted) - (off > 0 ? 0 : gridCost(a.index, b.index));
        if (score > cur[k]!) {
          cur[k] = score;
          back[row + k] = j;
        }
      }
    }
    [prev, cur] = [cur, prev];
  }

  // Último segmento livre: do último corte até o fim (que não muda).
  const sl = free[G - 1]!;
  const offl = lead[G - 1]!;
  const endIndex = edgeIndex(end);
  let best = -1;
  let bestScore = -Infinity;
  for (let k = 0; k < C; k++) {
    if (prev[k] === -Infinity) continue;
    const c = cands[k]!;
    const d = end - c.t - offl;
    if (d < lo[sl]! - EPS || d > hi[sl]! + EPS) continue;
    const score = prev[k]! - EDGE_COST * cost(Math.log2(d), target2(sl, c.energy)) - gridCost(c.index, endIndex);
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  if (best < 0) return { cuts: ideal, stats };

  const freeCuts = new Array<number>(cutCount);
  for (let g = cutCount - 1, k = best; g >= 0; g--) {
    const c = cands[k]!;
    freeCuts[g] = r(c.t);
    if (c.beat) stats.snapped++;
    if (c.bar) stats.bars++;
    k = back[g * C + k]!;
  }

  // Todos os cortes: os livres vêm da solução; os dos travados, de início + duração.
  const cuts = new Array<number>(n - 1);
  let t = 0;
  let g = 0;
  for (let i = 0; i < n - 1; i++) {
    if (isLocked(i)) {
      t = r(t + base[i]!);
      tally(t);
    } else if (g < cutCount) {
      t = freeCuts[g++]!;
    } else {
      // Último livre antes de uma sequência de travados ancorada no fim.
      t = end;
      tally(t);
    }
    cuts[i] = t;
  }
  return { cuts, stats };
}

/** Fração de cada segmento vizinho que uma transição (que não seja fade) pode ocupar. */
const TRANSITION_SHARE = 0.7;

/**
 * Limita a transição pela duração dos vizinhos. Ela é centrada no corte: metade em cada
 * lado. Um fade pode tomar o segmento inteiro; as demais deixam um trecho da mídia
 * parado no meio, senão cortes rápidos viram um borrão contínuo.
 */
export function clampTransition(t: Transition, prev: number, cur: number): Transition {
  if (t.kind === "cut") return t;
  const share = t.kind === "fade" ? 1 : TRANSITION_SHARE;
  const d = Math.min(t.durationSec, prev * share, cur * share);
  return d > EPS ? { kind: t.kind, durationSec: r(d) } : { kind: "cut" };
}

/**
 * Reconstrói os segmentos a partir dos novos cortes (o fim total não muda).
 * `transition`: a mesma para todos ou a desejada na entrada de cada segmento.
 */
export function applyCuts(
  segments: readonly TimelineSegment[],
  cuts: readonly number[],
  transition: Transition | readonly Transition[],
): TimelineSegment[] {
  const wanted = (i: number): Transition =>
    Array.isArray(transition)
      ? ((transition as readonly Transition[])[i] ?? { kind: "cut" })
      : (transition as Transition);
  if (segments.length < 2) return segments.slice();
  const last = segments.at(-1)!;
  const end = last.startSec + last.durationSec;
  const bounds = [0, ...cuts, end];
  const out: TimelineSegment[] = [];
  segments.forEach((seg, i) => {
    const start = bounds[i]!;
    const duration = r(bounds[i + 1]! - start);
    const prev = out.at(-1);
    out.push({
      ...seg,
      startSec: r(start),
      durationSec: duration,
      sourceOutSec: r(seg.sourceInSec + duration),
      transitionIn: prev ? clampTransition(wanted(i), prev.durationSec, duration) : { kind: "cut" },
    });
  });
  return out;
}
