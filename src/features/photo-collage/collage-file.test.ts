import { describe, expect, it } from "vitest";

import {
  collageFingerprint,
  COLLAGE_VERSION,
  designWithDefaults,
  parseCollageFile,
  parseCollageSummary,
  remapDesign,
  type CollageFile,
} from "./collage-file";
import { DEFAULT_DESIGN, DEFAULT_EXPORT_SETTINGS } from "./project-store";

const file: CollageFile = {
  version: COLLAGE_VERSION,
  summary: {
    kind: "collage",
    name: "Praia",
    createdAt: 1000,
    updatedAt: 2000,
    photoCount: 2,
    aspect: "1:1",
    layoutId: "free",
    cover: "data:image/jpeg;base64,AAAA",
  },
  photos: [
    { id: "a", uri: "content://media/1", name: "1.jpg", kind: "image", size: 10, modifiedMs: 5 },
    { id: "b", uri: "C:/fotos/2.jpg", name: "2.jpg", kind: "image", size: 20 },
  ],
  backdrop: { id: "bg", uri: "C:/fotos/fundo.jpg", name: "fundo.jpg", kind: "image", size: 30 },
  design: {
    ...DEFAULT_DESIGN,
    aspect: "1:1",
    layoutId: "free",
    margin: 24,
    background: "#101010",
    backdrop: { id: "bg", blur: 0.8, dim: 0.4 },
    crops: { a: { zoom: 2, cx: 0.3, cy: 0.6 } },
    edits: { b: { rot: 1, flip: true, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } } },
    free: { a: { x: 0.3, y: 0.4, scale: 0.5, rot: -8, z: 2 } },
    frame: { border: 16, color: "#ffffff", shadow: 0.7 },
    texts: [
      {
        id: "t1",
        text: "Férias",
        x: 0.5,
        y: 0.2,
        size: 0.08,
        color: "#ffffff",
        font: "sans",
        bold: true,
        style: "shadow",
        accent: "#000000",
        align: "center",
      },
    ],
  },
  export: { ...DEFAULT_EXPORT_SETTINGS, exportFormat: "png" },
};

describe("arquivo da colagem", () => {
  it("ida e volta pelo JSON preserva tudo", () => {
    expect(parseCollageFile(JSON.stringify(file))).toEqual(file);
  });

  it("campos ausentes ou fora da faixa voltam ao padrão", () => {
    const parsed = parseCollageFile(
      JSON.stringify({
        version: 1,
        summary: { kind: "collage" },
        photos: [{ id: "a", uri: "x" }, { id: 3 }, null],
        design: {
          aspect: "7:3",
          margin: -5,
          backdrop: { id: 9, blur: 3 },
          crops: { a: { zoom: 99 }, b: "lixo" },
          edits: { a: { rot: 7, crop: { x: 0, y: 0, w: 1, h: 1 } } },
          free: { a: { scale: 50 } },
          frame: { color: "red" },
        },
      }),
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.photos).toEqual([{ id: "a", uri: "x", name: "x", kind: "image", size: 0, modifiedMs: undefined }]);
    expect(parsed!.backdrop).toBeNull();
    const d = parsed!.design;
    expect(d.aspect).toBe(DEFAULT_DESIGN.aspect);
    expect(d.margin).toBe(0);
    expect(d.backdrop).toEqual({ id: null, blur: 1, dim: DEFAULT_DESIGN.backdrop.dim });
    expect(d.crops).toEqual({ a: { zoom: 5, cx: 0.5, cy: 0.5 } });
    // Giro limitado a 3 quartos de volta; corte da foto inteira = sem corte.
    expect(d.edits).toEqual({ a: { rot: 3, flip: false } });
    expect(d.free.a!.scale).toBeLessThanOrEqual(1.6);
    expect(d.frame.color).toBe(DEFAULT_DESIGN.frame.color);
    expect(d.texts).toEqual([]);
    expect(parsed!.export).toEqual(DEFAULT_EXPORT_SETTINGS);
    expect(designWithDefaults(null)).toEqual(DEFAULT_DESIGN);
  });

  it("recusa o que não é colagem, versões futuras e JSON quebrado", () => {
    expect(parseCollageFile("{")).toBeNull();
    expect(parseCollageFile(JSON.stringify({ ...file, version: COLLAGE_VERSION + 1 }))).toBeNull();
    expect(parseCollageFile(JSON.stringify({ ...file, summary: { ...file.summary, kind: "video" } }))).toBeNull();
    expect(parseCollageFile(JSON.stringify({ ...file, photos: undefined }))).toBeNull();
  });

  it("resumo: só colagens, e a miniatura precisa ser uma imagem", () => {
    expect(parseCollageSummary({ kind: "video", name: "x" })).toBeNull();
    expect(parseCollageSummary(null)).toBeNull();
    const s = parseCollageSummary({ ...file.summary, cover: "javascript:alert(1)" });
    expect(s?.cover).toBeNull();
    expect(s?.name).toBe("Praia");
  });

  it("ids novos das fotos levam junto enquadramento, ajustes, posição e fundo", () => {
    const map = new Map([
      ["a", "a2"],
      ["bg", "bg2"],
    ]);
    const d = remapDesign(file.design, map);
    expect(Object.keys(d.crops)).toEqual(["a2"]);
    expect(Object.keys(d.free)).toEqual(["a2"]);
    expect(Object.keys(d.edits)).toEqual(["b"]);
    expect(d.backdrop.id).toBe("bg2");
    expect(remapDesign(DEFAULT_DESIGN, map).backdrop.id).toBeNull();
  });

  it("impressão digital ignora data e miniatura, mas não o conteúdo", () => {
    const base = collageFingerprint(file);
    expect(collageFingerprint({ ...file, summary: { ...file.summary, updatedAt: 9, cover: null } })).toBe(base);
    expect(collageFingerprint({ ...file, summary: { ...file.summary, name: "Serra" } })).not.toBe(base);
    expect(collageFingerprint({ ...file, design: { ...file.design, margin: 0 } })).not.toBe(base);
  });
});
