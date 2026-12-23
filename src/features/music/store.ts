import { createStore, type StoreApi } from "zustand/vanilla";

import {
  clampSelection,
  composeMusic,
  DEFAULT_MUSIC_JOIN,
  fillMusic,
  type AudioAnalysis,
  type MusicComposite,
  type MusicJoin,
  type MusicPart,
  type PlaylistClip,
  type Selection,
} from "@/engine/audio";
import type { TempoSection } from "@/engine/timeline";
import { trackMediaUsage } from "@/platform/media/usage";

export interface MusicTrack {
  id: string;
  name: string;
  /** Caminho/URI do arquivo original (guardado no projeto salvo). */
  uri?: string;
  size: number;
  /** URL reproduzível pelo WebView (`susu://media/<id>` ou blob:). */
  url: string;
}

/** Um áudio da faixa de música. O mesmo arquivo pode aparecer mais de uma vez. */
export interface MusicClip {
  clipId: string;
  track: MusicTrack;
  status: "loading" | "ready" | "error";
  error?: string;
  analysis: AudioAnalysis | null;
  /** Trecho usado, em tempo do arquivo. */
  selection: Selection | null;
  /** Como entra depois do áudio anterior (sem efeito no primeiro). */
  join: MusicJoin;
}

export type ReadyClip = MusicClip & { status: "ready"; analysis: AudioAnalysis; selection: Selection };

export const isReady = (c: MusicClip): c is ReadyClip =>
  c.status === "ready" && c.analysis !== null && c.selection !== null;

export type MusicStatus = "idle" | "loading" | "ready" | "error";

/**
 * A música do vídeo como uma só: os áudios prontos já emendados. É o que a timeline, a
 * prévia e a exportação usam; o eixo de tempo é o da música (ver `engine/audio/playlist`).
 */
interface ComposedMusic {
  /** Primeiro áudio da faixa. */
  track: MusicTrack | null;
  /** `ready` assim que há um áudio pronto, mesmo com outros carregando. */
  status: MusicStatus;
  error?: string;
  analysis: AudioAnalysis | null;
  selection: Selection | null;
  parts: readonly MusicPart[];
  tempo: readonly TempoSection[];
}

export interface MusicState extends ComposedMusic {
  clips: readonly MusicClip[];
  /** "Grudar" nas batidas as bordas dos trechos e as emendas entre áudios. */
  snapToBeats: boolean;
  /** Reabrindo a música de um projeto salvo: a faixa ainda está incompleta. */
  restoring: boolean;

  setClips: (clips: readonly MusicClip[], restoring?: boolean) => void;
  patchClip: (clipId: string, patch: Partial<Omit<MusicClip, "clipId">>) => void;
  removeClip: (clipId: string) => void;
  /** Põe uma cópia logo depois do áudio e devolve o id dela. */
  duplicateClip: (clipId: string) => string | null;
  moveClip: (clipId: string, delta: -1 | 1) => void;
  setJoin: (clipId: string, join: Partial<MusicJoin>) => void;
  /** Trecho da música inteira: muda o começo do primeiro áudio e o fim do último. */
  setSelection: (selection: Selection) => void;
  /** Estica ou repete a música até durar `targetSec`. */
  fillTo: (targetSec: number) => void;
  setSnapToBeats: (on: boolean) => void;
  clear: () => void;
}

export type MusicStore = StoreApi<MusicState>;

export const newClipId = (): string => crypto.randomUUID();

export function createClip(track: MusicTrack, patch: Partial<MusicClip> = {}): MusicClip {
  return {
    clipId: newClipId(),
    track,
    status: "loading",
    analysis: null,
    selection: null,
    join: DEFAULT_MUSIC_JOIN,
    ...patch,
  };
}

const toPlaylist = (c: ReadyClip): PlaylistClip & { source: ReadyClip } => ({
  clipId: c.clipId,
  mediaId: c.track.id,
  analysis: c.analysis,
  selection: c.selection,
  join: c.join,
  source: c,
});

const EMPTY: Pick<ComposedMusic, "analysis" | "selection" | "parts" | "tempo"> = {
  analysis: null,
  selection: null,
  parts: [],
  tempo: [],
};

function statusOf(clips: readonly MusicClip[]): MusicStatus {
  if (clips.length === 0) return "idle";
  if (clips.some(isReady)) return "ready";
  return clips.some((c) => c.status === "loading") ? "loading" : "error";
}

export function createMusicStore(): MusicStore {
  const store = createStore<MusicState>()((set, get) => {
    /** Aplica uma mudança e recompõe a música só quando um áudio pronto mudou. */
    const update = (change: { clips?: readonly MusicClip[]; snapToBeats?: boolean; restoring?: boolean }) => {
      const state = get();
      const clips = change.clips ?? state.clips;
      const snap = change.snapToBeats ?? state.snapToBeats;
      const ready = clips.filter(isReady);
      const before = state.clips.filter(isReady);
      const same =
        snap === state.snapToBeats && ready.length === before.length && ready.every((c, i) => c === before[i]);
      let composed = {};
      if (!same) {
        const music: MusicComposite | null = composeMusic(ready.map(toPlaylist), snap);
        composed = music ?? EMPTY;
      }
      set({
        ...change,
        ...composed,
        track: clips[0]?.track ?? null,
        status: statusOf(clips),
        error: clips.find((c) => c.status === "error")?.error,
      });
    };
    const edit = (clipId: string, fn: (clip: MusicClip) => MusicClip) => {
      const { clips } = get();
      if (clips.some((c) => c.clipId === clipId))
        update({ clips: clips.map((c) => (c.clipId === clipId ? fn(c) : c)) });
    };

    return {
      clips: [],
      snapToBeats: true,
      restoring: false,
      track: null,
      status: "idle",
      ...EMPTY,

      setClips: (clips, restoring = get().restoring) => update({ clips, restoring }),
      patchClip: (clipId, patch) => edit(clipId, (c) => ({ ...c, ...patch })),
      removeClip: (clipId) => update({ clips: get().clips.filter((c) => c.clipId !== clipId) }),
      duplicateClip: (clipId) => {
        const { clips } = get();
        const at = clips.findIndex((c) => c.clipId === clipId);
        const clip = clips[at];
        if (!clip || !isReady(clip)) return null;
        const copy = { ...clip, clipId: newClipId(), join: DEFAULT_MUSIC_JOIN };
        update({ clips: [...clips.slice(0, at + 1), copy, ...clips.slice(at + 1)] });
        return copy.clipId;
      },
      moveClip: (clipId, delta) => {
        const clips = get().clips.slice();
        const at = clips.findIndex((c) => c.clipId === clipId);
        const to = at + delta;
        if (at < 0 || to < 0 || to >= clips.length) return;
        [clips[at], clips[to]] = [clips[to]!, clips[at]!];
        update({ clips });
      },
      setJoin: (clipId, join) => edit(clipId, (c) => ({ ...c, join: { ...c.join, ...join } })),
      setSelection: (selection) => {
        const { clips, selection: current } = get();
        const ready = clips.filter(isReady);
        const first = ready[0];
        const last = ready.at(-1);
        if (!first || !last || !current) return;
        const grow = selection.outSec - current.outSec;
        update({
          clips: clips.map((c) => {
            if (c !== first && c !== last) return c;
            const { inSec, outSec } = (c as ReadyClip).selection;
            const next = {
              inSec: c === first ? selection.inSec : inSec,
              outSec: c === last ? (first === last ? selection.outSec : outSec + grow) : outSec,
            };
            return { ...c, selection: clampSelection(next, (c as ReadyClip).analysis.durationSec) };
          }),
        });
      },
      fillTo: (targetSec) => {
        const { clips, snapToBeats } = get();
        const filled = fillMusic(clips.filter(isReady).map(toPlaylist), targetSec, snapToBeats, (c) => ({
          ...c,
          clipId: newClipId(),
          join: DEFAULT_MUSIC_JOIN,
        }));
        const next = filled.map(({ source, clipId, selection, join }): MusicClip =>
          clipId === source.clipId && selection === source.selection ? source : { ...source, clipId, selection, join },
        );
        update({ clips: [...next, ...clips.filter((c) => !isReady(c))] });
      },
      setSnapToBeats: (snapToBeats) => update({ snapToBeats }),
      clear: () => update({ clips: [], restoring: false }),
    };
  });
  trackMediaUsage(() => store.getState().clips.map((c) => c.track.id));
  return store;
}
