/**
 * Áudio.
 *
 * M2: análise da música (feita em Rust) e lógica do recorte do trecho.
 * M3/M4: mixagem em blocos (música + áudio dos vídeos, ducking, fades) e AAC.
 */
import type { Beat } from "../types";

export * from "./beat-detect";
export * from "./envelope";
export * from "./mix";
export * from "./pcm";
export * from "./peaks";
export * from "./playlist";
export * from "./resampler";
export * from "./selection";
export * from "./sfx";

/** Resultado da análise de uma música (espelha `AudioAnalysis` do Rust). */
export interface AudioAnalysis {
  durationSec: number;
  sourceRate: number;
  channels: number;
  /** Picos 0..1 para a waveform. */
  peaks: number[];
  /** `null` quando não há pulso detectável (fala, ambiente, silêncio). */
  bpm: number | null;
  /** Tempos por compasso (ausente na análise do navegador: 4). */
  beatsPerBar?: number;
  beats: Beat[];
}
