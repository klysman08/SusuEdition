/**
 * Textos sobre o vídeo. Cada texto tem um intervalo próprio (ou cobre o vídeo inteiro),
 * posição, fonte, estilo e animação de entrada/saída.
 *
 * Os textos ativos num instante são desenhados num canvas 2D transparente do tamanho
 * do quadro, que o compositor WebGL põe por cima de tudo (`Compositor.draw(…, overlay)`).
 * O mesmo código roda na prévia e no Worker de exportação, então o resultado é igual.
 */
import type { Size } from "../types";

export const TEXT_FONTS = ["sans", "serif", "display", "mono", "hand"] as const;
export type TextFont = (typeof TEXT_FONTS)[number];

export const TEXT_STYLES = ["plain", "shadow", "outline", "box"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

export const TEXT_ANIMATIONS = ["none", "fade", "rise", "pop", "typewriter"] as const;
export type TextAnimation = (typeof TEXT_ANIMATIONS)[number];

export interface TextOverlay {
  id: string;
  text: string;
  /** Intervalo em segundos de vídeo (ignorado quando `wholeVideo`). */
  startSec: number;
  endSec: number;
  /** Aparece do início ao fim do vídeo, acompanhando mudanças de duração. */
  wholeVideo: boolean;
  /** Centro do bloco de texto, em fração do quadro (0..1). */
  x: number;
  y: number;
  /** Altura da letra em fração do lado menor do quadro. */
  size: number;
  color: string;
  font: TextFont;
  bold: boolean;
  style: TextStyle;
  /** Cor da sombra, do contorno ou da caixa. */
  accent: string;
  align: TextAlign;
  animation: TextAnimation;
}

export const TEXT_SIZE = { min: 0.03, max: 0.2, default: 0.075 } as const;
/** Menor duração de um texto (s). */
export const MIN_TEXT_SEC = 0.3;

/** Famílias de sistema: existem também no Worker (sem depender de fontes da página). */
export const FONT_FAMILIES: Record<TextFont, string> = {
  sans: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Noto Serif", "Times New Roman", serif',
  // Fontes já pretas por natureza: pedir negrito faria o navegador engrossar de novo (borrão).
  display: 'Impact, "Arial Black", "sans-serif-black", "Roboto Black", sans-serif',
  mono: 'ui-monospace, "Cascadia Mono", Consolas, "Roboto Mono", monospace',
  hand: '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Dancing Script", cursive',
};

export const DEFAULT_TEXT: Omit<TextOverlay, "id" | "text" | "startSec" | "endSec"> = {
  wholeVideo: false,
  x: 0.5,
  y: 0.8,
  size: TEXT_SIZE.default,
  color: "#ffffff",
  font: "sans",
  bold: true,
  style: "shadow",
  accent: "#000000",
  align: "center",
  animation: "fade",
};

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v);
const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;

/** Lê textos de um projeto salvo: descarta o que não é texto e completa campos faltando. */
export function sanitizeTexts(raw: unknown): TextOverlay[] {
  if (!Array.isArray(raw)) return [];
  const out: TextOverlay[] = [];
  for (const r of raw) {
    if (typeof r !== "object" || r === null) continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.text !== "string") continue;
    const startSec = num(o.startSec, 0, 0, 1e6);
    const d = DEFAULT_TEXT;
    out.push({
      id: o.id,
      text: o.text,
      startSec,
      endSec: Math.max(startSec + MIN_TEXT_SEC, num(o.endSec, startSec + 3, 0, 1e6)),
      wholeVideo: o.wholeVideo === true,
      x: num(o.x, d.x, 0, 1),
      y: num(o.y, d.y, 0, 1),
      size: num(o.size, d.size, TEXT_SIZE.min, TEXT_SIZE.max),
      color: isHex(o.color) ? o.color : d.color,
      font: oneOf(o.font, TEXT_FONTS, d.font),
      bold: typeof o.bold === "boolean" ? o.bold : d.bold,
      style: oneOf(o.style, TEXT_STYLES, d.style),
      accent: isHex(o.accent) ? o.accent : d.accent,
      align: oneOf(o.align, TEXT_ALIGNS, d.align),
      animation: oneOf(o.animation, TEXT_ANIMATIONS, d.animation),
    });
  }
  return out;
}

/** Intervalo efetivo do texto num vídeo de `durationSec`. */
export function textSpan(text: TextOverlay, durationSec: number): { start: number; end: number } {
  if (text.wholeVideo) return { start: 0, end: durationSec };
  const start = Math.min(Math.max(0, text.startSec), durationSec);
  return { start, end: Math.min(Math.max(start, text.endSec), durationSec) };
}

export interface TextFrameState {
  alpha: number;
  scale: number;
  /** Deslocamento vertical em fração da altura. */
  dy: number;
  /** Quantos caracteres aparecem (máquina de escrever); `Infinity` = todos. */
  chars: number;
}

const easeOut = (p: number) => 1 - (1 - p) ** 3;
const easeOutBack = (p: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Estado do texto no instante `t`; `null` fora do intervalo dele.
 * `still`: sem animação (prévia pausada, para editar vendo o texto inteiro).
 */
export function textStateAt(text: TextOverlay, t: number, durationSec: number, still = false): TextFrameState | null {
  const { start, end } = textSpan(text, durationSec);
  const span = end - start;
  if (span <= 0 || t < start || t > end || !text.text.trim()) return null;
  const state: TextFrameState = { alpha: 1, scale: 1, dy: 0, chars: Infinity };
  if (still || text.animation === "none") return state;

  // Texto do vídeo inteiro: entra no começo e sai no fim como os demais.
  const inDur = Math.min(0.45, span / 3);
  const outDur = Math.min(0.3, span / 3);
  const pin = inDur > 0 ? clamp01((t - start) / inDur) : 1;
  const pout = outDur > 0 ? clamp01((end - t) / outDur) : 1;

  switch (text.animation) {
    case "fade":
      state.alpha = Math.min(pin, pout);
      break;
    case "rise":
      state.alpha = Math.min(pin, pout);
      state.dy = (1 - easeOut(pin)) * 0.05;
      break;
    case "pop":
      state.alpha = Math.min(clamp01(pin * 2), pout);
      state.scale = 0.55 + 0.45 * easeOutBack(pin);
      break;
    case "typewriter": {
      const total = [...text.text].length;
      const typeDur = Math.min(span * 0.6, Math.max(0.4, total * 0.05));
      state.chars = Math.floor(total * clamp01((t - start) / typeDur));
      state.alpha = pout;
      break;
    }
  }
  return state;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function fontString(text: Pick<TextOverlay, "font" | "bold">, px: number): string {
  const weight = text.font === "display" ? 400 : text.bold ? 700 : 400;
  return `${weight} ${Math.max(1, Math.round(px))}px ${FONT_FAMILIES[text.font]}`;
}

/** Quebra em linhas que cabem em `maxWidth` (respeita as quebras digitadas). */
export function wrapLines(ctx: Ctx2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/(\s+)/).filter((w) => w.length > 0);
    let line = "";
    for (const word of words) {
      const next = line + word;
      if (line.trim() && ctx.measureText(next.trimEnd()).width > maxWidth) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

/** O que define a aparência e o lugar de um texto (sem tempo nem animação). */
export type TextLook = Pick<
  TextOverlay,
  "text" | "x" | "y" | "size" | "color" | "font" | "bold" | "style" | "accent" | "align"
>;

interface TextLayout {
  px: number;
  lines: string[];
  widths: number[];
  lineH: number;
  blockW: number;
  blockH: number;
  pad: number;
  /** Centro do bloco (px), já mantido dentro do quadro. */
  cx: number;
  cy: number;
}

function layoutText(ctx: Ctx2D, text: TextLook, size: Size): TextLayout {
  const short = Math.min(size.width, size.height);
  const px = text.size * short;
  ctx.font = fontString(text, px);
  const lines = wrapLines(ctx, text.text, size.width * 0.9);
  const lineH = px * 1.22;
  const widths = lines.map((l) => ctx.measureText(l).width);
  const blockW = Math.max(1, ...widths);
  const blockH = lines.length * lineH;
  const pad = text.style === "box" ? px * 0.32 : px * 0.1;

  // O bloco inteiro fica dentro do quadro (com uma folga).
  const halfW = blockW / 2 + pad;
  const halfH = blockH / 2 + pad;
  const cx = Math.min(size.width - halfW, Math.max(halfW, text.x * size.width));
  const cy = Math.min(size.height - halfH, Math.max(halfH, text.y * size.height));
  return { px, lines, widths, lineH, blockW, blockH, pad, cx, cy };
}

/** Caixa (px do quadro) que o texto ocupa, com a folga do estilo. */
export function textBox(ctx: Ctx2D, text: TextLook, size: Size): { x: number; y: number; w: number; h: number } {
  const l = layoutText(ctx, text, size);
  const w = l.blockW + l.pad * 2;
  const h = l.blockH + l.pad * 2;
  return { x: l.cx - w / 2, y: l.cy - h / 2, w, h };
}

/** Estado de um texto parado e inteiro (colagem, prévia pausada). */
export const STILL_TEXT: TextFrameState = { alpha: 1, scale: 1, dy: 0, chars: Infinity };

/** Desenha um texto no seu estado do momento. O canvas tem o tamanho do quadro. */
export function drawText(ctx: Ctx2D, text: TextLook, state: TextFrameState, size: Size): void {
  const { px, lines, widths, lineH, blockW, blockH, pad, cx, cy: baseY } = layoutText(ctx, text, size);
  const cy = baseY + state.dy * size.height;

  ctx.save();
  ctx.globalAlpha = clamp01(state.alpha);
  ctx.translate(cx, cy);
  if (state.scale !== 1) ctx.scale(state.scale, state.scale);
  ctx.textBaseline = "middle";
  ctx.textAlign = text.align;
  ctx.lineJoin = "round";

  const anchorX = text.align === "left" ? -blockW / 2 : text.align === "right" ? blockW / 2 : 0;
  let remaining = state.chars;
  lines.forEach((full, i) => {
    if (remaining <= 0) return;
    const chars = [...full];
    const line = remaining >= chars.length ? full : chars.slice(0, remaining).join("");
    remaining -= chars.length + 1; // +1: a quebra de linha conta como um caractere
    const y = -blockH / 2 + lineH * (i + 0.5);
    const w = widths[i] ?? 0;

    if (text.style === "box" && w > 0) {
      const left = text.align === "left" ? anchorX : text.align === "right" ? anchorX - w : -w / 2;
      ctx.fillStyle = text.accent;
      roundRect(ctx, left - pad, y - lineH / 2 - pad * 0.15, w + pad * 2, lineH + pad * 0.3, px * 0.18);
    }
    if (text.style === "shadow") {
      ctx.shadowColor = text.accent + "b3";
      ctx.shadowBlur = px * 0.28;
      ctx.shadowOffsetY = px * 0.06;
    }
    if (text.style === "outline") {
      ctx.strokeStyle = text.accent;
      ctx.lineWidth = Math.max(1, px * 0.14);
      ctx.strokeText(line, anchorX, y);
    }
    ctx.fillStyle = text.color;
    ctx.fillText(line, anchorX, y);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  });
  ctx.restore();
}

/** Camada pronta para o compositor; `version` muda quando o conteúdo muda. */
export interface TextOverlayFrame {
  source: TexImageSource;
  version: number;
}

/**
 * Desenha os textos ativos num canvas transparente reaproveitado e só redesenha
 * quando algo visível muda (texto parado não custa nada por quadro).
 */
export class TextLayerRenderer {
  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private ctx: Ctx2D | null = null;
  private signature = "";
  private version = 0;
  private keys = new WeakMap<TextOverlay, string>();

  render(
    texts: readonly TextOverlay[],
    t: number,
    durationSec: number,
    size: Size,
    still = false,
  ): TextOverlayFrame | null {
    const active: [TextOverlay, TextFrameState][] = [];
    for (const text of texts) {
      const state = textStateAt(text, t, durationSec, still);
      if (state && state.alpha > 0.002) active.push([text, state]);
    }
    if (active.length === 0) {
      this.signature = "";
      return null;
    }
    const ctx = this.context(size);
    if (!ctx || !this.canvas) return null;

    const signature = [
      size.width,
      size.height,
      ...active.map(
        ([text, s]) => `${this.key(text)}|${s.alpha.toFixed(3)}|${s.scale.toFixed(3)}|${s.dy.toFixed(4)}|${s.chars}`,
      ),
    ].join(";");
    if (signature !== this.signature) {
      this.signature = signature;
      this.version++;
      ctx.clearRect(0, 0, size.width, size.height);
      for (const [text, state] of active) drawText(ctx, text, state, size);
    }
    return { source: this.canvas, version: this.version };
  }

  private key(text: TextOverlay): string {
    let k = this.keys.get(text);
    if (!k) {
      k = JSON.stringify(text);
      this.keys.set(text, k);
    }
    return k;
  }

  private context(size: Size): Ctx2D | null {
    if (!this.canvas) {
      this.canvas =
        typeof OffscreenCanvas === "function"
          ? new OffscreenCanvas(size.width, size.height)
          : Object.assign(document.createElement("canvas"), { width: size.width, height: size.height });
      this.ctx = this.canvas.getContext("2d") as Ctx2D | null;
    }
    if (this.canvas.width !== size.width || this.canvas.height !== size.height) {
      this.canvas.width = size.width;
      this.canvas.height = size.height;
      this.signature = "";
    }
    return this.ctx;
  }
}
