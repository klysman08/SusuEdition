import { describe, expect, it } from "vitest";

import { sanitizeTexts, textSpan, textStateAt, DEFAULT_TEXT, type TextOverlay } from "@/engine/render/text";

import { clampSpan, newTextSpan, packRows } from "./text-actions";

const text = (patch: Partial<TextOverlay> = {}): TextOverlay => ({
  ...DEFAULT_TEXT,
  id: "a",
  text: "Olá",
  startSec: 1,
  endSec: 4,
  ...patch,
});

describe("intervalo de texto", () => {
  it("novo texto começa no cursor e recua perto do fim", () => {
    expect(newTextSpan(2, 10)).toEqual({ startSec: 2, endSec: 5 });
    expect(newTextSpan(9, 10)).toEqual({ startSec: 7, endSec: 10 });
    expect(newTextSpan(0, 1.5)).toEqual({ startSec: 0, endSec: 1.5 });
  });

  it("limita início/fim ao vídeo e à duração mínima", () => {
    expect(clampSpan(-1, 3, 10)).toEqual({ startSec: 0, endSec: 3 });
    expect(clampSpan(5, 5, 10)).toEqual({ startSec: 5, endSec: 5.3 });
    expect(clampSpan(9.9, 12, 10)).toEqual({ startSec: 9.7, endSec: 10 });
  });

  it("vídeo inteiro acompanha a duração", () => {
    expect(textSpan(text({ wholeVideo: true }), 12)).toEqual({ start: 0, end: 12 });
    expect(textSpan(text({ endSec: 30 }), 12)).toEqual({ start: 1, end: 12 });
  });
});

describe("animação de texto", () => {
  it("só aparece dentro do intervalo", () => {
    expect(textStateAt(text(), 0.5, 10)).toBeNull();
    expect(textStateAt(text(), 4.5, 10)).toBeNull();
    expect(textStateAt(text({ text: "  " }), 2, 10)).toBeNull();
    expect(textStateAt(text(), 2.5, 10)?.alpha).toBe(1);
  });

  it("entra com fade e a máquina de escrever revela aos poucos", () => {
    expect(textStateAt(text(), 1, 10)?.alpha).toBe(0);
    const typing = text({ animation: "typewriter", text: "abcdefghij" });
    const early = textStateAt(typing, 1.1, 10)!.chars;
    const late = textStateAt(typing, 3, 10)!.chars;
    expect(early).toBeLessThan(late);
    expect(late).toBe(10);
  });
});

describe("textos de projetos salvos", () => {
  it("descarta lixo e completa campos", () => {
    const out = sanitizeTexts([{ id: "x", text: "oi", size: 9, font: "comic", color: "red" }, 42, { id: 1 }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "x", size: 0.2, font: "sans", color: "#ffffff", wholeVideo: false });
    expect(sanitizeTexts("nada")).toEqual([]);
  });
});

describe("linhas da faixa de textos", () => {
  it("põe textos sobrepostos em linhas diferentes e reaproveita linhas livres", () => {
    const rows = packRows([
      { id: "a", start: 0, end: 3 },
      { id: "b", start: 1, end: 2 },
      { id: "c", start: 3, end: 5 },
    ]);
    expect([rows.get("a"), rows.get("b"), rows.get("c")]).toEqual([0, 1, 0]);
  });
});
