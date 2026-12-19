/** Cena da colagem: tamanhos de saída e geometria compartilhada por preview e export. */
import { fitRect } from "../render/fit";
import { isNeutralFilter, resolveFilter, type FilterAdjust, type FilterSettings } from "../render/filters";
import type { AspectRatio, Size } from "../types";
import { cropWindow, DEFAULT_CROP, type CellCrop } from "./crop";
import { DEFAULT_EDIT, editedSize, FULL_RECT, hasPhotoFilter, uvAffine, type PhotoEdit } from "./edit";
import {
  DEFAULT_FRAME,
  freeBox,
  freeItemFromCell,
  insideBox,
  isFreeLayout,
  type FreeFrame,
  type FreeItem,
} from "./free";
import { cellAt, layoutCells, type CellRect, type Rect } from "./layout";
import type { CollageScene, SceneBackdrop, SceneItem, SceneOverlay } from "./renderer";
import { buildLayout } from "./templates";
import type { CollageText } from "./text";

/** Medidas de espaçamento são guardadas nesta escala e acompanham a resolução. */
export const REFERENCE_SHORT_SIDE = 1080;

export type CollageQuality = "standard" | "high" | "max";
export const COLLAGE_QUALITIES: readonly CollageQuality[] = ["standard", "high", "max"];
export type ImageFormat = "jpeg" | "png";

/** Imagem de fundo: uma foto da colagem ou importada só para o fundo. */
export interface Backdrop {
  /** Mídia usada; `null` = só a cor de fundo. */
  id: string | null;
  /** Desfoque 0..1. */
  blur: number;
  /** Escurecer 0..1. */
  dim: number;
}

export const DEFAULT_BACKDROP: Backdrop = { id: null, blur: 0.6, dim: 0.2 };

export interface CollageDesign {
  aspect: AspectRatio;
  /** Template da grade, ou `"free"` para o estilo livre. */
  layoutId: string;
  /** Margem externa, espaçamento e raio — px numa saída de 1080 no lado menor. */
  margin: number;
  spacing: number;
  radius: number;
  background: string;
  backdrop: Backdrop;
  /** Enquadramento por foto (id da mídia), na grade. */
  crops: Record<string, CellCrop>;
  /** Giro, espelho, corte e filtro por foto. */
  edits: Record<string, PhotoEdit>;
  /** Posição de cada foto no estilo livre (as que faltam começam pelo layout automático). */
  free: Record<string, FreeItem>;
  frame: FreeFrame;
  texts: CollageText[];
  filter: FilterSettings;
}

export interface CollagePhoto {
  id: string;
  /** Tamanho de exibição (orientação EXIF já aplicada). */
  size: Size;
}

const ratio = (aspect: AspectRatio): [number, number] => aspect.split(":").map(Number) as [number, number];

/**
 * Resolução do export (RF-C7): padrão = 1080 no lado menor (redes sociais),
 * alta = 2160, máxima = 4096 no lado maior. `maxSide` limita à capacidade da GPU.
 */
export function collageSize(aspect: AspectRatio, quality: CollageQuality, maxSide = 4096): Size {
  const [rw, rh] = ratio(aspect);
  const longIsW = rw >= rh;
  const shortRatio = Math.min(rw, rh) / Math.max(rw, rh);
  let long: number;
  if (quality === "max") long = 4096;
  else long = (quality === "high" ? 2160 : 1080) / shortRatio;
  long = Math.min(Math.round(long), maxSide, 4096);
  const short = Math.round(long * shortRatio);
  return longIsW ? { width: long, height: short } : { width: short, height: long };
}

/** Tamanho do preview: cabe em `box` (px do dispositivo), mesma proporção do export. */
export function previewSize(aspect: AspectRatio, box: Size, maxSide = 1600): Size {
  const [rw, rh] = ratio(aspect);
  const s = Math.min(box.width / rw, box.height / rh, maxSide / Math.max(rw, rh));
  return { width: Math.max(2, Math.round(rw * s)), height: Math.max(2, Math.round(rh * s)) };
}

/** Uma foto posicionada na saída (grade ou estilo livre). */
export interface PlacedPhoto {
  id: string;
  slot: number;
  /** Centro e meia largura/altura da área da foto (px), sem a borda. */
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  /** Radianos, horário (sempre 0 na grade). */
  angle: number;
  /** Janela visível da foto editada (0..1). */
  window: Rect;
  /** Tamanho (px) da foto editada inteira como exibida — base para decodificar. */
  need: Size;
}

export interface CollageGeometry {
  mode: "grid" | "free";
  /** Grade: células por slot (vazio no estilo livre). */
  cells: CellRect[];
  /** Grade: por slot, janela visível da foto (0..1). */
  windows: Rect[];
  /** Ordem de desenho (no estilo livre, da camada de baixo para a de cima). */
  placed: PlacedPhoto[];
  /** Fator das medidas de referência para esta saída. */
  scale: number;
  radius: number;
  /** Borda dos cartões no estilo livre (px). */
  border: number;
}

const editOf = (design: Pick<CollageDesign, "edits">, id: string) => design.edits[id] ?? DEFAULT_EDIT;

function gridCells(
  design: CollageDesign,
  photos: readonly CollagePhoto[],
  size: Size,
  layoutId: string,
  gaps: boolean,
) {
  const scale = Math.min(size.width, size.height) / REFERENCE_SHORT_SIDE;
  const aspects = photos.map((p) => {
    const s = editedSize(p.size, design.edits[p.id]);
    return s.height > 0 ? s.width / s.height : 1;
  });
  const tree = buildLayout(layoutId, aspects, size);
  return photos.length === 0
    ? []
    : layoutCells(
        tree,
        size,
        gaps ? { margin: design.margin * scale, gap: design.spacing * scale } : { margin: 0, gap: 0 },
      );
}

/** Item do estilo livre de cada foto: o salvo, ou o inicial (pela célula no layout automático). */
export function freeItemsFor(design: CollageDesign, photos: readonly CollagePhoto[], size: Size): FreeItem[] {
  let cells: CellRect[] | null = null;
  return photos.map((p, slot) => {
    const saved = design.free[p.id];
    if (saved) return saved;
    cells ??= gridCells(design, photos, size, "auto", false);
    const cell = cells.find((c) => c.slot === slot) ?? { slot, x: 0, y: 0, w: size.width, h: size.height };
    const edited = editedSize(p.size, design.edits[p.id]);
    return freeItemFromCell(cell, size, p.id, slot, edited.height > 0 ? edited.width / edited.height : 1);
  });
}

/** Geometria completa para uma saída de tamanho `size` — igual no preview e no export. */
export function collageGeometry(design: CollageDesign, photos: readonly CollagePhoto[], size: Size): CollageGeometry {
  const scale = Math.min(size.width, size.height) / REFERENCE_SHORT_SIDE;
  const radius = design.radius * scale;

  if (isFreeLayout(design.layoutId)) {
    const items = freeItemsFor(design, photos, size);
    const placed = photos
      .map((p, slot): PlacedPhoto & { z: number } => {
        const box = freeBox(items[slot]!, editedSize(p.size, design.edits[p.id]), size);
        return {
          id: p.id,
          slot,
          ...box,
          window: FULL_RECT,
          need: { width: box.hw * 2, height: box.hh * 2 },
          z: items[slot]!.z,
        };
      })
      .sort((a, b) => a.z - b.z || a.slot - b.slot)
      .map(({ z: _z, ...rest }) => rest);
    return {
      mode: "free",
      cells: [],
      windows: [],
      placed,
      scale,
      radius,
      border: (design.frame ?? DEFAULT_FRAME).border * scale,
    };
  }

  const cells = gridCells(design, photos, size, design.layoutId, true);
  const windows = cells.map((c) => {
    const photo = photos[c.slot];
    if (!photo) return FULL_RECT;
    return cropWindow(
      editedSize(photo.size, design.edits[photo.id]),
      { width: c.w, height: c.h },
      design.crops[photo.id] ?? DEFAULT_CROP,
    );
  });
  const placed = cells.flatMap((c, i): PlacedPhoto[] => {
    const photo = photos[c.slot];
    if (!photo) return [];
    const win = windows[i]!;
    return [
      {
        id: photo.id,
        slot: c.slot,
        cx: c.x + c.w / 2,
        cy: c.y + c.h / 2,
        hw: c.w / 2,
        hh: c.h / 2,
        angle: 0,
        window: win,
        need: { width: c.w / Math.max(1e-6, win.w), height: c.h / Math.max(1e-6, win.h) },
      },
    ];
  });
  return { mode: "grid", cells, windows, placed, scale, radius, border: 0 };
}

/** Foto sob um ponto (px da saída): a célula na grade, o cartão de cima no estilo livre. */
export function photoAt(geo: CollageGeometry, x: number, y: number): PlacedPhoto | null {
  if (geo.mode === "grid") {
    const cell = cellAt(geo.cells, x, y);
    return cell ? (geo.placed.find((p) => p.slot === cell.slot) ?? null) : null;
  }
  for (let i = geo.placed.length - 1; i >= 0; i--) {
    const p = geo.placed[i]!;
    if (insideBox(p, x, y, geo.border)) return p;
  }
  return null;
}

export function resolvedFilter(design: Pick<CollageDesign, "filter">) {
  return resolveFilter(design.filter);
}

export interface SceneSources {
  /** Textura de uma foto, decodificada para pelo menos `decode` px; `null` = ainda carregando. */
  photo: (photo: CollagePhoto, edit: PhotoEdit, need: Size) => { key: string; source: TexImageSource } | null;
  backdrop?: Omit<SceneBackdrop, "blur" | "dim"> | null;
  overlay?: SceneOverlay | null;
  placeholder?: string;
}

/** Cena pronta para o renderizador, a partir da geometria. */
export function buildScene(
  design: CollageDesign,
  photos: readonly CollagePhoto[],
  geo: CollageGeometry,
  size: Size,
  sources: SceneSources,
): CollageScene {
  const free = geo.mode === "free";
  const frame = design.frame ?? DEFAULT_FRAME;
  const byId = new Map(photos.map((p) => [p.id, p]));
  const items: SceneItem[] = geo.placed.map((p) => {
    const photo = byId.get(p.id)!;
    const edit = editOf(design, p.id);
    const tex = photo ? sources.photo(photo, edit, p.need) : null;
    const filter: FilterAdjust | null = hasPhotoFilter(edit.filter) ? resolveFilter(edit.filter) : null;
    return {
      key: tex?.key ?? null,
      source: tex?.source ?? null,
      cx: p.cx,
      cy: p.cy,
      hw: p.hw,
      hh: p.hh,
      angle: p.angle,
      border: free ? geo.border : 0,
      borderColor: frame.color,
      radius: geo.radius,
      shadow: free ? frame.shadow : 0,
      uv: uvAffine(edit, p.window),
      filter: filter && !isNeutralFilter(filter) ? filter : null,
    };
  });
  const bd = design.backdrop;
  return {
    size,
    background: design.background,
    backdrop: bd?.id && sources.backdrop ? { ...sources.backdrop, blur: bd.blur, dim: bd.dim } : null,
    items,
    filter: resolveFilter(design.filter),
    placeholder: sources.placeholder,
    overlay: sources.overlay ?? null,
  };
}

/** Tamanho para decodificar a imagem de fundo (o desfoque dispensa resolução). */
export function backdropDecodeSize(src: Size, out: Size, blur: number): Size {
  const cover = fitRect(src, out, "cover");
  const s = Math.min(1, cover.w / Math.max(1, src.width)) / (blur > 0 ? 1 + blur * 7 : 1);
  return { width: Math.max(8, Math.round(src.width * s)), height: Math.max(8, Math.round(src.height * s)) };
}

export function collageFileName(date: Date, format: ImageFormat): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  return `SusuEdition-colagem-${stamp}.${format === "jpeg" ? "jpg" : "png"}`;
}
