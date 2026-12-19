/**
 * Estilo livre: cada foto é um cartão solto sobre o fundo, com posição, tamanho,
 * giro e camada próprios. Tudo em frações da saída, então preview e export batem.
 */
import type { Size } from "../types";
import type { CellRect } from "./layout";

export const FREE_LAYOUT_ID = "free";

export interface FreeItem {
  /** Centro em fração da largura/altura da saída. */
  x: number;
  y: number;
  /** Lado do quadrado de mesma área da foto, em fração do lado menor da saída. */
  scale: number;
  /** Giro em graus (horário). */
  rot: number;
  /** Camada: maior fica por cima. */
  z: number;
}

/** Moldura dos cartões no estilo livre. */
export interface FreeFrame {
  /** Borda em px numa saída de 1080 no lado menor. */
  border: number;
  color: string;
  /** Sombra 0..1. */
  shadow: number;
}

export const DEFAULT_FRAME: FreeFrame = { border: 0, color: "#ffffff", shadow: 0.5 };
export const FREE_SCALE = { min: 0.08, max: 1.6 } as const;
export const MAX_FRAME_BORDER = 80;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function isFreeLayout(layoutId: string): boolean {
  return layoutId === FREE_LAYOUT_ID;
}

/** Item dentro dos limites: centro na saída, escala na faixa, giro em −180..180. */
export function clampFreeItem(item: FreeItem): FreeItem {
  let rot = item.rot % 360;
  if (rot > 180) rot -= 360;
  if (rot <= -180) rot += 360;
  return {
    x: clamp(item.x, 0, 1),
    y: clamp(item.y, 0, 1),
    scale: clamp(item.scale, FREE_SCALE.min, FREE_SCALE.max),
    rot,
    z: item.z,
  };
}

/** Giro "imantado" em múltiplos de 90° quando está a menos de `snap` graus. */
export function snapAngle(deg: number, snap = 4): number {
  const nearest = Math.round(deg / 90) * 90;
  return Math.abs(deg - nearest) <= snap ? nearest + 0 : deg;
}

/** Inclinação leve e estável por foto (−6°..6°), para o espalhamento inicial. */
export function tiltFor(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const v = ((h >>> 0) % 13) - 6;
  return v !== 0 ? v : (h >>> 8) & 1 ? 3 : -3;
}

/** Fração da célula ocupada pelo cartão inicial (o resto vira respiro entre as fotos). */
const CELL_FILL = 0.88;

/**
 * Posição inicial de uma foto a partir da célula dela no layout automático: o
 * cartão, já inclinado e com a proporção da foto (`aspect` = largura/altura),
 * cabe na célula, então nada sai da colagem nem cobre a vizinha.
 */
export function freeItemFromCell(cell: CellRect, out: Size, id: string, z: number, aspect = 1): FreeItem {
  const short = Math.min(out.width, out.height);
  const rot = tiltFor(id);
  const a = Math.sqrt(aspect > 0 ? aspect : 1);
  const c = Math.abs(Math.cos((rot * Math.PI) / 180));
  const s = Math.abs(Math.sin((rot * Math.PI) / 180));
  // Caixa envolvente do cartão girado, por unidade de "lado": (a·c + s/a) × (a·s + c/a).
  const side = CELL_FILL * Math.min(cell.w / (a * c + s / a), cell.h / (a * s + c / a));
  return clampFreeItem({
    x: (cell.x + cell.w / 2) / out.width,
    y: (cell.y + cell.h / 2) / out.height,
    scale: side / short,
    rot,
    z,
  });
}

export interface FreeBox {
  cx: number;
  cy: number;
  /** Meia largura/altura da área da foto (px), sem a borda. */
  hw: number;
  hh: number;
  /** Radianos, horário. */
  angle: number;
}

/** Retângulo (px) de um cartão, com a proporção da foto editada. */
export function freeBox(item: FreeItem, edited: Size, out: Size): FreeBox {
  const short = Math.min(out.width, out.height);
  const a = edited.height > 0 ? edited.width / edited.height : 1;
  const side = item.scale * short;
  return {
    cx: item.x * out.width,
    cy: item.y * out.height,
    hw: (side * Math.sqrt(a)) / 2,
    hh: side / Math.sqrt(a) / 2,
    angle: (item.rot * Math.PI) / 180,
  };
}

/** Ponto (px) em coordenadas locais do cartão (origem no centro, sem giro). */
export function toLocal(box: Pick<FreeBox, "cx" | "cy" | "angle">, x: number, y: number): { x: number; y: number } {
  const dx = x - box.cx;
  const dy = y - box.cy;
  const c = Math.cos(box.angle);
  const s = Math.sin(box.angle);
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}

/** O ponto cai dentro do cartão (incluindo a borda `pad`)? */
export function insideBox(box: FreeBox, x: number, y: number, pad = 0): boolean {
  const p = toLocal(box, x, y);
  return Math.abs(p.x) <= box.hw + pad && Math.abs(p.y) <= box.hh + pad;
}
