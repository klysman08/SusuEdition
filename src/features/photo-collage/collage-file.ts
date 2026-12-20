/**
 * Formato do arquivo de uma colagem salva (histórico de colagens).
 *
 * Como no Video Maker, guarda só *onde* cada foto está (caminho ou URI) e os ajustes:
 * nada é copiado. O resumo leva uma miniatura da colagem pronta (JPEG pequeno), para a
 * lista mostrar a colagem de verdade sem abrir as fotos.
 */
import {
  clampFreeItem,
  DEFAULT_BACKDROP,
  DEFAULT_FRAME,
  MAX_ZOOM,
  normalizeEditCrop,
  type CellCrop,
  type CollageDesign,
  type CollageText,
  type FreeItem,
  type PhotoEdit,
} from "@/engine/collage";
import { DEFAULT_FILTER, NEUTRAL_ADJUST, type FilterSettings } from "@/engine/render";
import { sanitizeTexts } from "@/engine/render/text";
import { ASPECT_RATIOS, type AspectRatio } from "@/engine/types";
import type { SavedMedia } from "@/features/media-library";

import { DEFAULT_DESIGN, DEFAULT_EXPORT_SETTINGS, type CollageExportSettings } from "./project-store";

export const COLLAGE_VERSION = 1;

/** Dados para listar a colagem sem abrir o arquivo inteiro. */
export interface CollageSummary {
  kind: "collage";
  name: string;
  createdAt: number;
  updatedAt: number;
  photoCount: number;
  aspect: AspectRatio;
  layoutId: string;
  /** Miniatura da colagem (data URL JPEG), ou `null` se ainda não foi gerada. */
  cover: string | null;
}

export interface CollageFile {
  version: number;
  summary: CollageSummary;
  /** Fotos na ordem das células. */
  photos: SavedMedia[];
  /** Imagem importada só para o fundo (uma foto da colagem usada como fundo não entra aqui). */
  backdrop: SavedMedia | null;
  design: CollageDesign;
  export: CollageExportSettings;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, lo = -Infinity, hi = Infinity) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const isAspect = (v: unknown): v is AspectRatio => typeof v === "string" && ASPECT_RATIOS.includes(v as AspectRatio);
const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v);

function parseMedia(v: unknown): SavedMedia | null {
  if (!isRecord(v) || typeof v.id !== "string" || typeof v.uri !== "string") return null;
  return {
    id: v.id,
    uri: v.uri,
    name: typeof v.name === "string" ? v.name : v.uri,
    kind: "image",
    size: num(v.size, 0, 0),
    modifiedMs: typeof v.modifiedMs === "number" ? v.modifiedMs : undefined,
  };
}

/** Resumo válido ou `null` (projetos de vídeo e entradas desconhecidas ficam fora da lista). */
export function parseCollageSummary(v: unknown): CollageSummary | null {
  if (!isRecord(v) || v.kind !== "collage") return null;
  return {
    kind: "collage",
    name: typeof v.name === "string" ? v.name : "",
    createdAt: num(v.createdAt, 0),
    updatedAt: num(v.updatedAt, 0),
    photoCount: num(v.photoCount, 0, 0),
    aspect: isAspect(v.aspect) ? v.aspect : DEFAULT_DESIGN.aspect,
    layoutId: typeof v.layoutId === "string" ? v.layoutId : DEFAULT_DESIGN.layoutId,
    cover: typeof v.cover === "string" && v.cover.startsWith("data:image/") ? v.cover : null,
  };
}

/** Só as entradas de `rec` que passam em `parse`. */
function records<T>(rec: unknown, parse: (v: Record<string, unknown>) => T | null): Record<string, T> {
  if (!isRecord(rec)) return {};
  const out: Record<string, T> = {};
  for (const [id, v] of Object.entries(rec)) {
    const parsed = isRecord(v) ? parse(v) : null;
    if (parsed) out[id] = parsed;
  }
  return out;
}

function parseCrop(v: Record<string, unknown>): CellCrop | null {
  return { zoom: num(v.zoom, 1, 1, MAX_ZOOM), cx: num(v.cx, 0.5, 0, 1), cy: num(v.cy, 0.5, 0, 1) };
}

function parseEdit(v: Record<string, unknown>): PhotoEdit | null {
  const rot = num(v.rot, 0, 0, 3);
  const crop = isRecord(v.crop)
    ? normalizeEditCrop({ x: num(v.crop.x, 0), y: num(v.crop.y, 0), w: num(v.crop.w, 1), h: num(v.crop.h, 1) })
    : undefined;
  return {
    rot: Math.round(rot) as PhotoEdit["rot"],
    flip: v.flip === true,
    ...(crop ? { crop } : {}),
    ...(isRecord(v.filter) ? { filter: parseFilter(v.filter) } : {}),
  };
}

function parseFree(v: Record<string, unknown>): FreeItem | null {
  return clampFreeItem({
    x: num(v.x, 0.5),
    y: num(v.y, 0.5),
    scale: num(v.scale, 0.4),
    rot: num(v.rot, 0),
    z: num(v.z, 0),
  });
}

function parseFilter(v: unknown): FilterSettings {
  if (!isRecord(v)) return DEFAULT_FILTER;
  return {
    ...DEFAULT_FILTER,
    ...(typeof v.preset === "string" ? { preset: v.preset as FilterSettings["preset"] } : {}),
    intensity: num(v.intensity, DEFAULT_FILTER.intensity, 0, 1),
    adjust: { ...NEUTRAL_ADJUST, ...(isRecord(v.adjust) ? (v.adjust as Partial<FilterSettings["adjust"]>) : {}) },
  };
}

function parseTexts(v: unknown): CollageText[] {
  return sanitizeTexts(v).map(({ id, text, x, y, size, color, font, bold, style, accent, align }) => ({
    id,
    text,
    x,
    y,
    size,
    color,
    font,
    bold,
    style,
    accent,
    align,
  }));
}

/**
 * Completa um design salvo com os padrões atuais: arquivos antigos (ou editados à mão)
 * nunca deixam o editor com campos faltando ou fora da faixa.
 */
export function designWithDefaults(raw: unknown): CollageDesign {
  const d = DEFAULT_DESIGN;
  const v = isRecord(raw) ? raw : {};
  const backdrop = isRecord(v.backdrop) ? v.backdrop : {};
  const frame = isRecord(v.frame) ? v.frame : {};
  return {
    aspect: isAspect(v.aspect) ? v.aspect : d.aspect,
    layoutId: typeof v.layoutId === "string" && v.layoutId ? v.layoutId : d.layoutId,
    margin: num(v.margin, d.margin, 0, 400),
    spacing: num(v.spacing, d.spacing, 0, 400),
    radius: num(v.radius, d.radius, 0, 400),
    background: isColor(v.background) ? v.background : d.background,
    backdrop: {
      id: typeof backdrop.id === "string" ? backdrop.id : null,
      blur: num(backdrop.blur, DEFAULT_BACKDROP.blur, 0, 1),
      dim: num(backdrop.dim, DEFAULT_BACKDROP.dim, 0, 1),
    },
    crops: records(v.crops, parseCrop),
    edits: records(v.edits, parseEdit),
    free: records(v.free, parseFree),
    frame: {
      border: num(frame.border, DEFAULT_FRAME.border, 0, 200),
      color: isColor(frame.color) ? frame.color : DEFAULT_FRAME.color,
      shadow: num(frame.shadow, DEFAULT_FRAME.shadow, 0, 1),
    },
    texts: parseTexts(v.texts),
    filter: parseFilter(v.filter),
  };
}

function parseExport(v: unknown): CollageExportSettings {
  const d = DEFAULT_EXPORT_SETTINGS;
  if (!isRecord(v)) return d;
  return {
    exportFormat: v.exportFormat === "png" || v.exportFormat === "jpeg" ? v.exportFormat : d.exportFormat,
    jpegQuality: num(v.jpegQuality, d.jpegQuality, 0.6, 1),
    exportQuality:
      v.exportQuality === "standard" || v.exportQuality === "high" || v.exportQuality === "max"
        ? v.exportQuality
        : d.exportQuality,
    askDestination: v.askDestination === true,
  };
}

/**
 * Lê o arquivo de uma colagem. Tolerante: campos ausentes recebem o padrão e fotos
 * inválidas são ignoradas. `null` se não for uma colagem ou for de uma versão futura.
 */
export function parseCollageFile(json: string): CollageFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(raw) || typeof raw.version !== "number" || raw.version > COLLAGE_VERSION) return null;
  const summary = parseCollageSummary(raw.summary);
  if (!summary || !Array.isArray(raw.photos)) return null;
  return {
    version: raw.version,
    summary,
    photos: raw.photos.map(parseMedia).filter((m): m is SavedMedia => m !== null),
    backdrop: parseMedia(raw.backdrop),
    design: designWithDefaults(raw.design),
    export: parseExport(raw.export),
  };
}

const remapKeys = <T>(rec: Readonly<Record<string, T>>, idMap: ReadonlyMap<string, string>): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const [id, value] of Object.entries(rec)) out[idMap.get(id) ?? id] = value;
  return out;
};

/**
 * Design com os ids de mídia atualizados. Um arquivo modificado depois de salvo ganha
 * outro id ao ser reaberto; enquadramento, ajustes, posição e fundo seguem para o novo.
 */
export function remapDesign(design: CollageDesign, idMap: ReadonlyMap<string, string>): CollageDesign {
  const bd = design.backdrop.id;
  return {
    ...design,
    crops: remapKeys(design.crops, idMap),
    edits: remapKeys(design.edits, idMap),
    free: remapKeys(design.free, idMap),
    backdrop: bd ? { ...design.backdrop, id: idMap.get(bd) ?? bd } : design.backdrop,
  };
}

/** Conteúdo comparável: igual ⇒ não há nada novo para gravar (data e miniatura não contam). */
export function collageFingerprint(file: CollageFile): string {
  const { updatedAt: _updatedAt, cover: _cover, ...summary } = file.summary;
  return JSON.stringify({ ...file, summary });
}
