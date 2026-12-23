/**
 * Faixa de música com vários áudios emendados.
 *
 * Os áudios escolhidos viram uma música só, com um eixo de tempo próprio: o do arquivo do
 * primeiro áudio (com um único áudio, eixo da música = tempo do arquivo), e os seguintes
 * vêm emendados depois dele. Timeline, batidas, marcadores e prévia trabalham nesse eixo;
 * só quem lê o som precisa saber de qual arquivo sai cada parte (`MusicPart`).
 *
 * Tudo aqui é puro e determinístico: a prévia e a exportação usam as mesmas partes e a
 * mesma curva de volume, então soam iguais.
 */
import { analyzeRhythm, medianInterval } from "../timeline/rhythm";
import type { RhythmBeat, TempoSection } from "../timeline/types";
import type { AudioAnalysis } from "./index";
import { peakInRange } from "./peaks";
import type { Selection } from "./selection";
import { SFX_SHAPE, type SfxEvent, type SfxKind } from "./sfx";

/** Como um áudio entra depois do anterior. */
export const MUSIC_JOINS = ["crossfade", "fade", "whoosh", "impact", "cut"] as const;
export type MusicJoinKind = (typeof MUSIC_JOINS)[number];

export interface MusicJoin {
  kind: MusicJoinKind;
  /** Duração do cruzamento ou da queda de volume (só `crossfade` e `fade`). */
  durationSec: number;
}

export const DEFAULT_MUSIC_JOIN: MusicJoin = { kind: "crossfade", durationSec: 2 };
export const JOIN_MIN_SEC = 0.5;
export const JOIN_MAX_SEC = 8;

export const joinHasDuration = (kind: MusicJoinKind) => kind === "crossfade" || kind === "fade";

/** Um áudio da faixa: o arquivo analisado e o trecho usado dele. */
export interface PlaylistClip {
  clipId: string;
  mediaId: string;
  analysis: AudioAnalysis;
  /** Trecho em tempo do arquivo. */
  selection: Selection;
  /** Emenda com o áudio anterior (ignorada no primeiro). */
  join: MusicJoin;
}

/** De onde sai o som em cada intervalo do eixo da música. */
export interface MusicPart {
  clipId: string;
  mediaId: string;
  /** Intervalo no eixo da música. Num cruzamento, duas partes se sobrepõem. */
  startSec: number;
  endSec: number;
  /** Tempo do arquivo em `startSec`. */
  fileInSec: number;
  /** Rampas de volume nas emendas (0 = sem rampa). */
  fadeInSec: number;
  fadeOutSec: number;
  /** Efeito sonoro que marca a entrada desta parte. */
  cue?: SfxKind;
}

export interface MusicComposite {
  parts: MusicPart[];
  /** Trecho usado, no eixo da música. */
  selection: Selection;
  /**
   * Análise da música inteira no eixo dela. O começo não usado do primeiro áudio e a sobra
   * do último também fazem parte: dá para esticar o trecho até lá.
   */
  analysis: AudioAnalysis;
  /** Andamento de cada áudio (vazio com um só: vale a mediana das batidas). */
  tempo: TempoSection[];
}

/** Rampa mínima num corte seco, para não estalar. */
const DECLICK_SEC = 0.02;
/** O áudio anterior some por baixo do efeito nesta fração de segundo antes do corte. */
const CUE_DUCK_SEC: Partial<Record<MusicJoinKind, number>> = { whoosh: 0.35, impact: 0.08 };
/** Maior parte de um áudio que uma emenda pode ocupar (as duas pontas nunca se tocam). */
const MAX_JOIN_SHARE = 0.45;
/** Menor sobra de um áudio depois de ajustado às batidas. */
const MIN_PART_SEC = 0.5;
/** Resolução da waveform composta. */
const PEAK_STEP_SEC = 0.06;
const MIN_PEAKS = 1000;
const MAX_PEAKS = 20_000;
/** Batidas de áudios diferentes mais próximas que isto na emenda são a mesma. */
const SAME_BEAT_SEC = 0.15;

const r = (n: number) => Math.round(n * 1e6) / 1e6;

const perBarOf = (a: AudioAnalysis) => a.beatsPerBar ?? 4;

/** Batida mais próxima de `t` a no máximo `max` segundos. */
function nearest(beats: readonly RhythmBeat[], t: number, max: number): number | null {
  let best: number | null = null;
  for (const b of beats) {
    const d = Math.abs(b.timeSec - t);
    if (d <= max && (best === null || d < Math.abs(best - t))) best = b.timeSec;
  }
  return best;
}

interface Prepared {
  clip: PlaylistClip;
  beats: readonly RhythmBeat[];
  bars: readonly RhythmBeat[];
  period: number;
  inSec: number;
  outSec: number;
}

/** Batidas com posição no compasso (a análise do navegador não traz). */
const rhythmCache = new WeakMap<AudioAnalysis, readonly RhythmBeat[]>();
function rhythmOf(a: AudioAnalysis): readonly RhythmBeat[] {
  if (a.beats.length === 0 || a.beats[0]!.position !== undefined) return a.beats;
  let beats = rhythmCache.get(a);
  if (!beats) {
    beats = analyzeRhythm(a.beats, { peaks: a.peaks, durationSec: a.durationSec, beatsPerBar: a.beatsPerBar });
    rhythmCache.set(a, beats);
  }
  return beats;
}

function prepare(clip: PlaylistClip): Prepared {
  const beats = rhythmOf(clip.analysis);
  return {
    clip,
    beats,
    bars: beats.filter((b) => b.position === 0),
    period: beats.length > 1 ? medianInterval(beats) : 0,
    inSec: clip.selection.inSec,
    outSec: clip.selection.outSec,
  };
}

/**
 * Leva o fim de `a` e o começo de `b` para o tempo 1 de um compasso (no máximo meio
 * compasso de distância): a contagem de um continua na do outro, sem tropeço.
 */
function alignJoin(a: Prepared, b: Prepared): void {
  if (a.period === 0 || b.period === 0) return;
  const bar = (p: Prepared) => (p.period * perBarOf(p.clip.analysis)) / 2 + 0.01;
  const out = nearest(a.bars, a.outSec, bar(a)) ?? nearest(a.beats, a.outSec, a.period * 0.6);
  if (out !== null && out - a.inSec >= MIN_PART_SEC) a.outSec = out;
  const start = nearest(b.bars, b.inSec, bar(b)) ?? nearest(b.beats, b.inSec, b.period * 0.6);
  if (start !== null && b.outSec - start >= MIN_PART_SEC) b.inSec = start;
}

/** Quanto os dois áudios tocam juntos. Alinhado, é um número inteiro de batidas. */
function overlapSec(a: Prepared, b: Prepared, join: MusicJoin, align: boolean): number {
  if (join.kind !== "crossfade") return 0;
  const max = Math.min(a.outSec - a.inSec, b.outSec - b.inSec) * MAX_JOIN_SHARE;
  const wanted = Math.min(max, Math.max(0, join.durationSec));
  if (!align || a.period === 0 || b.period === 0) return wanted;
  const beats = Math.max(1, Math.round(wanted / a.period));
  const fitting = beats * a.period <= max ? beats : Math.floor(max / a.period);
  return fitting > 0 ? fitting * a.period : wanted;
}

/** Onde a música "passa" de uma parte para a seguinte: o meio do cruzamento. */
function handover(prev: MusicPart, next: MusicPart): number {
  return next.startSec + Math.max(0, prev.endSec - next.startSec) / 2;
}

/** Parte dona de cada instante do eixo (a primeira e a última vão até o infinito). */
export function partIndexAt(parts: readonly MusicPart[], at: number): number {
  let i = 0;
  while (i + 1 < parts.length && at >= handover(parts[i]!, parts[i + 1]!) - 1e-3) i++;
  return i;
}

/** Emenda os áudios na ordem. `align`: as músicas se encontram na batida. `null` sem áudios. */
export function composeMusic(clips: readonly PlaylistClip[], align = true): MusicComposite | null {
  const first = clips[0];
  if (!first) return null;
  if (clips.length === 1) {
    const { selection, analysis, clipId, mediaId } = first;
    const { inSec, outSec } = selection;
    return {
      parts: [{ clipId, mediaId, startSec: inSec, endSec: outSec, fileInSec: inSec, fadeInSec: 0, fadeOutSec: 0 }],
      selection,
      analysis,
      tempo: [],
    };
  }

  const items = clips.map(prepare);
  if (align) for (let i = 1; i < items.length; i++) alignJoin(items[i - 1]!, items[i]!);

  const parts: MusicPart[] = [];
  items.forEach((it, i) => {
    const { clipId, mediaId, join } = it.clip;
    const length = it.outSec - it.inSec;
    const prev = parts.at(-1);
    const part: MusicPart = {
      clipId,
      mediaId,
      startSec: it.inSec,
      endSec: it.outSec,
      fileInSec: r(it.inSec),
      fadeInSec: 0,
      fadeOutSec: 0,
    };
    if (prev) {
      const before = items[i - 1]!;
      const overlap = overlapSec(before, it, join, align);
      part.startSec = r(prev.endSec - overlap);
      part.endSec = r(part.startSec + length);
      if (join.kind === "crossfade") {
        prev.fadeOutSec = part.fadeInSec = Math.max(DECLICK_SEC, overlap);
      } else if (join.kind === "fade") {
        prev.fadeOutSec = Math.min(join.durationSec, (before.outSec - before.inSec) * MAX_JOIN_SHARE);
        part.fadeInSec = Math.min(join.durationSec, length * MAX_JOIN_SHARE);
      } else {
        prev.fadeOutSec = Math.min(CUE_DUCK_SEC[join.kind] ?? DECLICK_SEC, (before.outSec - before.inSec) / 2);
        part.fadeInSec = DECLICK_SEC;
        if (join.kind !== "cut") part.cue = join.kind;
      }
    }
    parts.push(part);
  });

  const last = items.at(-1)!;
  const end = parts.at(-1)!;
  const durationSec = r(end.endSec + Math.max(0, last.clip.analysis.durationSec - last.outSec));
  const beats = joinBeats(items, parts);
  const lead = items.reduce((a, b) => (b.outSec - b.inSec > a.outSec - a.inSec && b.period > 0 ? b : a));

  return {
    parts,
    selection: { inSec: parts[0]!.startSec, outSec: end.endSec },
    analysis: {
      durationSec,
      sourceRate: first.analysis.sourceRate,
      channels: first.analysis.channels,
      peaks: joinPeaks(items, parts, durationSec),
      bpm: lead.clip.analysis.bpm ?? items.find((it) => it.clip.analysis.bpm !== null)?.clip.analysis.bpm ?? null,
      beatsPerBar: lead.clip.analysis.beatsPerBar,
      beats,
    },
    tempo: items.flatMap((it, i) =>
      it.period > 0 ? [{ startSec: i === 0 ? 0 : handover(parts[i - 1]!, parts[i]!), periodSec: it.period }] : [],
    ),
  };
}

/** Batidas de cada áudio na parte dele do eixo. A entrada de um áudio conta como mudança de seção. */
function joinBeats(items: readonly Prepared[], parts: readonly MusicPart[]): RhythmBeat[] {
  const out: RhythmBeat[] = [];
  items.forEach((it, i) => {
    const part = parts[i]!;
    const shift = part.startSec - part.fileInSec;
    const from = i === 0 ? -Infinity : handover(parts[i - 1]!, part) - 1e-3;
    const to = i === parts.length - 1 ? Infinity : handover(part, parts[i + 1]!) - 1e-3;
    let opening = i > 0;
    for (const b of it.beats) {
      const timeSec = r(b.timeSec + shift);
      if (timeSec < from || timeSec >= to) continue;
      const before = out.at(-1);
      if (opening && before && timeSec - before.timeSec < SAME_BEAT_SEC) out.pop();
      out.push(opening ? { ...b, timeSec, boundary: 1 } : { ...b, timeSec });
      opening = false;
    }
  });
  return out;
}

/** Waveform da música composta, já com o volume das emendas. */
function joinPeaks(items: readonly Prepared[], parts: readonly MusicPart[], durationSec: number): number[] {
  const n = Math.min(MAX_PEAKS, Math.max(MIN_PEAKS, Math.ceil(durationSec / PEAK_STEP_SEC)));
  const step = durationSec / n;
  const peaks = new Array<number>(n).fill(0);
  items.forEach((it, i) => {
    const part = parts[i]!;
    const { peaks: source, durationSec: total } = it.clip.analysis;
    if (source.length === 0 || total <= 0) return;
    const perSec = source.length / total;
    const isFirst = i === 0;
    const isLast = i === parts.length - 1;
    const start = isFirst ? 0 : part.startSec;
    const end = isLast ? durationSec : part.endSec;
    for (let k = Math.max(0, Math.floor(start / step)); k < n && k * step < end; k++) {
      const at = k * step;
      const file = at - part.startSec + part.fileInSec;
      const outside = at < part.startSec || at >= part.endSec;
      const gain = outside
        ? (isFirst && at < part.startSec) || (isLast && at >= part.endSec)
          ? 1
          : 0
        : partGainAt(part, at);
      if (gain <= 0) continue;
      peaks[k] = Math.max(peaks[k]!, peakInRange(source, file * perSec, (file + step) * perSec) * gain);
    }
  });
  return peaks;
}

/**
 * Volume 0..1 da parte em `at` (eixo da música), pelas emendas. Curva de potência
 * constante: no meio de um cruzamento os dois áudios somam o mesmo volume percebido.
 */
export function partGainAt(part: MusicPart, at: number): number {
  if (at < part.startSec || at >= part.endSec) return 0;
  let gain = 1;
  const since = at - part.startSec;
  const left = part.endSec - at;
  if (since < part.fadeInSec) gain *= Math.sin((Math.PI / 2) * (since / part.fadeInSec));
  if (left < part.fadeOutSec) gain *= Math.sin((Math.PI / 2) * (left / part.fadeOutSec));
  return gain;
}

/**
 * Efeitos sonoros das emendas em tempo de timeline (0 = início do vídeo), só os que caem
 * dentro do trecho usado `[musicInSec, musicOutSec)`.
 */
export function musicCues(parts: readonly MusicPart[], musicInSec: number, musicOutSec: number): SfxEvent[] {
  return parts.flatMap((part) => {
    if (!part.cue || part.startSec <= musicInSec || part.startSec >= musicOutSec) return [];
    const cutSec = part.startSec - musicInSec;
    return [{ kind: part.cue, startSec: Math.max(0, cutSec - SFX_SHAPE[part.cue].anchorSec), cutSec }];
  });
}

/**
 * Leva posições do eixo da música (marcadores) para o eixo novo depois que os áudios
 * mudaram: cada uma acompanha o ponto do áudio em que foi colocada. As de um áudio que
 * saiu, ou de um ponto que não toca mais, somem.
 */
export function moveWithMusic(
  times: readonly number[],
  before: readonly MusicPart[],
  after: readonly MusicPart[],
): number[] {
  if (before.length === 0 || after.length === 0) return [];
  const out = new Set<number>();
  for (const t of times) {
    const from = before[partIndexAt(before, t)]!;
    const j = after.findIndex((p) => p.clipId === from.clipId);
    if (j < 0) continue;
    const to = after[j]!;
    const moved = t - from.startSec + from.fileInSec - to.fileInSec + to.startSec;
    if (moved < 0 || partIndexAt(after, moved) !== j) continue;
    out.add(Math.round(moved * 1000) / 1000);
  }
  return [...out].sort((a, b) => a - b);
}

/** Limite de repetições de uma vez (um jingle de 1 s num vídeo de uma hora). */
const MAX_FILL_COPIES = 40;
/** Folga pedida além do vídeo: a música termina com fade-out em vez de parar seca. */
const FILL_TAIL_SEC = 4;

/**
 * Faz a música durar até `targetSec`: usa mais do último áudio se a sobra dele basta;
 * senão repete a sequência, na mesma ordem. `copy` cria a cópia de um áudio (novo id).
 */
export function fillMusic<T extends PlaylistClip>(
  clips: readonly T[],
  targetSec: number,
  align: boolean,
  copy: (clip: T) => T,
): T[] {
  const length = (list: readonly T[]) => {
    const music = composeMusic(list, align);
    return music ? music.selection.outSec - music.selection.inSec : 0;
  };
  const out = clips.slice();
  const last = out.at(-1);
  const missing = targetSec - length(out);
  if (!last || missing <= 0) return out;

  const { selection, analysis } = last;
  if (analysis.durationSec - selection.outSec >= missing) {
    const outSec = r(Math.min(analysis.durationSec, selection.outSec + missing + FILL_TAIL_SEC));
    out[out.length - 1] = { ...last, selection: { ...selection, outSec } };
    return out;
  }
  for (let i = 0; i < MAX_FILL_COPIES && length(out) < targetSec; i++) out.push(copy(clips[i % clips.length]!));
  return out;
}
