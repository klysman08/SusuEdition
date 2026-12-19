/**
 * Ajustes de cada foto da colagem: girar, espelhar, cortar e um filtro só dela.
 *
 * Ordem: a foto original (EXIF já aplicado) é girada em quartos de volta, depois
 * espelhada na horizontal; o corte é escolhido sobre essa foto já orientada. Qualquer
 * combinação de giros e espelhos vira esse par (`rot`, `flip`), e o corte acompanha
 * cada giro/espelho — o recorte escolhido continua sendo a mesma parte da foto.
 */
import { isNeutralFilter, resolveFilter, type FilterSettings } from "../render/filters";
import type { Size } from "../types";
import type { Rect } from "./layout";

export type QuarterTurns = 0 | 1 | 2 | 3;

export interface PhotoEdit {
  /** Quartos de volta no sentido horário, aplicados antes do espelho. */
  rot: QuarterTurns;
  /** Espelho horizontal, aplicado depois do giro. */
  flip: boolean;
  /** Corte em fração da foto já orientada (0..1); ausente = foto inteira. */
  crop?: Rect;
  /** Filtro só desta foto (o filtro da colagem continua valendo por cima). */
  filter?: FilterSettings;
}

/** Mapeamento afim de um quadrilátero (0..1) para coordenadas da textura. */
export interface UvAffine {
  o: [number, number];
  x: [number, number];
  y: [number, number];
}

export const DEFAULT_EDIT: PhotoEdit = { rot: 0, flip: false };
export const FULL_RECT: Rect = { x: 0, y: 0, w: 1, h: 1 };
/** Menor lado do corte (fração da foto). */
export const MIN_EDIT_CROP = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
const mod4 = (n: number) => (((n % 4) + 4) % 4) as QuarterTurns;
/** Arredonda o corte: giros e espelhos repetidos não acumulam erro. */
const roundRect = (r: Rect): Rect => ({ x: round4(r.x), y: round4(r.y), w: round4(r.w), h: round4(r.h) });

export function isFullRect(r: Rect | null | undefined): boolean {
  return !r || (r.x <= 1e-3 && r.y <= 1e-3 && r.w >= 1 - 1e-3 && r.h >= 1 - 1e-3);
}

export function hasPhotoFilter(f: FilterSettings | null | undefined): f is FilterSettings {
  return !!f && !isNeutralFilter(resolveFilter(f));
}

export function isDefaultEdit(e: PhotoEdit | null | undefined): boolean {
  return !e || (e.rot === 0 && !e.flip && isFullRect(e.crop) && !hasPhotoFilter(e.filter));
}

/** Corte válido (dentro da foto, com o tamanho mínimo) ou `undefined` quando é a foto inteira. */
export function normalizeEditCrop(c: Rect | null | undefined): Rect | undefined {
  if (!c || ![c.x, c.y, c.w, c.h].every(Number.isFinite)) return undefined;
  const w = clamp(c.w, MIN_EDIT_CROP, 1);
  const h = clamp(c.h, MIN_EDIT_CROP, 1);
  const out = { x: round4(clamp(c.x, 0, 1 - w)), y: round4(clamp(c.y, 0, 1 - h)), w: round4(w), h: round4(h) };
  return isFullRect(out) ? undefined : out;
}

/**
 * Gira a foto exibida 90° (`dir` 1 = horário, −1 = anti-horário). Com espelho, girar
 * no sentido horário equivale a girar a original no sentido contrário.
 */
export function rotateEdit(e: PhotoEdit, dir: 1 | -1): PhotoEdit {
  const c = e.crop;
  const crop =
    c &&
    roundRect(dir === 1 ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w });
  return { ...e, rot: mod4(e.rot + (e.flip ? -dir : dir)), crop };
}

/** Espelha a foto exibida. Vertical = horizontal + meia volta. */
export function flipEdit(e: PhotoEdit, axis: "h" | "v"): PhotoEdit {
  const c = e.crop;
  if (axis === "h") return { ...e, flip: !e.flip, crop: c && roundRect({ ...c, x: 1 - c.x - c.w }) };
  return { ...e, flip: !e.flip, rot: mod4(e.rot + 2), crop: c && roundRect({ ...c, y: 1 - c.y - c.h }) };
}

/** Ponto da foto orientada (0..1) → ponto da foto original (0..1). */
export function sourcePoint(e: Pick<PhotoEdit, "rot" | "flip">, u: number, v: number): [number, number] {
  let x = e.flip ? 1 - u : u;
  let y = v;
  for (let i = 0; i < e.rot; i++) [x, y] = [y, 1 - x];
  return [x, y];
}

/** Tamanho da foto depois do giro. */
export function orientedSize(src: Size, e: Pick<PhotoEdit, "rot">): Size {
  return e.rot % 2 ? { width: src.height, height: src.width } : src;
}

/** Tamanho (px da original) da parte que aparece: girada e cortada. */
export function editedSize(src: Size, e: PhotoEdit | null | undefined): Size {
  const edit = e ?? DEFAULT_EDIT;
  const o = orientedSize(src, edit);
  const c = edit.crop ?? FULL_RECT;
  return { width: o.width * c.w, height: o.height * c.h };
}

/**
 * Coordenadas de textura para desenhar a janela `win` (0..1 da foto editada) num
 * retângulo: o canto (0,0) do retângulo recebe `o`, e cada eixo anda `x`/`y`.
 */
export function uvAffine(e: PhotoEdit | null | undefined, win: Rect = FULL_RECT): UvAffine {
  const edit = e ?? DEFAULT_EDIT;
  const c = edit.crop ?? FULL_RECT;
  const at = (lx: number, ly: number) =>
    sourcePoint(edit, c.x + (win.x + lx * win.w) * c.w, c.y + (win.y + ly * win.h) * c.h);
  const o = at(0, 0);
  const px = at(1, 0);
  const py = at(0, 1);
  return { o, x: [px[0] - o[0], px[1] - o[1]], y: [py[0] - o[0], py[1] - o[1]] };
}

/**
 * Tamanho para decodificar a original de modo que a parte editada, exibida com
 * `need` px, tenha resolução suficiente (nunca maior que a original).
 */
export function editDecodeSize(src: Size, e: PhotoEdit | null | undefined, need: Size): Size {
  const ed = editedSize(src, e);
  if (ed.width <= 0 || ed.height <= 0) return src;
  const s = Math.min(1, Math.max(need.width / ed.width, need.height / ed.height));
  return { width: Math.max(1, Math.round(src.width * s)), height: Math.max(1, Math.round(src.height * s)) };
}

/** Centro do enquadramento (0..1) depois de girar/espelhar a foto do mesmo jeito. */
export function transformCenter(cx: number, cy: number, op: "cw" | "ccw" | "h" | "v"): [number, number] {
  switch (op) {
    case "cw":
      return [1 - cy, cx];
    case "ccw":
      return [cy, 1 - cx];
    case "h":
      return [1 - cx, cy];
    case "v":
      return [cx, 1 - cy];
  }
}
