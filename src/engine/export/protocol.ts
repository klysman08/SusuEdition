import type { AudioMix } from "../audio/mix";
import type { MusicPart } from "../audio/playlist";
import type { ProbeSource } from "../decode/probe-protocol";
import type { VideoEffects } from "../render/effects";
import type { FilterAdjust } from "../render/filters";
import type { TextOverlay } from "../render/text";
import type { AudioPlan, TimelineSegment } from "../timeline";
import type { Beat, FitBackground, FitMode, Size } from "../types";
import type { ResolvedExport } from "./plan";

export interface ExportMedia {
  kind: "image" | "video";
  source: ProbeSource;
  /** Tamanho de exibição (rotação/EXIF aplicados). */
  size: Size;
  durationSec?: number;
}

export interface MusicSource {
  part: MusicPart;
  source: ProbeSource;
}

export interface ExportJob {
  segments: TimelineSegment[];
  durationSec: number;
  audio: AudioPlan | null;
  media: Record<string, ExportMedia>;
  /** Áudios da faixa de música, em ordem, cada um com o seu arquivo. */
  music: MusicSource[];
  fit: FitMode;
  background: FitBackground;
  /** Filtro global já resolvido (`resolveFilter`); `null` = sem filtro. */
  filter: FilterAdjust | null;
  /** Barras de cinema e pulso na batida. */
  effects: VideoEffects;
  /** Batidas da música em tempo de timeline, em ordem (para o pulso na batida). */
  beats: Beat[];
  mix: AudioMix;
  /** Textos sobre o vídeo. */
  texts: TextOverlay[];
  /** Configuração desejada primeiro, depois alternativas menores (fallback). */
  candidates: ResolvedExport[];
}

export type ToWorker = { type: "start"; job: ExportJob; port: MessagePort } | { type: "cancel" };

export type FromWorker =
  | { type: "started"; used: ResolvedExport; fallback: boolean; audioCodec: "aac" | "aac-wasm" | null }
  | {
      type: "progress";
      frame: number;
      totalFrames: number;
      /** Só com `VITE_SUSU_DEBUG=1`: tempo (ms) que o laço passou esperando cada etapa. */
      waits?: ExportWaits;
    }
  | { type: "done"; frames: number }
  | { type: "cancelled" }
  | { type: "error"; message: string };

export type ExportWaits = Record<"video" | "image" | "encode" | "audio", number>;

/** Pedaço do MP4 enviado pelo worker pelo `MessagePort` (escrita posicional). */
export interface ChunkMessage {
  id: number;
  position: number;
  data: Uint8Array;
}

export type ChunkAck = { id: number; error?: string };
