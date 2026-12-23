/** Trecho da faixa do tempo que é desenhado: o visível mais uma folga dos dois lados. */
export interface TimelineWindow {
  /** Início e fim em pixels do conteúdo (0 = começo do vídeo). */
  from: number;
  to: number;
}

const pageSize = (viewW: number) => Math.max(1, Math.round(viewW / 2));

/** Página (meia tela) da rolagem. Pode ser negativa: no celular há folga antes do começo. */
export function pageAt(scroll: number, viewW: number): number {
  return Math.floor(scroll / pageSize(viewW));
}

/**
 * Trecho desenhado na página `page`: uma tela inteira de folga de cada lado, para a
 * inércia da rolagem não chegar a uma parte vazia antes do próximo desenho.
 */
export function timelineWindow(page: number, viewW: number, contentW: number): TimelineWindow {
  const size = pageSize(viewW);
  const from = Math.min(contentW, Math.max(0, page * size - viewW));
  const to = Math.min(contentW, Math.max(from, (page + 1) * size + 2 * viewW));
  return { from, to };
}

/** Índices `[primeiro, fim)` dos segmentos que tocam o intervalo `[fromSec, toSec]`. */
export function visibleRange(
  segments: readonly { startSec: number; durationSec: number }[],
  fromSec: number,
  toSec: number,
): [number, number] {
  let lo = 0;
  let hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const s = segments[mid]!;
    if (s.startSec + s.durationSec < fromSec) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < segments.length && segments[end]!.startSec <= toSec) end++;
  return [lo, end];
}
