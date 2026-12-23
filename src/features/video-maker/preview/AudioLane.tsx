import { memo, useEffect, useMemo, useRef } from "react";

import { peakInRange } from "@/engine/audio";
import type { RhythmBeat, TimelineResult } from "@/engine/timeline";
import { useTheme } from "@/lib/theme";

interface Props {
  height: number;
  /** Trecho desenhado, em pixels do conteúdo (o visível mais uma folga dos dois lados). */
  from: number;
  to: number;
  pxPerSec: number;
  timeline: TimelineResult;
  /** Batidas em tempo de timeline (0 = início do vídeo). */
  beats: readonly RhythmBeat[];
  /** Picos 0..1 da música inteira. */
  peaks: readonly number[];
  musicDurationSec: number;
  /** Onde cada áudio depois do primeiro começa (tempo de timeline) e o nome dele. */
  joins: readonly { timeSec: number; endSec: number; name: string }[];
}

const BAR_W = 2;
const BAR_STEP = 3;
/** Maior lado de canvas aceito com folga por qualquer GPU de celular. */
const MAX_CANVAS_PX = 8192;

function cssVar(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

/** Corta o texto com reticências para caber em `max` pixels. */
function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let end = text.length - 1;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > max) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

/**
 * Faixa de áudio da timeline: a waveform do trecho usado da música e uma marca por
 * batida reconhecida — batidas comuns curtas, inícios de compasso mais altos, mudanças
 * de seção na altura toda. Batidas onde cai um corte ficam destacadas na cor principal;
 * cortes fora de batida aparecem como um entalhe na base.
 *
 * O canvas cobre só um trecho ao redor da área visível: com zoom alto a faixa pode ter
 * dezenas de milhares de pixels sem custar memória, e rolar não redesenha nada até sair
 * do trecho.
 */
export const AudioLane = memo(function AudioLane({
  height,
  from,
  to,
  pxPerSec,
  timeline,
  beats,
  peaks,
  musicDurationSec,
  joins,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { resolvedTheme } = useTheme();
  const plan = timeline.audio;
  const width = Math.max(0, to - from);

  // Normaliza pelo pico do trecho usado: músicas baixas também ocupam a altura toda.
  const norm = useMemo(() => {
    if (!plan || musicDurationSec <= 0 || peaks.length === 0) return 1;
    const perSec = peaks.length / musicDurationSec;
    return Math.max(0.05, peakInRange(peaks, plan.musicInSec * perSec, plan.musicOutSec * perSec));
  }, [peaks, plan, musicDurationSec]);

  const cuts = useMemo(() => timeline.segments.slice(1).map((s) => s.startSec), [timeline.segments]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1, MAX_CANVAS_PX / width);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const primary = cssVar(canvas, "--primary", "#e11d48");
    const fg = cssVar(canvas, "--foreground", "#111");
    const bg = cssVar(canvas, "--background", "#fff");
    const d = timeline.durationSec;
    const xOf = (t: number) => t * pxPerSec - from;

    // Waveform (colunas alinhadas à grade do conteúdo: não "tremem" ao rolar).
    if (plan && musicDurationSec > 0 && peaks.length > 0) {
      const perSec = peaks.length / musicDurationSec;
      const musicLen = plan.musicOutSec - plan.musicInSec;
      const fade = plan.fadeOutSec;
      const mid = height / 2;
      ctx.fillStyle = primary;
      for (let x = -(from % BAR_STEP); x < width; x += BAR_STEP) {
        const t0 = (from + x) / pxPerSec;
        const t1 = (from + x + BAR_STEP) / pxPerSec;
        if (t1 <= 0 || t0 >= musicLen) continue;
        const p = peakInRange(peaks, (plan.musicInSec + t0) * perSec, (plan.musicInSec + t1) * perSec) / norm;
        const gain = fade > 0 && t0 > d - fade ? Math.max(0, (d - t0) / fade) : 1;
        const h = Math.max(1, Math.min(1, p) * gain * (height - 6));
        ctx.globalAlpha = 0.28 + 0.34 * gain;
        ctx.fillRect(x, mid - h / 2, BAR_W, h);
      }
    }

    // Cortes fora de batida: entalhe na base.
    const beatSet = new Set(beats.map((b) => Math.round(b.timeSec * 1000)));
    const cutSet = new Set(cuts.map((c) => Math.round(c * 1000)));
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.5;
    for (const c of cuts) {
      if (beatSet.has(Math.round(c * 1000))) continue;
      const x = xOf(c);
      if (x < -2 || x > width + 2) continue;
      ctx.fillRect(Math.round(x), height - Math.min(8, height * 0.3), 1, Math.min(8, height * 0.3));
    }

    // Batidas. Muito juntas (zoom baixo): só compassos, seções e as que têm corte.
    let spacing = Infinity;
    if (beats.length > 1) {
      const span = beats.at(-1)!.timeSec - beats[0]!.timeSec;
      spacing = (span / (beats.length - 1)) * pxPerSec;
    }
    const dense = spacing < 4;
    for (const b of beats) {
      const x = xOf(b.timeSec);
      if (x < -4 || x > width + 4) continue;
      const section = (b.boundary ?? 0) > 0;
      const bar = (b.bar ?? 0) > 0;
      if (b.manual) {
        // Marcador manual: linha âmbar com uma bandeirinha (preenchida quando há corte nele).
        const xi = Math.round(x);
        ctx.fillStyle = "#f59e0b";
        ctx.globalAlpha = 1;
        ctx.fillRect(xi - 1, 0, 2, height);
        ctx.beginPath();
        ctx.moveTo(xi + 1, 0);
        ctx.lineTo(xi + 9, 4);
        ctx.lineTo(xi + 1, 8);
        ctx.closePath();
        ctx.fill();
        if (cutSet.has(Math.round(b.timeSec * 1000))) {
          ctx.beginPath();
          ctx.arc(xi, height - 4, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      if (cutSet.has(Math.round(b.timeSec * 1000))) {
        ctx.fillStyle = primary;
        ctx.globalAlpha = 1;
        ctx.fillRect(Math.round(x) - 1, 0, 2, height);
        ctx.beginPath();
        ctx.arc(Math.round(x), 4, 3.5, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (dense && !section && !bar) continue;
      ctx.fillStyle = fg;
      ctx.globalAlpha = section ? 0.85 : bar ? 0.7 : 0.42;
      const h = section ? height : bar ? Math.max(9, height * 0.42) : Math.max(5, height * (0.16 + 0.12 * b.strength));
      ctx.fillRect(Math.round(x), 0, section ? 2 : 1, h);
    }
    // Emendas entre os áudios: linha tracejada e o nome de quem entra.
    ctx.font = "500 10px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    for (const join of joins) {
      const x = Math.round(xOf(join.timeSec));
      if (x > width || xOf(join.endSec) < 0) continue;
      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.9;
      for (let y = 0; y < height; y += 5) ctx.fillRect(x, y, 1, 3);
      const room = xOf(join.endSec) - x - 14;
      if (room < 24 || height < 28) continue;
      const name = fitText(ctx, `♪ ${join.name}`, Math.min(room, 150));
      const w = ctx.measureText(name).width + 8;
      ctx.fillStyle = bg;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(x + 3, height - 17, w, 14, 4);
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.globalAlpha = 1;
      ctx.fillText(name, x + 7, height - 9.5);
    }
    ctx.globalAlpha = 1;
  }, [height, width, from, pxPerSec, timeline, plan, beats, cuts, peaks, musicDurationSec, joins, norm, resolvedTheme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none absolute top-0 block"
      style={{ left: from, width, height }}
    />
  );
});
