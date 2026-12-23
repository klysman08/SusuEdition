import { useEffect, useRef, type PointerEvent } from "react";

import type { TimelineResult } from "@/engine/timeline";
import { useTheme } from "@/lib/theme";

import type { PreviewPlayer } from "./preview-player";

const HEIGHT = 14;

/**
 * O vídeo inteiro numa tira: um traço por mídia (vídeos mais fortes que fotos), a parte
 * que a faixa do tempo mostra agora e o cursor. Arrastar leva a qualquer ponto de uma vez
 * — com centenas de mídias a faixa tem dezenas de telas de largura.
 */
export function TimelineOverview({
  timeline,
  player,
  selectedId,
  width,
  visibleSec,
}: {
  timeline: TimelineResult;
  player: PreviewPlayer | null;
  selectedId: string | null;
  width: number;
  /** Quantos segundos cabem na tela da faixa. */
  visibleSec: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const { resolvedTheme } = useTheme();
  const d = Math.max(0.001, timeline.durationSec);
  const scale = width / d;
  const windowW = Math.max(16, visibleSec * scale);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || width <= 0) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(HEIGHT * dpr);
    const style = getComputedStyle(canvas);
    const fg = style.getPropertyValue("--foreground").trim() || "#888";
    const primary = style.getPropertyValue("--primary").trim() || "#e11d48";
    // Em pixels físicos: com muitas mídias cada traço tem um ou dois deles.
    const k = scale * dpr;
    const gap = k * (d / Math.max(1, timeline.segments.length)) > 3 ? 1 : 0;
    for (const seg of timeline.segments) {
      const x0 = Math.round(seg.startSec * k);
      const x1 = Math.round((seg.startSec + seg.durationSec) * k);
      const picked = seg.mediaId === selectedId;
      ctx.fillStyle = picked ? primary : fg;
      ctx.globalAlpha = picked ? 1 : seg.kind === "video" ? 0.5 : 0.2;
      const inset = picked ? 0 : seg.kind === "video" ? 0.12 : 0.24;
      ctx.fillRect(x0, canvas.height * inset, Math.max(1, x1 - x0 - gap), canvas.height * (1 - 2 * inset));
    }
  }, [timeline.segments, selectedId, width, scale, d, resolvedTheme]);

  useEffect(() => {
    if (!player || width <= 0) return;
    return player.onTick((time) => {
      const x = time * scale;
      if (cursorRef.current) cursorRef.current.style.transform = `translateX(${x}px)`;
      const left = Math.min(width - windowW, Math.max(0, x - windowW / 2));
      if (windowRef.current) windowRef.current.style.transform = `translateX(${left}px)`;
    });
  }, [player, width, scale, windowW]);

  const seek = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    player?.seek(((e.clientX - r.left) / Math.max(1, r.width)) * d);
  };
  const stop = () => {
    dragging.current = false;
  };

  return (
    // Atalho para o ponteiro: pelo teclado, a própria faixa do tempo percorre as mídias.
    <div
      aria-hidden
      className="group relative flex h-6 cursor-pointer touch-none items-center select-none"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        player?.pause();
        seek(e);
      }}
      onPointerMove={(e) => dragging.current && seek(e)}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    >
      <canvas ref={canvasRef} className="block rounded-sm" style={{ width, height: HEIGHT }} />
      <div
        ref={windowRef}
        className="pointer-events-none absolute inset-y-0.5 left-0 rounded-[5px] bg-foreground/8 ring-1 ring-foreground/45 transition-colors ring-inset group-active:bg-foreground/15"
        style={{ width: windowW }}
      />
      <div ref={cursorRef} className="pointer-events-none absolute inset-y-0 left-0 w-0.5 -translate-x-1/2">
        <span className="absolute inset-y-0 -left-px w-0.5 rounded-full bg-primary" />
      </div>
    </div>
  );
}
