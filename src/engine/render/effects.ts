import type { Beat } from "../types";

/**
 * Efeitos do vídeo inteiro que não são filtro de cor: barras de cinema, grão de filme,
 * cores separadas e o que reage às batidas (pulso, clarão). Valem igual na prévia e na
 * exportação.
 */
export interface VideoEffects {
  /** Barras de cinema: fração da altura coberta por cada barra (0..0.2; 0 = sem barras). */
  letterbox: number;
  /** Pulso de zoom a cada batida da música (0..1; 0 = desligado). */
  beatPulse: number;
  /** Clarão nas batidas da música (0..1; 0 = desligado). */
  beatFlash: number;
  /** Cores separadas nas bordas, mais fortes na batida (0..1; 0 = desligado). */
  chroma: number;
  /** Grão de filme (0..1; 0 = sem grão). */
  grain: number;
}

export const DEFAULT_VIDEO_EFFECTS: VideoEffects = { letterbox: 0, beatPulse: 0, beatFlash: 0, chroma: 0, grain: 0 };

/** Maior barra de cinema oferecida (cada uma, fração da altura). */
export const MAX_LETTERBOX = 0.2;

export function hasEffects(e: VideoEffects): boolean {
  return Object.values(e).some((v: number) => v > 0);
}

/** Algum efeito ligado acompanha as batidas da música? */
export function usesBeats(e: VideoEffects): boolean {
  return e.beatPulse > 0 || e.beatFlash > 0 || e.chroma > 0;
}

/** Efeitos de um instante, prontos para o compositor. */
export interface FrameEffects {
  /** Barras de cinema: fração da altura coberta por cada barra (0 = sem barras). */
  letterbox?: number;
  /** Força do grão (0..1). */
  grain?: number;
  /** Desenho do grão: muda de quadro em quadro, igual na prévia e na exportação. */
  grainSeed?: number;
  /** Separação das cores (0..1). */
  chroma?: number;
  /** Quanto o quadro clareia (0..1). */
  flash?: number;
}

/** Índice da última batida em ou antes de `t` (−1 = nenhuma). */
export function lastBeatIndex(beats: readonly Beat[], t: number): number {
  let lo = 0;
  let hi = beats.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid]!.timeSec <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Salta para ~1 na batida e volta a 0 (`decay` em 1/s). Batidas fracas saltam menos. */
export function beatEnvelope(beat: Beat, t: number, decay: number): number {
  return (0.45 + 0.55 * beat.strength) * Math.exp(-(t - beat.timeSec) * decay);
}

/** O grão troca 24 vezes por segundo, como a película. */
const GRAIN_FPS = 24;
const FLASH_DECAY = 8;
const CHROMA_DECAY = 6;
/** Mesmo no máximo o clarão não apaga a imagem. */
const FLASH_MAX = 0.55;
/**
 * Espaço mínimo entre clarões: menos de três por segundo, o limite seguro para quem tem
 * epilepsia fotossensível (WCAG 2.3.1).
 */
export const FLASH_MIN_GAP_SEC = 0.36;

const spaced = new WeakMap<readonly Beat[], Beat[]>();

/** Batidas que dão clarão: em ritmos rápidos ou irregulares, as próximas demais são puladas. */
function flashBeats(beats: readonly Beat[]): Beat[] {
  let out = spaced.get(beats);
  if (!out) {
    out = [];
    for (const b of beats) {
      const last = out.at(-1);
      if (!last || b.timeSec - last.timeSec >= FLASH_MIN_GAP_SEC) out.push(b);
    }
    spaced.set(beats, out);
  }
  return out;
}

/** Efeitos em `t`. Função pura: o mesmo instante dá sempre o mesmo quadro. */
export function frameEffects(e: VideoEffects, beats: readonly Beat[], t: number): FrameEffects {
  const beat = e.chroma > 0 ? beats[lastBeatIndex(beats, t)] : undefined;
  let flashing: Beat | undefined;
  if (e.beatFlash > 0) {
    const flashes = flashBeats(beats);
    flashing = flashes[lastBeatIndex(flashes, t)];
  }
  return {
    letterbox: e.letterbox,
    grain: e.grain,
    grainSeed: Math.floor(t * GRAIN_FPS + 1e-6) % 997,
    chroma: e.chroma * (0.3 + 0.7 * (beat ? beatEnvelope(beat, t, CHROMA_DECAY) : 0)),
    flash: flashing ? e.beatFlash * FLASH_MAX * beatEnvelope(flashing, t, FLASH_DECAY) : 0,
  };
}
