import { createStore } from "zustand/vanilla";

/** Preferências de visualização da faixa do tempo (por dispositivo, não por projeto). */
export interface TimelineUiState {
  /** Altura da faixa de áudio (px). */
  audioHeight: number;
  /**
   * Multiplicador da escala base. Desktop: 1 = o vídeo inteiro cabe na largura. Celular:
   * 1 = escala mínima de toque; abaixo de 1 até o vídeo caber (ver `minZoom`).
   */
  zoom: number;
  /** Menor zoom útil agora (a faixa informa: no celular, o zoom em que o vídeo cabe). */
  minZoom: number;
  /** Repetir a prévia ao chegar no fim. */
  loop: boolean;
  setAudioHeight: (px: number) => void;
  setZoom: (zoom: number) => void;
  setMinZoom: (min: number) => void;
  setLoop: (loop: boolean) => void;
}

export const AUDIO_HEIGHT = { min: 24, max: 220, default: 56 } as const;
export const ZOOM = { max: 24 } as const;
const KEY = "susu.timelineUi";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Saved = Pick<TimelineUiState, "audioHeight" | "loop">;

function load(): Saved & { zoom: number } {
  const out = { audioHeight: AUDIO_HEIGHT.default as number, loop: false, zoom: 1 };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { audioHeight?: unknown; loop?: unknown };
    if (typeof raw.audioHeight === "number")
      out.audioHeight = clamp(raw.audioHeight, AUDIO_HEIGHT.min, AUDIO_HEIGHT.max);
    if (typeof raw.loop === "boolean") out.loop = raw.loop;
  } catch {
    // preferências ilegíveis: usa o padrão
  }
  return out;
}

function save(state: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ audioHeight: state.audioHeight, loop: state.loop }));
  } catch {
    // sem armazenamento: vale só para esta sessão
  }
}

export const timelineUi = createStore<TimelineUiState>()((set, get) => ({
  ...load(),
  minZoom: 1,
  setAudioHeight: (px) => {
    set({ audioHeight: Math.round(clamp(px, AUDIO_HEIGHT.min, AUDIO_HEIGHT.max)) });
    save(get());
  },
  setZoom: (zoom) => set({ zoom: clamp(zoom, get().minZoom, ZOOM.max) }),
  setMinZoom: (min) => {
    const minZoom = clamp(min, 0.01, 1);
    if (minZoom !== get().minZoom) set({ minZoom, zoom: clamp(get().zoom, minZoom, ZOOM.max) });
  },
  setLoop: (loop) => {
    set({ loop });
    save(get());
  },
}));
