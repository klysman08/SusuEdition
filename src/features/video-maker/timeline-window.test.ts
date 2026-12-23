import { describe, expect, it } from "vitest";

import { pageAt, timelineWindow, visibleRange } from "./timeline-window";

describe("timelineWindow", () => {
  it("cobre sempre a tela visível, com folga dos dois lados", () => {
    const viewW = 443;
    const contentW = 13_440;
    for (let scroll = -221; scroll < contentW; scroll += 37) {
      const { from, to } = timelineWindow(pageAt(scroll, viewW), viewW, contentW);
      expect(from).toBeLessThanOrEqual(Math.max(0, scroll - viewW / 2));
      expect(to).toBeGreaterThanOrEqual(Math.min(contentW, scroll + 1.5 * viewW));
    }
  });

  it("não passa do conteúdo e tem tamanho limitado", () => {
    expect(timelineWindow(-1, 400, 1000)).toEqual({ from: 0, to: 800 });
    expect(timelineWindow(3, 400, 1000)).toEqual({ from: 200, to: 1000 });
    const { from, to } = timelineWindow(20, 400, 100_000);
    expect(to - from).toBe(1400);
    // Rolagem antiga depois de o conteúdo encolher: trecho vazio, nunca invertido.
    expect(timelineWindow(500, 400, 1000)).toEqual({ from: 1000, to: 1000 });
  });
});

describe("visibleRange", () => {
  const segments = Array.from({ length: 200 }, (_, i) => ({ startSec: i * 2, durationSec: 2 }));

  it("inclui os segmentos cortados pelas bordas", () => {
    expect(visibleRange(segments, 5, 9)).toEqual([2, 5]);
    expect(visibleRange(segments, 0, 1)).toEqual([0, 1]);
    expect(visibleRange(segments, 397, 1000)).toEqual([198, 200]);
  });

  it("fica vazio fora do vídeo ou sem mídias", () => {
    expect(visibleRange(segments, 500, 600)).toEqual([200, 200]);
    expect(visibleRange([], 0, 10)).toEqual([0, 0]);
  });
});
