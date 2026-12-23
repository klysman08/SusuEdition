import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioAnalysis } from "@/engine/audio";
import type { MediaBackend, RegisterOutcome } from "@/platform/media";

import { addMusicFiles, loadMusic, restoreMusic } from "./load-music";
import { createMusicStore } from "./store";

vi.mock("./audio-fallback", () => ({
  analyzeAudioWithFallback: (backend: MediaBackend, id: string) => backend.analyzeAudio(id),
}));

const analysis: AudioAnalysis = {
  durationSec: 60,
  sourceRate: 44_100,
  channels: 2,
  peaks: [0.5, 0.5],
  bpm: null,
  beatsPerBar: 4,
  beats: [],
};
const ok = (id: string, kind: "audio" | "image" | "unknown" = "audio"): RegisterOutcome => ({
  status: "ok",
  id,
  uri: `content://${id}`,
  name: `${id}.m4a`,
  kind,
  mime: "audio/mp4",
  size: 1,
  modifiedMs: 0,
});
const gone = (uri: string): RegisterOutcome => ({ status: "error", uri, error: "sem acesso" });

function backendWith(outcomes: RegisterOutcome[], bad: readonly string[] = []) {
  return {
    register: vi.fn(() => Promise.resolve(outcomes)),
    reopen: vi.fn(() => Promise.resolve(outcomes)),
    mediaUrl: (id: string) => `susu://${id}`,
    analyzeAudio: vi.fn((id: string) =>
      bad.includes(id) ? Promise.reject(new Error("não decodifica")) : Promise.resolve(analysis),
    ),
  } as unknown as MediaBackend;
}
const picked = [{ type: "native", uri: "x" }] as const;

describe("carregar música", () => {
  let store = createMusicStore();
  beforeEach(() => {
    store = createMusicStore();
  });
  const names = () => store.getState().clips.map((c) => `${c.track.id}:${c.status}`);

  it("vários arquivos entram na ordem; o que falha não impede os outros", async () => {
    const result = await loadMusic(store, backendWith([ok("a"), ok("b"), ok("c")], ["b"]), [...picked]);
    expect(result).toBe("error");
    expect(names()).toEqual(["a:ready", "b:error", "c:ready"]);
    expect(store.getState().parts.map((p) => p.mediaId)).toEqual(["a", "c"]);
  });

  it("o que não é áudio sai da faixa com um aviso", async () => {
    const result = await loadMusic(store, backendWith([ok("a"), ok("doc", "unknown"), ok("foto", "image")], ["doc"]), [
      ...picked,
    ]);
    expect(result).toBe("unsupported");
    expect(names()).toEqual(["a:ready"]);
  });

  it("trocar um áudio mantém a posição e a emenda", async () => {
    const backend = backendWith([ok("a"), ok("b"), ok("c")]);
    await loadMusic(store, backend, [...picked]);
    const middle = store.getState().clips[1]!.clipId;
    store.getState().setJoin(middle, { kind: "whoosh" });
    const file = { id: "novo", name: "novo.mp3", size: 1, kind: "audio" } as const;
    await addMusicFiles(store, backend, [file], { replace: middle });
    expect(names()).toEqual(["a:ready", "novo:ready", "c:ready"]);
    expect(store.getState().clips[1]!.join.kind).toBe("whoosh");
  });

  it("a mesma música duas vezes só é analisada uma", async () => {
    const backend = backendWith([ok("a")]);
    await loadMusic(store, backend, [...picked]);
    await loadMusic(store, backend, [...picked]);
    expect(names()).toEqual(["a:ready", "a:ready"]);
    expect(backend.analyzeAudio).toHaveBeenCalledTimes(1);
  });

  it("reabrir um projeto devolve trechos e emendas, e guarda o trecho do arquivo que sumiu", async () => {
    const saved = ["a", "b"].map((id, i) => ({
      id,
      uri: `content://${id}`,
      name: id,
      size: 1,
      selection: { inSec: 5 + i, outSec: 25 },
      join: { kind: "fade", durationSec: 3 } as const,
    }));
    const backend = backendWith([ok("a"), gone("content://b")]);
    const result = await restoreMusic(store, backend, { clips: saved, snapToBeats: false });
    expect(result).toBe("error");
    expect(names()).toEqual(["a:ready", "b:error"]);
    const { clips, restoring, snapToBeats } = store.getState();
    expect(clips.map((c) => c.selection)).toEqual([
      { inSec: 5, outSec: 25 },
      { inSec: 6, outSec: 25 },
    ]);
    expect(clips[1]!.join).toEqual({ kind: "fade", durationSec: 3 });
    expect([restoring, snapToBeats]).toEqual([false, false]);
  });
});
