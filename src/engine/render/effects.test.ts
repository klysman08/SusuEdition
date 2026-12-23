import { describe, expect, it } from "vitest";

import {
  DEFAULT_VIDEO_EFFECTS,
  FLASH_MIN_GAP_SEC,
  frameEffects,
  hasEffects,
  lastBeatIndex,
  usesBeats,
} from "./effects";

const beatsAt = (bpm: number, count = 60) =>
  Array.from({ length: count }, (_, i) => ({ timeSec: 1 + (i * 60) / bpm, strength: 1 }));

describe("lastBeatIndex", () => {
  it("acha a batida mais recente", () => {
    const beats = beatsAt(120);
    expect(lastBeatIndex(beats, 0.9)).toBe(-1);
    expect(lastBeatIndex(beats, 1)).toBe(0);
    expect(lastBeatIndex(beats, 1.49)).toBe(0);
    expect(lastBeatIndex(beats, 1.5)).toBe(1);
    expect(lastBeatIndex(beats, 1000)).toBe(59);
    expect(lastBeatIndex([], 3)).toBe(-1);
  });
});

describe("frameEffects", () => {
  it("sem efeitos não pede passe final", () => {
    expect(frameEffects(DEFAULT_VIDEO_EFFECTS, beatsAt(120), 2)).toMatchObject({ grain: 0, chroma: 0, flash: 0 });
    expect(hasEffects(DEFAULT_VIDEO_EFFECTS)).toBe(false);
    expect(hasEffects({ ...DEFAULT_VIDEO_EFFECTS, grain: 0.2 })).toBe(true);
    expect(usesBeats({ ...DEFAULT_VIDEO_EFFECTS, grain: 1, letterbox: 0.1 })).toBe(false);
    expect(usesBeats({ ...DEFAULT_VIDEO_EFFECTS, chroma: 0.1 })).toBe(true);
  });

  it("o clarão salta na batida e some antes da próxima", () => {
    const e = { ...DEFAULT_VIDEO_EFFECTS, beatFlash: 1 };
    const beats = beatsAt(100);
    const on = frameEffects(e, beats, 1).flash!;
    expect(on).toBeGreaterThan(0.4);
    expect(on).toBeLessThanOrEqual(0.55);
    expect(frameEffects(e, beats, 1.55).flash!).toBeLessThan(on * 0.05);
    expect(frameEffects(e, beats, 0.5).flash).toBe(0);
  });

  it("nunca passa de três clarões por segundo, mesmo em ritmos rápidos", () => {
    const e = { ...DEFAULT_VIDEO_EFFECTS, beatFlash: 1 };
    // O último caso é irregular: 0,40 s, 0,30 s, 0,40 s…
    const uneven = Array.from({ length: 40 }, (_, i) => ({
      timeSec: 1 + Math.floor(i / 2) * 0.7 + (i % 2) * 0.4,
      strength: 1,
    }));
    const songs = [...[90, 128, 174, 200, 320, 600].map((bpm) => beatsAt(bpm)), uneven];
    for (const [song, beats] of songs.entries()) {
      const end = beats.at(-1)!.timeSec;
      const starts: number[] = [];
      let prev = 0;
      for (let t = 0; t < end; t += 1 / 240) {
        const v = frameEffects(e, beats, t).flash!;
        if (v > prev + 0.05) starts.push(t);
        prev = v;
      }
      for (let i = 1; i < starts.length; i++)
        expect(starts[i]! - starts[i - 1]!, `música ${song}`).toBeGreaterThan(FLASH_MIN_GAP_SEC - 0.02);
      expect(starts.length).toBeGreaterThan(3);
    }
  });

  it("o grão muda 24 vezes por segundo e é igual no mesmo instante", () => {
    const e = { ...DEFAULT_VIDEO_EFFECTS, grain: 1 };
    const seeds = new Set(Array.from({ length: 60 }, (_, i) => frameEffects(e, [], i / 60).grainSeed));
    expect(seeds.size).toBe(24);
    expect(frameEffects(e, [], 3.21)).toEqual(frameEffects(e, [], 3.21));
  });
});
