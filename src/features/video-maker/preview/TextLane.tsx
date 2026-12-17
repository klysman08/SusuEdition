import { Type } from "lucide-react";
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { MIN_TEXT_SEC, textSpan, type TextOverlay } from "@/engine/render/text";
import { useCoarsePointer } from "@/lib/screen";
import { cn } from "@/lib/utils";

import { videoProjectStore } from "../store";
import { clampSpan, packRows, textUi } from "../text-actions";
import { snapTime } from "../timeline-edit";

const ROW_H = 20;
/** Celular: barras mais altas para o dedo. */
const ROW_H_TOUCH = 30;

/** "tap": toque numa barra não selecionada no celular (arrastar ali rola a faixa). */
type Mode = "move" | "start" | "end" | "tap";

interface DragState {
  id: string;
  mode: Mode;
  startX: number;
  start: number;
  end: number;
  moved: boolean;
}

/**
 * Faixa dos textos, abaixo das mídias: cada texto é uma barra no seu intervalo.
 * Arrastar a barra move o texto; as alças mudam início e fim (imãs no cursor e nas
 * batidas; Alt desliga). Um toque seleciona e abre a ferramenta "Texto". No celular só
 * o texto selecionado se arrasta; nos outros o dedo rola a faixa.
 */
export function TextLane({
  texts,
  pps,
  durationSec,
  snapPoints,
  onOpenText,
}: {
  texts: readonly TextOverlay[];
  pps: number;
  durationSec: number;
  /** Tempos onde as bordas imantam (batidas e cursor), em ordem. */
  snapPoints: () => number[];
  onOpenText: (id: string) => void;
}) {
  const { t } = useTranslation();
  const selectedId = useStore(textUi, (s) => s.selectedId);
  const touch = useCoarsePointer();
  const rowH = touch ? ROW_H_TOUCH : ROW_H;
  const drag = useRef<DragState | null>(null);
  const [draft, setDraft] = useState<{ id: string; start: number; end: number } | null>(null);

  const spans = useMemo(
    () =>
      texts.map((x) => {
        const s = draft?.id === x.id ? draft : { ...textSpan(x, durationSec), id: x.id };
        return { id: x.id, start: s.start, end: s.end };
      }),
    [texts, durationSec, draft],
  );
  const rows = useMemo(() => packRows(spans), [spans]);
  const rowCount = Math.max(1, ...[...rows.values()].map((r) => r + 1));

  const snap = (time: number, e: PointerEvent) =>
    e.altKey ? { time, snapped: false } : snapTime(time, snapPoints(), 7 / pps);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const bar = (e.target as HTMLElement).closest<HTMLElement>("[data-text]");
    if (!bar?.dataset.text || e.button !== 0) return;
    e.stopPropagation();
    const span = spans.find((s) => s.id === bar.dataset.text);
    if (!span) return;
    const edge = (e.target as HTMLElement).closest<HTMLElement>("[data-edge]")?.dataset.edge as Mode | undefined;
    const mode: Mode = edge ?? (e.pointerType !== "mouse" && span.id !== selectedId ? "tap" : "move");
    drag.current = { id: span.id, mode, startX: e.clientX, start: span.start, end: span.end, moved: false };
    if (mode !== "tap") e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const st = drag.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    if (!st.moved && Math.abs(dx) < 4) return;
    if (st.mode === "tap") {
      st.moved = true;
      return;
    }
    st.moved = true;
    const dt = dx / pps;
    const len = st.end - st.start;
    let start = st.start;
    let end = st.end;
    if (st.mode === "move") {
      start = Math.max(0, Math.min(durationSec - len, st.start + dt));
      const a = snap(start, e);
      const b = snap(start + len, e);
      if (a.snapped) start = a.time;
      else if (b.snapped) start = b.time - len;
      start = Math.max(0, Math.min(durationSec - len, start));
      end = start + len;
    } else if (st.mode === "start") {
      start = snap(Math.max(0, Math.min(st.end - MIN_TEXT_SEC, st.start + dt)), e).time;
      start = Math.max(0, Math.min(st.end - MIN_TEXT_SEC, start));
    } else {
      end = snap(Math.min(durationSec, Math.max(st.start + MIN_TEXT_SEC, st.end + dt)), e).time;
      end = Math.min(durationSec, Math.max(st.start + MIN_TEXT_SEC, end));
    }
    setDraft({ id: st.id, start, end });
  };

  const finish = (commit: boolean) => {
    const st = drag.current;
    drag.current = null;
    const d = draft;
    setDraft(null);
    if (!st) return;
    if (!st.moved) {
      if (commit) onOpenText(st.id);
      return;
    }
    if (commit && d && (Math.abs(d.start - st.start) > 0.004 || Math.abs(d.end - st.end) > 0.004)) {
      videoProjectStore.getState().patchText(st.id, { ...clampSpan(d.start, d.end, durationSec), wholeVideo: false });
    }
  };

  return (
    <div
      role="list"
      aria-label={t("text.laneLabel")}
      className="relative touch-none border-t border-border/60 pointer-coarse:touch-pan-x"
      style={{ height: rowCount * rowH + 4 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={() => drag.current && finish(false)}
    >
      {texts.map((x) => {
        const span = spans.find((s) => s.id === x.id)!;
        const selected = x.id === selectedId;
        const w = Math.max(6, (span.end - span.start) * pps);
        return (
          <div
            key={x.id}
            role="listitem"
            data-text={x.id}
            title={x.text}
            className={cn(
              "absolute flex cursor-grab items-center gap-1 overflow-hidden rounded px-1.5 text-[10px] leading-none font-medium whitespace-nowrap active:cursor-grabbing pointer-coarse:text-xs",
              selected
                ? "z-[1] bg-primary text-primary-foreground ring-1 ring-primary-foreground/40"
                : "bg-sky-500/80 text-white hover:bg-sky-500",
            )}
            style={{
              left: span.start * pps,
              width: w,
              top: 2 + (rows.get(x.id) ?? 0) * rowH,
              height: rowH - 3,
              touchAction: selected ? "none" : "pan-x",
            }}
          >
            <Type className="size-2.5 shrink-0" aria-hidden />
            <span className="truncate">{x.text.trim() || t("text.untitled")}</span>
            {selected && w >= 24 && (
              <>
                <span
                  data-edge="start"
                  className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-primary-foreground/50 pointer-coarse:w-5"
                />
                <span
                  data-edge="end"
                  className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-primary-foreground/50 pointer-coarse:w-5"
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
