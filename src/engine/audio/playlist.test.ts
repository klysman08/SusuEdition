import { describe, expect, it } from "vitest";

import type { AudioAnalysis } from "./index";
import {
  composeMusic,
  fillMusic,
  moveWithMusic,
  musicCues,
  partGainAt,
  partIndexAt,
  type MusicJoin,
  type PlaylistClip,
} from "./playlist";

/** Música com batida constante a partir de `offset`, compasso 4/4 e volume `level`. */
function song(durationSec: number, bpm: number, offset = 0, level = 1): AudioAnalysis {
  const period = 60 / bpm;
  const beats = [];
  for (let i = 0; offset + i * period < durationSec; i++) {
    beats.push({ timeSec: offset + i * period, strength: 1, position: i % 4, energy: 0.5 });
  }
  return {
    durationSec,
    sourceRate: 44_100,
    channels: 2,
    peaks: new Array<number>(400).fill(level),
    bpm,
    beatsPerBar: 4,
    beats,
  };
}

const speech = (durationSec: number): AudioAnalysis => ({ ...song(durationSec, 120), bpm: null, beats: [] });

let seq = 0;
function clip(
  analysis: AudioAnalysis,
  inSec: number,
  outSec: number,
  join: Partial<MusicJoin> = {},
  id = `c${++seq}`,
): PlaylistClip {
  return {
    clipId: id,
    mediaId: `m-${id}`,
    analysis,
    selection: { inSec, outSec },
    join: { kind: "crossfade", durationSec: 2, ...join },
  };
}
const lengthOf = (clips: PlaylistClip[], align = true) => {
  const { inSec, outSec } = composeMusic(clips, align)!.selection;
  return outSec - inSec;
};

describe("composeMusic", () => {
  it("um áudio só: eixo da música = tempo do arquivo, sem mudar nada", () => {
    const a = clip(song(60, 120), 10, 40);
    const music = composeMusic([a])!;
    expect(music.selection).toBe(a.selection);
    expect(music.analysis).toBe(a.analysis);
    expect(music.tempo).toEqual([]);
    expect(music.parts).toEqual([
      { clipId: a.clipId, mediaId: a.mediaId, startSec: 10, endSec: 40, fileInSec: 10, fadeInSec: 0, fadeOutSec: 0 },
    ]);
    expect(composeMusic([])).toBeNull();
  });

  it("cruzamento: os dois tocam juntos e a música encurta pelo tempo do cruzamento", () => {
    const music = composeMusic([clip(speech(60), 10, 40), clip(speech(50), 5, 25)], false)!;
    const [a, b] = music.parts;
    expect(b!.startSec).toBe(38);
    expect(b!.fileInSec).toBe(5);
    expect(music.selection).toEqual({ inSec: 10, outSec: 58 });
    expect(a!.fadeOutSec).toBe(2);
    expect(b!.fadeInSec).toBe(2);
    // Potência constante no meio e nas pontas.
    for (const at of [38.01, 38.5, 39, 39.5, 39.99]) {
      expect(partGainAt(a!, at) ** 2 + partGainAt(b!, at) ** 2).toBeCloseTo(1, 5);
    }
    // A sobra do último áudio (25 s de arquivo) continua disponível para esticar.
    expect(music.analysis.durationSec).toBe(83);
  });

  it("as outras emendas não sobrepõem os áudios", () => {
    for (const kind of ["cut", "fade", "whoosh", "impact"] as const) {
      const clips = [clip(speech(60), 0, 30), clip(speech(60), 0, 20, { kind })];
      const { parts, selection } = composeMusic(clips, false)!;
      expect(parts[1]!.startSec).toBe(30);
      expect(selection.outSec).toBe(50);
      expect(parts[1]!.cue).toBe(kind === "whoosh" || kind === "impact" ? kind : undefined);
      expect(partGainAt(parts[0]!, 15)).toBe(1);
      expect(partGainAt(parts[1]!, 40)).toBe(1);
    }
    const fade = composeMusic([clip(speech(60), 0, 30), clip(speech(60), 0, 20, { kind: "fade" })], false)!;
    expect(partGainAt(fade.parts[0]!, 29.9)).toBeLessThan(0.1);
    expect(partGainAt(fade.parts[1]!, 30.1)).toBeLessThan(0.1);
  });

  it("nunca deixa três áudios tocarem ao mesmo tempo, mesmo com trechos curtos", () => {
    const long = { durationSec: 8 };
    const clips = [clip(speech(60), 0, 20), clip(speech(60), 0, 2, long), clip(speech(60), 0, 20, long)];
    const { parts } = composeMusic(clips, false)!;
    expect(parts[2]!.startSec).toBeGreaterThan(parts[0]!.endSec);
  });

  it("alinhado: a contagem das batidas atravessa a emenda sem tropeço", () => {
    // 120 BPM; os trechos começam e terminam fora do compasso.
    for (const kind of ["cut", "crossfade", "whoosh"] as const) {
      const clips = [
        clip(song(60, 120, 0.2), 0.2, 30.5),
        clip(song(60, 120, 0.7), 3.1, 30, { kind, durationSec: 1.8 }),
      ];
      const { analysis, parts } = composeMusic(clips)!;
      const gaps = analysis.beats.slice(1).map((b, i) => b.timeSec - analysis.beats[i]!.timeSec);
      for (const g of gaps) expect(g).toBeCloseTo(0.5, 4);
      // O segundo áudio entra no tempo 1, em cima de uma batida do primeiro.
      const entry = parts[1]!.startSec;
      expect(((entry - 0.2) / 0.5) % 1).toBeCloseTo(0, 4);
      expect((parts[1]!.fileInSec - 0.7) % 2).toBeCloseTo(0, 4);
    }
  });

  it("guarda o andamento de cada música e marca a entrada como mudança de seção", () => {
    const { tempo, analysis, parts } = composeMusic([
      clip(song(60, 120), 0, 30),
      clip(song(60, 80), 0, 45, { kind: "cut" }),
    ])!;
    expect(tempo.map((s) => s.periodSec)).toEqual([0.5, 0.75]);
    expect(tempo[1]!.startSec).toBe(parts[1]!.startSec);
    const entry = analysis.beats.find((b) => b.timeSec >= parts[1]!.startSec - 1e-6)!;
    expect(entry.boundary).toBe(1);
    // O BPM mostrado é o da música que toca por mais tempo.
    expect(analysis.bpm).toBe(80);
  });

  it("junta as waveforms com o volume das emendas", () => {
    const { analysis } = composeMusic(
      [
        clip({ ...speech(30), peaks: [1, 1] }, 0, 30),
        clip({ ...speech(30), peaks: [0.4, 0.4] }, 0, 30, { kind: "cut" }),
      ],
      false,
    )!;
    const at = (t: number) => analysis.peaks[Math.floor((t / analysis.durationSec) * analysis.peaks.length)]!;
    expect(at(10)).toBeCloseTo(1);
    expect(at(45)).toBeCloseTo(0.4);
  });
});

describe("musicCues", () => {
  it("o golpe do efeito cai em cima da emenda, em tempo de vídeo", () => {
    const { parts } = composeMusic([clip(speech(60), 10, 40), clip(speech(60), 0, 20, { kind: "whoosh" })], false)!;
    const [cue] = musicCues(parts, 10, 60);
    expect(cue!.cutSec).toBe(30);
    expect(cue!.startSec).toBeLessThan(30);
    // Vídeo que termina antes da emenda: sem efeito.
    expect(musicCues(parts, 10, 35)).toEqual([]);
  });
});

describe("moveWithMusic", () => {
  it("os marcadores acompanham o áudio em que foram colocados", () => {
    const a = clip(speech(60), 10, 40, {}, "a");
    const b = clip(speech(60), 0, 20, { kind: "cut" }, "b");
    const before = composeMusic([a, b], false)!.parts; // b começa em 40
    const marks = [15, 45];
    const shorter = composeMusic([{ ...a, selection: { inSec: 10, outSec: 30 } }, b], false)!.parts;
    expect(moveWithMusic(marks, before, shorter)).toEqual([15, 35]);
    // Trocados de ordem: b passa a ditar o eixo.
    const swapped = composeMusic([b, { ...a, join: b.join }], false)!.parts;
    expect(moveWithMusic(marks, before, swapped)).toEqual([5, 25]);
    // Removido: o marcador dele some.
    expect(moveWithMusic(marks, before, composeMusic([a], false)!.parts)).toEqual([15]);
  });

  it("com um áudio só, mudar o trecho não mexe nos marcadores", () => {
    const a = clip(speech(60), 10, 40, {}, "a");
    const other = composeMusic([{ ...a, selection: { inSec: 20, outSec: 30 } }])!.parts;
    expect(moveWithMusic([2, 15, 55], composeMusic([a])!.parts, other)).toEqual([2, 15, 55]);
  });

  it("partIndexAt troca de dono no meio do cruzamento", () => {
    const { parts } = composeMusic([clip(speech(60), 0, 30), clip(speech(60), 0, 30)], false)!;
    expect(partIndexAt(parts, 28.9)).toBe(0);
    expect(partIndexAt(parts, 29.1)).toBe(1);
  });
});

describe("fillMusic", () => {
  const copy = (c: PlaylistClip): PlaylistClip => ({ ...c, clipId: `c${++seq}` });

  it("usa mais da música quando a sobra basta", () => {
    const out = fillMusic([clip(song(240, 120), 0, 60)], 130, true, copy);
    expect(out).toHaveLength(1);
    expect(lengthOf(out)).toBeGreaterThanOrEqual(130);
    expect(lengthOf(out)).toBeLessThan(140);
  });

  it("repete a sequência quando nem a música inteira basta", () => {
    const a = clip(song(60, 120), 0, 60, {}, "a");
    const b = clip(song(40, 100), 0, 40, {}, "b");
    const out = fillMusic([a, b], 250, true, copy);
    expect(out.map((c) => c.mediaId)).toEqual(["m-a", "m-b", "m-a", "m-b", "m-a"]);
    expect(new Set(out.map((c) => c.clipId)).size).toBe(out.length);
    expect(lengthOf(out)).toBeGreaterThanOrEqual(250);
  });

  it("não muda nada quando já é suficiente", () => {
    const clips = [clip(song(60, 120), 0, 60)];
    expect(fillMusic(clips, 45, true, copy)).toEqual(clips);
    expect(fillMusic([], 45, true, copy)).toEqual([]);
  });
});
