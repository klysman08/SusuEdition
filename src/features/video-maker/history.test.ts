import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioAnalysis } from "@/engine/audio";
import { createClip, type MusicClip } from "@/features/music";
import type * as Media from "@/platform/media";

const backend = vi.hoisted(() => ({
  reopen: vi.fn(() => Promise.resolve([])),
  unregister: vi.fn(() => Promise.resolve()),
  mediaUrl: (id: string) => `susu://${id}`,
}));
vi.mock("@/platform/media", async (original) => ({
  ...(await original<typeof Media>()),
  getMediaBackend: () => Promise.resolve(backend),
}));

import { absorbMusic, historyStore, redo, resetHistory, undo } from "./history";
import { videoMusicStore, videoProjectStore } from "./store";

const analysis: AudioAnalysis = {
  durationSec: 60,
  sourceRate: 44_100,
  channels: 2,
  peaks: [0.5, 0.5],
  bpm: null,
  beatsPerBar: 4,
  beats: [],
};
const clip = (id: string, patch: Partial<MusicClip> = {}): MusicClip =>
  createClip(
    { id, name: `${id}.mp3`, uri: `/m/${id}.mp3`, size: 1, url: `susu://${id}` },
    { clipId: `c-${id}`, status: "ready", analysis, selection: { inSec: 0, outSec: 30 }, ...patch },
  );
const ids = () => videoMusicStore.getState().clips.map((c) => c.track.id);
/** Deixa passar o intervalo que agrupa mudanças seguidas. */
const settle = () => vi.advanceTimersByTime(1000);

beforeEach(() => {
  vi.useFakeTimers();
  videoMusicStore.getState().clear();
  videoProjectStore.setState({ markers: [] });
  resetHistory();
  backend.reopen.mockClear();
});

describe("desfazer na música", () => {
  it("adicionar, cortar e tirar um áudio voltam, reabrindo o arquivo que saiu", async () => {
    const music = videoMusicStore.getState();
    music.setClips([clip("a")]);
    settle();
    music.setClips([...videoMusicStore.getState().clips, clip("b")]);
    settle();
    music.patchClip("c-b", { selection: { inSec: 5, outSec: 20 } });
    settle();
    music.removeClip("c-b");
    settle();
    expect(ids()).toEqual(["a"]);

    await undo();
    expect(videoMusicStore.getState().clips[1]!.selection).toEqual({ inSec: 5, outSec: 20 });
    expect(backend.reopen).toHaveBeenCalledWith([{ id: "b", uri: "/m/b.mp3" }]);
    await undo();
    expect(videoMusicStore.getState().clips[1]!.selection).toEqual({ inSec: 0, outSec: 30 });
    await undo();
    expect(ids()).toEqual(["a"]);
    await redo();
    expect(ids()).toEqual(["a", "b"]);
  });

  it("trocar um áudio por outro é um passo só, com os marcadores de antes", async () => {
    const music = videoMusicStore.getState();
    music.setClips([clip("a")]);
    videoProjectStore.setState({ markers: [4, 9] });
    settle();
    const next = clip("b", { status: "loading", analysis: null, selection: null });
    music.setClips([next]);
    settle();
    expect(videoProjectStore.getState().markers).toEqual([]);
    music.patchClip("c-b", { status: "ready", analysis, selection: { inSec: 0, outSec: 30 } });
    settle();

    await undo();
    expect(ids()).toEqual(["a"]);
    expect(videoProjectStore.getState().markers).toEqual([4, 9]);
  });

  it("os marcadores acompanham o áudio que muda de lugar", () => {
    const music = videoMusicStore.getState();
    music.setSnapToBeats(false);
    const cut = { kind: "cut", durationSec: 2 } as const;
    music.setClips([clip("a", { join: cut }), clip("b", { join: cut })]);
    videoProjectStore.setState({ markers: [10, 40] });
    music.moveClip("c-b", -1);
    expect(videoProjectStore.getState().markers).toEqual([10, 40]);
    music.removeClip("c-b");
    expect(videoProjectStore.getState().markers).toEqual([10]);
  });

  it("a música de um projeto reaberto não conta como edição", async () => {
    const music = videoMusicStore.getState();
    const waiting = { status: "loading", analysis: null, selection: null } as const;
    videoProjectStore.setState({ markers: [12] });
    music.setClips([clip("a", waiting), clip("b", waiting)], true);
    resetHistory();
    music.patchClip("c-a", { status: "ready", analysis, selection: { inSec: 0, outSec: 30 } });
    settle();
    music.patchClip("c-b", { status: "ready", analysis, selection: { inSec: 0, outSec: 30 } });
    music.setClips(videoMusicStore.getState().clips, false);
    absorbMusic();
    settle();
    expect(historyStore.getState().canUndo).toBe(false);
    expect(videoProjectStore.getState().markers).toEqual([12]);
    await undo();
    expect(ids()).toEqual(["a", "b"]);
  });

  it("um áudio com erro continua no lugar dele", async () => {
    const music = videoMusicStore.getState();
    const broken = clip("x", { status: "error", analysis: null, selection: null });
    music.setClips([clip("a"), broken, clip("b")]);
    settle();
    music.patchClip("c-b", { selection: { inSec: 1, outSec: 9 } });
    settle();
    await undo();
    expect(ids()).toEqual(["a", "x", "b"]);
  });
});
