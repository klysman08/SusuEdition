/**
 * Textos sobre a colagem: os mesmos estilos dos textos do vídeo, sem tempo nem
 * animação. Desenhados num canvas 2D transparente por cima de tudo (depois do filtro,
 * para as cores do texto não mudarem), igual na prévia e no Worker de export.
 */
import { DEFAULT_TEXT, drawText, STILL_TEXT, type TextLook } from "../render/text";
import type { Size } from "../types";

export interface CollageText extends TextLook {
  id: string;
}

export const DEFAULT_COLLAGE_TEXT: Omit<CollageText, "id" | "text"> = {
  x: DEFAULT_TEXT.x,
  y: 0.85,
  size: DEFAULT_TEXT.size,
  color: DEFAULT_TEXT.color,
  font: DEFAULT_TEXT.font,
  bold: DEFAULT_TEXT.bold,
  style: DEFAULT_TEXT.style,
  accent: DEFAULT_TEXT.accent,
  align: DEFAULT_TEXT.align,
};

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function hasVisibleText(texts: readonly CollageText[]): boolean {
  return texts.some((t) => t.text.trim().length > 0);
}

/** Limpa o canvas (do tamanho da saída) e desenha todos os textos. */
export function drawCollageTexts(ctx: Ctx2D, texts: readonly CollageText[], size: Size): void {
  ctx.clearRect(0, 0, size.width, size.height);
  for (const text of texts) if (text.text.trim()) drawText(ctx, text, STILL_TEXT, size);
}
