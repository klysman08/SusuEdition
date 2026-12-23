import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MusicDeck, type DeckPart } from "./music-deck";

/** Demora do aparelho simulado entre o play() e o som sair, por início. */
let latencies: number[] = [];

/** <audio> de um aparelho lento: a posição só anda depois de `latency`. */
class FakeAudio {
  static all: FakeAudio[] = [];
  volume = 1;
  paused = true;
  seeking = false;
  readyState = 4;
  src = "";
  preload = "";
  crossOrigin = "";
  private rate = 1;
  private base = 0;
  private since = 0;
  constructor() {
    FakeAudio.all.push(this);
  }
  private sync() {
    const now = performance.now() / 1000;
    if (!this.paused) this.base += Math.max(0, now - this.since) * this.rate;
    this.since = Math.max(this.since, now);
  }
  get currentTime() {
    this.sync();
    return this.base;
  }
  set currentTime(t: number) {
    this.sync();
    this.base = t;
  }
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(r: number) {
    this.sync();
    this.rate = r;
  }
  play() {
    this.paused = false;
    this.since = performance.now() / 1000 + (latencies.shift() ?? 0);
    return Promise.resolve();
  }
  pause() {
    this.sync();
    this.paused = true;
  }
  removeAttribute() {}
  load() {}
}

const part = (clipId: string, startSec: number, endSec: number, fileInSec: number, fade = 2): DeckPart => ({
  clipId,
  mediaId: clipId,
  url: `susu://${clipId}`,
  startSec,
  endSec,
  fileInSec,
  fadeInSec: startSec > 0 ? fade : 0,
  fadeOutSec: fade,
});

/** Toca de `from` a `to` a 50 quadros/s (o relógio simulado só conta ms inteiros) e chama `each` a cada um. */
function run(deck: MusicDeck, from: number, to: number, each: (at: number) => void) {
  for (let at = from, first = true; at < to; at += 0.02, first = false) {
    deck.sync(at, 1, true, first);
    each(at);
    vi.advanceTimersByTime(20);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  FakeAudio.all = [];
  vi.stubGlobal("Audio", FakeAudio);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("MusicDeck", () => {
  it.each([0.02, 0.25, 0.4])("no cruzamento, os dois áudios andam juntos (demora de %s s)", (latency) => {
    latencies = [0, latency];
    const deck = new MusicDeck();
    deck.setParts([part("a", 0, 10, 0), part("b", 8, 20, 3)]);
    const [a, b] = FakeAudio.all as [FakeAudio, FakeAudio];
    let worst = 0;
    run(deck, 5, 9.9, (at) => {
      if (at < 8) expect(b.volume).toBe(0.001); // inaudível, mas com a saída de som ligada
      if (at > 8.1) worst = Math.max(worst, Math.abs(b.currentTime - (at - 8 + 3)));
      expect(a.paused).toBe(false);
    });
    expect(worst).toBeLessThan(0.04);
    expect(b.playbackRate).toBe(1);
  });

  it("para o áudio que acabou e o reusa para o seguinte", () => {
    latencies = [];
    const deck = new MusicDeck();
    deck.setParts([part("a", 0, 5, 0, 0.1), part("b", 5, 10, 2, 0.1), part("c", 10, 15, 2, 0.1)]);
    const [first] = FakeAudio.all as [FakeAudio, FakeAudio];
    run(deck, 4, 5.5, () => {});
    expect(first.src).toBe("susu://c");
    expect(first.paused).toBe(true);
    run(deck, 9.5, 10.5, () => {});
    expect(first.paused).toBe(false);
    expect(deck.clock(10.5)!.position).toBeCloseTo(10.5, 1);
  });

  it("pausar no meio de uma correção devolve a velocidade normal", () => {
    latencies = [0, 0.5];
    const deck = new MusicDeck();
    deck.setParts([part("a", 0, 10, 0), part("b", 8, 20, 3)]);
    const b = FakeAudio.all[1]!;
    let changed = false;
    run(deck, 6, 9, () => {
      if (b.playbackRate === 1 || changed) return;
      changed = true;
      deck.pause();
      expect(b.playbackRate).toBe(1);
      expect(b.paused).toBe(true);
    });
    expect(changed).toBe(true);
  });
});
