import { createStore } from "zustand/vanilla";

/** Preferências de visualização da faixa do tempo (por dispositivo, não por projeto). */
export interface TimelineUiState {
  /** Altura da faixa de áudio (px). */
  audioHeight: number;
  /** 1 = o vídeo inteiro cabe na largura. */
  zoom: number;
  /** Repetir a prévia ao chegar no fim. */
  loop: boolean;
  setAudioHeight: (px: number) => void;
  setZoom: (zoom: number) => void;
  setLoop: (loop: boolean) => void;
}

export const AUDIO_HEIGHT = { min: 24, max: 220, default: 56 } as const;
export const ZOOM = { min: 1, max: 24 } as const;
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
  setAudioHeight: (px) => {
    set({ audioHeight: Math.round(clamp(px, AUDIO_HEIGHT.min, AUDIO_HEIGHT.max)) });
    save(get());
  },
  setZoom: (zoom) => set({ zoom: clamp(zoom, ZOOM.min, ZOOM.max) }),
  setLoop: (loop) => {
    set({ loop });
    save(get());
  },
}));
