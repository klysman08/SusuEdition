import { describe, expect, it } from "vitest";

import type { AudioAnalysis } from "@/engine/audio";

import { createClip, createMusicStore, type MusicClip, type MusicTrack } from "./store";

const analysis = (durationSec: number, bpm: number | null = null): AudioAnalysis => ({
  durationSec,
  sourceRate: 44_100,
  channels: 2,
  peaks: new Array<number>(100).fill(0.5),
  bpm,
  beatsPerBar: 4,
  beats:
    bpm === null
      ? []
      : Array.from({ length: Math.floor((durationSec * bpm) / 60) }, (_, i) => ({
          timeSec: (i * 60) / bpm,
          strength: 1,
          position: i % 4,
          energy: 0.5,
        })),
});

const track = (id: string): MusicTrack => ({
  id,
  name: `${id}.mp3`,
  uri: `/m/${id}.mp3`,
  size: 1,
  url: `susu://${id}`,
});

const ready = (id: string, durationSec: number, inSec = 0, outSec = durationSec, patch: Partial<MusicClip> = {}) =>
  createClip(track(id), {
    clipId: `c-${id}`,
    status: "ready",
    analysis: analysis(durationSec),
    selection: { inSec, outSec },
    join: { kind: "cut", durationSec: 2 },
    ...patch,
  });

describe("createMusicStore", () => {
  it("com um áudio só, a música é ele mesmo", () => {
    const store = createMusicStore();
    const clip = ready("a", 60, 5, 35);
    store.getState().setClips([clip]);
    const s = store.getState();
    expect(s.status).toBe("ready");
    expect(s.track).toBe(clip.track);
    expect(s.analysis).toBe(clip.analysis);
    expect(s.selection).toBe(clip.selection);
    expect(s.tempo).toEqual([]);
  });

  it("junta só os áudios prontos; os outros não derrubam a música", () => {
    const store = createMusicStore();
    const bad = createClip(track("x"), { status: "error", error: "sumiu" });
    store.getState().setClips([ready("a", 30), createClip(track("b")), bad, ready("c", 20)]);
    const s = store.getState();
    expect(s.status).toBe("ready");
    expect(s.error).toBe("sumiu");
    expect(s.parts.map((p) => p.mediaId)).toEqual(["a", "c"]);
    expect(s.selection).toEqual({ inSec: 0, outSec: 50 });
  });

  it("não refaz a música quando nada que toca mudou", () => {
    const store = createMusicStore();
    const loading = createClip(track("b"));
    store.getState().setClips([ready("a", 30), loading]);
    const { parts, analysis: composed } = store.getState();
    store.getState().patchClip(loading.clipId, { status: "error", error: "x" });
    expect(store.getState().parts).toBe(parts);
    expect(store.getState().analysis).toBe(composed);
  });

  it("duplica logo depois do original e troca a ordem", () => {
    const store = createMusicStore();
    store.getState().setClips([ready("a", 30), ready("b", 20)]);
    const id = store.getState().duplicateClip("c-a")!;
    expect(store.getState().clips.map((c) => c.track.id)).toEqual(["a", "a", "b"]);
    expect(store.getState().clips[1]!.clipId).toBe(id);
    store.getState().moveClip("c-b", -1);
    expect(store.getState().clips.map((c) => c.clipId)).toEqual(["c-a", "c-b", id]);
    store.getState().moveClip("c-a", -1);
    expect(store.getState().clips[0]!.clipId).toBe("c-a");
  });

  it("o trecho da música inteira mexe no começo do primeiro e no fim do último", () => {
    const store = createMusicStore();
    store.getState().setClips([ready("a", 30, 5, 25), ready("b", 60, 10, 30)]);
    expect(store.getState().selection).toEqual({ inSec: 5, outSec: 45 });
    store.getState().setSelection({ inSec: 2, outSec: 60 });
    expect(store.getState().clips.map((c) => c.selection)).toEqual([
      { inSec: 2, outSec: 25 },
      { inSec: 10, outSec: 45 },
    ]);
    expect(store.getState().selection).toEqual({ inSec: 2, outSec: 60 });
  });

  it("completa até a duração pedida, repetindo os áudios com ids novos", () => {
    const store = createMusicStore();
    store.getState().setClips([ready("a", 30), ready("b", 20)]);
    store.getState().fillTo(100);
    const { clips, selection } = store.getState();
    expect(clips.length).toBeGreaterThan(3);
    expect(new Set(clips.map((c) => c.clipId)).size).toBe(clips.length);
    expect(selection!.outSec - selection!.inSec).toBeGreaterThanOrEqual(100);
  });
});
