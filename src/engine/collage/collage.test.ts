import { describe, expect, it } from "vitest";

import { DEFAULT_FILTER, FILTER_PRESET_IDS, isNeutralFilter, NEUTRAL_ADJUST, resolveFilter } from "../render/filters";
import {
  cellAt,
  collageGeometry,
  collageSize,
  countSlots,
  cropWindow,
  DEFAULT_CROP,
  justified,
  layoutCells,
  layoutsFor,
  leaf,
  linearPartition,
  panCrop,
  previewSize,
  split,
  zoomCrop,
  buildLayout,
  buildScene,
  clampFreeItem,
  DEFAULT_BACKDROP,
  DEFAULT_EDIT,
  DEFAULT_FRAME,
  editDecodeSize,
  editedSize,
  flipEdit,
  freeBox,
  freeItemsFor,
  insideBox,
  isDefaultEdit,
  normalizeEditCrop,
  photoAt,
  rotateEdit,
  snapAngle,
  sourcePoint,
  transformCenter,
  uvAffine,
  type CollageDesign,
  type PhotoEdit,
} from "./index";

const sq = { width: 1000, height: 1000 };

const baseDesign: CollageDesign = {
  aspect: "1:1",
  layoutId: "auto",
  margin: 0,
  spacing: 0,
  radius: 0,
  background: "#fff",
  backdrop: DEFAULT_BACKDROP,
  crops: {},
  edits: {},
  free: {},
  frame: DEFAULT_FRAME,
  texts: [],
  filter: DEFAULT_FILTER,
};

describe("layoutCells", () => {
  it("sem margem nem espaçamento, as células cobrem tudo", () => {
    const cells = layoutCells(split("row", [leaf(0), leaf(1)]), sq, { margin: 0, gap: 0 });
    expect(cells).toEqual([
      { slot: 0, x: 0, y: 0, w: 500, h: 1000 },
      { slot: 1, x: 500, y: 0, w: 500, h: 1000 },
    ]);
  });

  it("espaçamento uniforme e células iguais em qualquer nível", () => {
    // 3 colunas; a do meio dividida em 2 linhas.
    const tree = split("row", [leaf(0), split("col", [leaf(1), leaf(2)]), leaf(3)]);
    const cells = layoutCells(tree, { width: 1040, height: 1000 }, { margin: 20, gap: 10 });
    const [a, b, c, d] = cells;
    expect(a).toMatchObject({ x: 20, y: 20, h: 960 });
    expect(a!.w).toBeCloseTo(980 / 3, 6); // (1000 − 2×10)/3
    expect(b!.x - (a!.x + a!.w)).toBeCloseTo(10, 6);
    expect(c!.y - (b!.y + b!.h)).toBeCloseTo(10, 6);
    expect(b!.h).toBeCloseTo(c!.h, 6);
    expect(a!.w).toBeCloseTo(d!.w, 6);
    expect(d!.x + d!.w).toBeCloseTo(1020, 6);
  });

  it("margem e espaçamento exagerados não geram tamanhos negativos", () => {
    const cells = layoutCells(
      split("row", [leaf(0), leaf(1), leaf(2)]),
      { width: 100, height: 100 },
      { margin: 500, gap: 500 },
    );
    for (const c of cells) {
      expect(c.w).toBeGreaterThanOrEqual(1);
      expect(c.h).toBeGreaterThanOrEqual(1);
    }
  });

  it("cellAt encontra a célula e ignora o espaçamento", () => {
    const cells = layoutCells(split("row", [leaf(0), leaf(1)]), sq, { margin: 0, gap: 20 });
    expect(cellAt(cells, 100, 500)?.slot).toBe(0);
    expect(cellAt(cells, 500, 500)).toBeNull();
    expect(cellAt(cells, 900, 500)?.slot).toBe(1);
  });
});

describe("templates", () => {
  it("partição linear equilibra as somas mantendo a ordem", () => {
    expect(linearPartition([1, 1, 1, 1, 1, 1], 3)).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
    expect(linearPartition([3, 1, 1, 1], 2)).toEqual([[0], [1, 2, 3]]);
  });

  it("auto: fotos paisagem num quadro retrato viram linhas empilhadas", () => {
    const node = justified([1.5, 1.5, 1.5], { width: 1000, height: 1500 });
    const cells = layoutCells(node, { width: 1000, height: 1500 }, { margin: 0, gap: 0 });
    // 3 fotos 3:2 em 2:3 → uma por linha (cada célula 1000×500, proporção 2 ≈ 1,5).
    expect(cells.every((c) => Math.abs(c.w - 1000) < 1e-6)).toBe(true);
  });

  it("todos os templates têm exatamente uma célula por foto, sem formas repetidas", () => {
    for (let n = 1; n <= 24; n++) {
      const aspects = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 0.75 : 1.5));
      const list = layoutsFor(aspects, sq);
      expect(list.length).toBeGreaterThan(0);
      expect(list[0]!.id).toBe("auto");
      for (const t of list) {
        expect(countSlots(t.node)).toBe(n);
        const slots = layoutCells(t.node, sq, { margin: 0, gap: 0 }).map((c) => c.slot);
        expect(slots).toEqual(Array.from({ length: n }, (_, i) => i));
      }
    }
  });

  it("id incompatível com a quantidade cai no auto", () => {
    const aspects = [1, 1, 1];
    expect(buildLayout("rows:2-2", aspects, sq)).toEqual(buildLayout("auto", aspects, sq));
    expect(countSlots(buildLayout("rows:1-2", aspects, sq))).toBe(3);
  });

  it("grid cobre a área sem sobreposição", () => {
    const tree = buildLayout("grid", new Array(7).fill(1), sq);
    const cells = layoutCells(tree, sq, { margin: 0, gap: 0 });
    const area = cells.reduce((s, c) => s + c.w * c.h, 0);
    expect(area).toBeCloseTo(1_000_000, 3);
  });
});

describe("crop", () => {
  const photo = { width: 4000, height: 3000 }; // 4:3
  const cell = { width: 500, height: 500 };

  it("padrão: cover centralizado", () => {
    const w = cropWindow(photo, cell, DEFAULT_CROP);
    expect(w.w).toBeCloseTo(0.75, 6);
    expect(w.h).toBeCloseTo(1, 6);
    expect(w.x).toBeCloseTo(0.125, 6);
  });

  it("arrastar move a foto com o dedo e para nas bordas", () => {
    const moved = panCrop(photo, cell, DEFAULT_CROP, 100, 0); // dedo para a direita
    expect(cropWindow(photo, cell, moved).x).toBeLessThan(0.125);
    const edge = panCrop(photo, cell, DEFAULT_CROP, 10_000, 10_000);
    expect(cropWindow(photo, cell, edge)).toMatchObject({ x: 0, y: 0 });
  });

  it("zoom mantém fixo o ponto sob o cursor", () => {
    const before = cropWindow(photo, cell, DEFAULT_CROP);
    const anchor = { x: 0.25, y: 0.25 };
    const z = zoomCrop(photo, cell, DEFAULT_CROP, 2, anchor);
    const after = cropWindow(photo, cell, z);
    expect(after.w).toBeCloseTo(before.w / 2, 6);
    expect(after.x + anchor.x * after.w).toBeCloseTo(before.x + anchor.x * before.w, 6);
    expect(after.y + anchor.y * after.h).toBeCloseTo(before.y + anchor.y * before.h, 6);
  });
});

describe("tamanhos", () => {
  it("export: 1080 no lado menor, 2160 em alta, 4096 no lado maior em máxima", () => {
    expect(collageSize("4:5", "standard")).toEqual({ width: 1080, height: 1350 });
    expect(collageSize("16:9", "standard")).toEqual({ width: 1920, height: 1080 });
    expect(collageSize("9:16", "high")).toEqual({ width: 2160, height: 3840 });
    expect(collageSize("1:1", "max")).toEqual({ width: 4096, height: 4096 });
    expect(collageSize("3:4", "max")).toEqual({ width: 3072, height: 4096 });
    expect(collageSize("1:1", "max", 2048)).toEqual({ width: 2048, height: 2048 });
  });

  it("preview cabe na caixa com a mesma proporção", () => {
    expect(previewSize("9:16", { width: 900, height: 900 })).toEqual({ width: 506, height: 900 });
  });

  it("medidas acompanham a resolução: preview e export ficam proporcionais", () => {
    const design: CollageDesign = { ...baseDesign, layoutId: "grid", margin: 40, spacing: 20, radius: 16 };
    const photos = Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, size: { width: 1200, height: 800 } }));
    const small = collageGeometry(design, photos, { width: 540, height: 540 });
    const big = collageGeometry(design, photos, { width: 2160, height: 2160 });
    expect(small.cells[0]!.x).toBeCloseTo(20, 6);
    expect(big.cells[0]!.x).toBeCloseTo(80, 6);
    expect(big.cells[1]!.w / big.cells[1]!.h).toBeCloseTo(small.cells[1]!.w / small.cells[1]!.h, 6);
    expect(big.windows).toEqual(small.windows);
    expect(big.radius).toBeCloseTo(32, 6);
  });
});

describe("filtros", () => {
  it("nenhum filtro = neutro (sem passe extra)", () => {
    expect(isNeutralFilter(resolveFilter(DEFAULT_FILTER))).toBe(true);
  });

  it("intensidade escala o preset e os ajustes somam por cima, com limites", () => {
    const half = resolveFilter({ preset: "mono", intensity: 0.5, adjust: NEUTRAL_ADJUST });
    expect(half.grayscale).toBeCloseTo(0.5, 6);
    const over = resolveFilter({ preset: "vivid", intensity: 1, adjust: { ...NEUTRAL_ADJUST, saturation: 0.9 } });
    expect(over.saturation).toBe(1);
    expect(isNeutralFilter(resolveFilter({ preset: "warm", intensity: 0, adjust: NEUTRAL_ADJUST }))).toBe(true);
  });

  it("todo preset (exceto none) altera a imagem", () => {
    for (const id of FILTER_PRESET_IDS.filter((p) => p !== "none")) {
      expect(isNeutralFilter(resolveFilter({ preset: id, intensity: 1, adjust: NEUTRAL_ADJUST }))).toBe(false);
    }
  });
});

describe("ajustes por foto (girar, espelhar, cortar)", () => {
  type Op = "cw" | "ccw" | "h" | "v";
  const apply = (e: PhotoEdit, op: Op) =>
    op === "cw" ? rotateEdit(e, 1) : op === "ccw" ? rotateEdit(e, -1) : flipEdit(e, op);
  /** Ponto exibido (0..1 da parte cortada) → ponto da original. */
  const shown = (e: PhotoEdit, u: number, v: number) => {
    const c = e.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    return sourcePoint(e, c.x + u * c.w, c.y + v * c.h);
  };
  /** De onde vem, na imagem antes da operação, o ponto exibido depois dela. */
  const before = (op: Op, u: number, v: number): [number, number] =>
    op === "cw" ? [v, 1 - u] : op === "ccw" ? [1 - v, u] : op === "h" ? [1 - u, v] : [u, 1 - v];

  it("cada giro/espelho mostra a mesma foto transformada, com qualquer histórico e corte", () => {
    const ops: Op[] = ["cw", "h", "cw", "v", "ccw", "ccw", "h", "cw", "v", "v", "cw"];
    let e: PhotoEdit = { ...DEFAULT_EDIT, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } };
    for (const op of ops) {
      const next = apply(e, op);
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [0.3, 0.8],
        [1, 1],
      ] as const) {
        const [bu, bv] = before(op, u, v);
        const a = shown(next, u, v);
        const b = shown(e, bu, bv);
        expect(a[0]).toBeCloseTo(b[0], 9);
        expect(a[1]).toBeCloseTo(b[1], 9);
      }
      e = next;
    }
  });

  it("quatro giros, dois espelhos ou giro e volta = original", () => {
    const crop = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    const e: PhotoEdit = { rot: 1, flip: true, crop };
    expect([1, 2, 3, 4].reduce((acc) => rotateEdit(acc, 1), e)).toEqual(e);
    expect(flipEdit(flipEdit(e, "h"), "h")).toEqual(e);
    expect(flipEdit(flipEdit(e, "v"), "v")).toEqual(e);
    const back = rotateEdit(rotateEdit(e, 1), -1);
    expect(back.rot).toBe(e.rot);
    expect(back.crop!.x).toBeCloseTo(crop.x, 9);
    expect(back.crop!.h).toBeCloseTo(crop.h, 9);
  });

  it("girar troca largura e altura; o corte reduz a parte exibida", () => {
    const src = { width: 4000, height: 3000 };
    expect(editedSize(src, { rot: 1, flip: false })).toEqual({ width: 3000, height: 4000 });
    expect(editedSize(src, { rot: 0, flip: false, crop: { x: 0, y: 0, w: 0.5, h: 1 } })).toEqual({
      width: 2000,
      height: 3000,
    });
  });

  it("coordenadas de textura: giro horário põe o canto de baixo à esquerda no topo", () => {
    const uv = uvAffine({ rot: 1, flip: false });
    expect(uv.o).toEqual([0, 1]);
    expect(uv.x).toEqual([0, -1]);
    expect(uv.y).toEqual([1, 0]);
    // Sem ajustes, a janela do enquadramento passa direto.
    const plain = uvAffine(null, { x: 0.25, y: 0, w: 0.5, h: 1 });
    expect(plain).toEqual({ o: [0.25, 0], x: [0.5, 0], y: [0, 1] });
  });

  it("corte pede decodificação maior (até o tamanho original)", () => {
    const src = { width: 4000, height: 3000 };
    // Mesma largura exibida: a metade cortada precisa do dobro de px da original.
    const full = editDecodeSize(src, null, { width: 500, height: 375 });
    const half = editDecodeSize(
      src,
      { rot: 0, flip: false, crop: { x: 0, y: 0, w: 0.5, h: 1 } },
      { width: 500, height: 750 },
    );
    expect(half.width).toBeCloseTo(full.width * 2, -1);
    expect(editDecodeSize(src, null, { width: 9000, height: 9000 })).toEqual(src);
  });

  it("corte normalizado e ajuste padrão", () => {
    expect(normalizeEditCrop({ x: 0, y: 0, w: 1, h: 1 })).toBeUndefined();
    expect(normalizeEditCrop({ x: 0.9, y: -1, w: 0.5, h: 0.01 })).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.05 });
    expect(isDefaultEdit(undefined)).toBe(true);
    expect(isDefaultEdit({ rot: 0, flip: false, filter: DEFAULT_FILTER })).toBe(true);
    expect(isDefaultEdit({ rot: 2, flip: false })).toBe(false);
  });

  it("o centro do enquadramento acompanha giro e espelho", () => {
    expect(transformCenter(0.2, 0.3, "cw")).toEqual([0.7, 0.2]);
    expect(transformCenter(0.2, 0.3, "ccw")).toEqual([0.3, 0.8]);
    expect(transformCenter(0.2, 0.3, "h")).toEqual([0.8, 0.3]);
  });

  it("na grade, o layout automático usa a proporção da foto girada", () => {
    const photos = [
      { id: "a", size: { width: 1600, height: 900 } },
      { id: "b", size: { width: 1600, height: 900 } },
    ];
    const turned = collageGeometry({ ...baseDesign, edits: { a: { rot: 1, flip: false } } }, photos, sq);
    const win = turned.windows[turned.cells.findIndex((c) => c.slot === 0)]!;
    // A janela é medida na foto já girada (retrato).
    expect(win.w).toBeGreaterThan(0);
    expect(turned.placed).toHaveLength(2);
    expect(turned.placed.every((p) => p.angle === 0)).toBe(true);
  });
});

describe("estilo livre", () => {
  const photos = [
    { id: "a", size: { width: 1200, height: 800 } },
    { id: "b", size: { width: 800, height: 1200 } },
    { id: "c", size: { width: 1000, height: 1000 } },
  ];
  const free: CollageDesign = { ...baseDesign, layoutId: "free" };

  it("sem posições salvas, as fotos começam espalhadas dentro da saída", () => {
    const items = freeItemsFor(free, photos, sq);
    expect(items).toHaveLength(3);
    for (const it of items) {
      expect(it.x).toBeGreaterThan(0);
      expect(it.x).toBeLessThan(1);
      expect(Math.abs(it.rot)).toBeLessThanOrEqual(6);
    }
    // Determinístico: preview e export partem do mesmo lugar.
    expect(freeItemsFor(free, photos, { width: 2000, height: 2000 })).toEqual(items);
  });

  it("cartões iniciais, já inclinados, não saem da colagem nem da célula", () => {
    for (const out of [sq, { width: 1080, height: 1920 }, { width: 1920, height: 1080 }]) {
      const geo = collageGeometry(free, photos, out);
      for (const p of geo.placed) {
        const c = Math.abs(Math.cos(p.angle));
        const s = Math.abs(Math.sin(p.angle));
        const halfW = p.hw * c + p.hh * s;
        const halfH = p.hw * s + p.hh * c;
        expect(p.cx - halfW).toBeGreaterThanOrEqual(0);
        expect(p.cy - halfH).toBeGreaterThanOrEqual(0);
        expect(p.cx + halfW).toBeLessThanOrEqual(out.width);
        expect(p.cy + halfH).toBeLessThanOrEqual(out.height);
      }
    }
  });

  it("cartão mantém a proporção da foto e a área da escala", () => {
    const box = freeBox({ x: 0.5, y: 0.5, scale: 0.5, rot: 30, z: 0 }, { width: 1600, height: 900 }, sq);
    expect((box.hw * 2) / (box.hh * 2)).toBeCloseTo(16 / 9, 6);
    expect(box.hw * 2 * box.hh * 2).toBeCloseTo(500 * 500, 3);
    expect(box.angle).toBeCloseTo(Math.PI / 6, 9);
  });

  it("toque acerta o cartão girado e o de cima vence", () => {
    const design: CollageDesign = {
      ...free,
      free: {
        a: { x: 0.5, y: 0.5, scale: 0.6, rot: 45, z: 1 },
        b: { x: 0.5, y: 0.5, scale: 0.3, rot: 0, z: 5 },
        c: { x: 0.1, y: 0.1, scale: 0.1, rot: 0, z: 0 },
      },
    };
    const geo = collageGeometry(design, photos, sq);
    expect(geo.mode).toBe("free");
    expect(geo.placed.map((p) => p.id)).toEqual(["c", "a", "b"]);
    expect(photoAt(geo, 500, 500)?.id).toBe("b");
    const a = geo.placed.find((p) => p.id === "a")!;
    // Canto do retângulo sem giro fica fora do cartão girado 45°.
    expect(insideBox(a, a.cx + a.hw * 0.98, a.cy - a.hh * 0.98)).toBe(false);
    expect(photoAt(geo, 990, 990)).toBeNull();
  });

  it("limites e giro imantado", () => {
    expect(clampFreeItem({ x: 2, y: -1, scale: 9, rot: 270, z: 3 })).toEqual({
      x: 1,
      y: 0,
      scale: 1.6,
      rot: -90,
      z: 3,
    });
    expect(snapAngle(88)).toBe(90);
    expect(snapAngle(-3)).toBe(0);
    expect(snapAngle(20)).toBe(20);
  });

  it("cena: borda e sombra só no estilo livre; fundo só com imagem", () => {
    const sources = { photo: () => null };
    const withFrame = { ...free, frame: { border: 20, color: "#fff", shadow: 0.5 } };
    const freeScene = buildScene(withFrame, photos, collageGeometry(withFrame, photos, sq), sq, sources);
    expect(freeScene.items.every((i) => i.border > 0 && i.shadow > 0)).toBe(true);
    expect(freeScene.backdrop).toBeNull();
    const grid = { ...baseDesign, frame: withFrame.frame, backdrop: { id: "a", blur: 0.5, dim: 0.2 } };
    const gridScene = buildScene(grid, photos, collageGeometry(grid, photos, sq), sq, {
      ...sources,
      backdrop: { key: "bg", source: {} as ImageBitmap, size: { width: 10, height: 10 } },
    });
    expect(gridScene.items.every((i) => i.border === 0 && i.shadow === 0)).toBe(true);
    expect(gridScene.backdrop).toMatchObject({ key: "bg", blur: 0.5, dim: 0.2 });
  });
});
