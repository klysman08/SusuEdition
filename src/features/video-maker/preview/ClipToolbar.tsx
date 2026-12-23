import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crop,
  Lock,
  LockOpen,
  Minus,
  Plus,
  Scissors,
  SlidersHorizontal,
  SquareSplitHorizontal,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import type { TimelineResult } from "@/engine/timeline";
import { cn } from "@/lib/utils";

import { removeClip, splitClipAt, splittableAt } from "../clip-actions";
import { useProject } from "../hooks";
import { videoMediaStore, videoProjectStore } from "../store";
import { durationLimits } from "../timeline-edit";
import type { PreviewPlayer } from "./preview-player";
import { usePlayer } from "./use-preview-player";

const STEP = 0.1;

/** Ação da barra do celular: ícone com o nome embaixo. */
function BarAction({
  icon: Icon,
  label,
  onClick,
  disabled,
  active,
  danger,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-12 min-w-15 shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-accent disabled:opacity-35",
        active && "text-primary",
        danger && "text-destructive",
      )}
    >
      <Icon className="size-5" aria-hidden />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

/**
 * Ações da mídia selecionada na faixa do tempo: mudar de posição, ajustar a duração
 * em passos de 0,1 s, recortar (vídeos), cortar, abrir os demais ajustes e remover.
 *
 * `bar` (toque): ocupa o lugar da barra de ferramentas no rodapé, com o nome de cada ação
 * — selecionar uma mídia não empurra a faixa nem encolhe a prévia.
 */
export function ClipToolbar({
  id,
  timeline,
  player,
  onTrim,
  onCrop,
  onAdjust,
  onClose,
  bar = false,
}: {
  id: string;
  timeline: TimelineResult;
  /** O cursor de reprodução diz onde "dividir" corta. */
  player: PreviewPlayer | null;
  onTrim: (id: string) => void;
  onCrop: (id: string) => void;
  onAdjust: (id: string) => void;
  onClose: () => void;
  bar?: boolean;
}) {
  const { t } = useTranslation();
  const item = useStore(videoMediaStore, (s) => s.items[id]);
  const manual = useProject((s) => s.overrides[id]?.durationSec !== undefined);
  const minClipSec = useProject((s) => s.timeline.minClipSec);
  const canSplit = usePlayer(player, (time) => splittableAt(timeline, time, minClipSec)?.mediaId === id);
  const index = timeline.segments.findIndex((s) => s.mediaId === id);
  const seg = timeline.segments[index];
  if (!item || !seg) return null;

  const { patchOverride } = videoProjectStore.getState();
  const limits = durationLimits(seg, item.meta?.durationSec, minClipSec);
  const prev = timeline.segments[index - 1];
  const next = timeline.segments[index + 1];

  const nudge = (delta: number) => {
    const d = Math.round((seg.durationSec + delta) * 10) / 10;
    patchOverride(id, { durationSec: Math.min(limits.maxSec, Math.max(limits.minSec, d)) });
  };
  const remove = () => {
    onClose();
    void removeClip(id);
  };

  const seconds = `${seg.durationSec.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })} s`;
  const moveTo = (other: string | undefined) => {
    if (other) videoMediaStore.getState().move(id, other);
  };

  if (bar)
    return (
      <nav
        aria-label={t("timeline.clipTools", { name: item.name })}
        className="flex shrink-0 animate-in items-stretch border-t bg-card pb-safe duration-200 fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
      >
        <button
          type="button"
          aria-label={t("timeline.deselect")}
          onClick={onClose}
          className="flex w-11 shrink-0 items-center justify-center border-r text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-accent"
        >
          <ChevronDown className="size-5" aria-hidden />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1.5">
          <BarAction
            icon={SquareSplitHorizontal}
            label={t("timeline.bar.split")}
            disabled={!canSplit}
            onClick={() => player && splitClipAt(timeline, player.timeSec)}
          />
          <div className="flex h-12 shrink-0 items-center rounded-lg">
            <button
              type="button"
              aria-label={t("timeline.shorter")}
              disabled={seg.durationSec <= limits.minSec + 1e-6}
              onClick={() => nudge(-STEP)}
              className="flex h-full w-10 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-accent disabled:opacity-35"
            >
              <Minus className="size-4.5" aria-hidden />
            </button>
            <button
              type="button"
              disabled={!manual}
              title={t(manual ? "timeline.unlock" : "timeline.automatic")}
              onClick={() => patchOverride(id, { durationSec: undefined })}
              className="flex h-full min-w-14 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-accent disabled:active:bg-transparent"
            >
              <span className="flex h-5 items-center text-sm font-semibold tabular-nums">{seconds}</span>
              <span className={cn("flex items-center gap-0.5", manual && "text-amber-600 dark:text-amber-400")}>
                {manual && <Lock className="size-2.5" aria-hidden />}
                {t(manual ? "timeline.bar.manual" : "timeline.bar.auto")}
              </span>
            </button>
            <button
              type="button"
              aria-label={t("timeline.longer")}
              disabled={seg.durationSec >= limits.maxSec - 1e-6}
              onClick={() => nudge(STEP)}
              className="flex h-full w-10 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-accent disabled:opacity-35"
            >
              <Plus className="size-4.5" aria-hidden />
            </button>
          </div>
          {seg.kind === "video" && <BarAction icon={Scissors} label={t("timeline.trim")} onClick={() => onTrim(id)} />}
          <BarAction icon={Crop} label={t("timeline.bar.crop")} active={!!seg.crop} onClick={() => onCrop(id)} />
          <BarAction icon={SlidersHorizontal} label={t("timeline.bar.adjust")} onClick={() => onAdjust(id)} />
          <BarAction
            icon={ChevronLeft}
            label={t("timeline.bar.earlier")}
            disabled={!prev}
            onClick={() => moveTo(prev?.mediaId)}
          />
          <BarAction
            icon={ChevronRight}
            label={t("timeline.bar.later")}
            disabled={!next}
            onClick={() => moveTo(next?.mediaId)}
          />
          <BarAction icon={Trash2} label={t("timeline.bar.remove")} danger onClick={remove} />
        </div>
      </nav>
    );

  return (
    <div
      role="toolbar"
      aria-label={t("timeline.clipTools", { name: item.name })}
      className="flex [scrollbar-width:none] items-center gap-1 overflow-x-auto rounded-lg border bg-background px-1.5 py-1 pointer-coarse:gap-1.5"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!prev}
        aria-label={t("timeline.moveEarlier")}
        title={t("timeline.moveEarlier")}
        onClick={() => moveTo(prev?.mediaId)}
      >
        <ChevronLeft />
      </Button>
      <span className="min-w-8 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
        {index + 1}/{timeline.segments.length}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!next}
        aria-label={t("timeline.moveLater")}
        title={t("timeline.moveLater")}
        onClick={() => moveTo(next?.mediaId)}
      >
        <ChevronRight />
      </Button>

      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

      <Button
        variant="ghost"
        size="icon-sm"
        disabled={seg.durationSec <= limits.minSec + 1e-6}
        aria-label={t("timeline.shorter")}
        title={t("timeline.shorter")}
        onClick={() => nudge(-STEP)}
      >
        <Minus />
      </Button>
      <span
        className="min-w-12 shrink-0 text-center text-sm font-medium tabular-nums"
        aria-label={t("timeline.duration")}
      >
        {seconds}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={seg.durationSec >= limits.maxSec - 1e-6}
        aria-label={t("timeline.longer")}
        title={t("timeline.longer")}
        onClick={() => nudge(STEP)}
      >
        <Plus />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!manual}
        aria-pressed={manual}
        aria-label={t(manual ? "timeline.unlock" : "timeline.automatic")}
        title={t(manual ? "timeline.unlock" : "timeline.automatic")}
        onClick={() => patchOverride(id, { durationSec: undefined })}
        className={manual ? "text-amber-600 dark:text-amber-400" : undefined}
      >
        {manual ? <Lock /> : <LockOpen />}
      </Button>

      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!canSplit}
        aria-label={t("timeline.split")}
        title={t("timeline.split")}
        onClick={() => player && splitClipAt(timeline, player.timeSec)}
      >
        <SquareSplitHorizontal />
      </Button>
      {seg.kind === "video" && (
        <Button variant="secondary" size="sm" onClick={() => onTrim(id)}>
          <Scissors />
          {t("timeline.trim")}
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("timeline.crop")}
        title={t("timeline.crop")}
        onClick={() => onCrop(id)}
        className={seg.crop ? "text-primary" : undefined}
      >
        <Crop />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("timeline.adjust")}
        title={t("timeline.adjust")}
        onClick={() => onAdjust(id)}
      >
        <SlidersHorizontal />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("timeline.remove")}
        title={t("timeline.remove")}
        onClick={remove}
        className="text-destructive hover:text-destructive"
      >
        <Trash2 />
      </Button>

      <span className="min-w-0 flex-1 truncate pl-1 text-xs text-muted-foreground max-sm:hidden">{item.name}</span>
      <span className="flex-1 sm:hidden" />
      <Button variant="ghost" size="icon-sm" aria-label={t("timeline.deselect")} onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}
