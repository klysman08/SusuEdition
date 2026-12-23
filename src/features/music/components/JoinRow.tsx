import {
  AudioLines,
  ChevronDown,
  Drum,
  Pause,
  Play,
  Scissors,
  TrendingDown,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { LabeledValue } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  JOIN_MAX_SEC,
  JOIN_MIN_SEC,
  joinHasDuration,
  MUSIC_JOINS,
  type MusicJoin,
  type MusicJoinKind,
} from "@/engine/audio";
import { cn } from "@/lib/utils";

const ICONS: Record<MusicJoinKind, LucideIcon> = {
  crossfade: AudioLines,
  fade: TrendingDown,
  whoosh: Wind,
  impact: Drum,
  cut: Scissors,
};

const secs = (v: number) => `${v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

interface Props {
  join: MusicJoin;
  /** As duas músicas têm batidas e o alinhamento está ligado. */
  onBeat: boolean;
  open: boolean;
  playing: boolean;
  onToggle: () => void;
  onListen: () => void;
  onChange: (join: Partial<MusicJoin>) => void;
}

/** Emenda entre dois áudios da lista: mostra a transição escolhida, toca e deixa trocar. */
export function JoinRow({ join, onBeat, open, playing, onToggle, onListen, onChange }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const Icon = ICONS[join.kind];
  return (
    <div className="relative py-1.5 pl-3 sm:pl-4">
      {/* Linha que liga os dois cartões, na direção dos ícones deles. */}
      <span aria-hidden className="absolute inset-y-0 left-8 w-px bg-border sm:left-9" />
      <div className={cn("relative rounded-xl", open && "border bg-card p-2.5 sm:p-3")}>
        <div className="flex items-center gap-1.5">
          <Button
            variant={open ? "ghost" : "outline"}
            size="sm"
            aria-expanded={open}
            aria-controls={id}
            onClick={onToggle}
            className={cn("min-w-0 rounded-full", !open && "bg-background dark:bg-background")}
          >
            <Icon />
            <span className="truncate">
              {t(`music.join.kinds.${join.kind}`)}
              {joinHasDuration(join.kind) && <span className="text-muted-foreground"> · {secs(join.durationSec)}</span>}
            </span>
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onListen}
            className="rounded-full bg-background text-muted-foreground"
          >
            {playing ? <Pause /> : <Play />}
            {t(playing ? "music.pause" : "music.join.listen")}
          </Button>
        </div>

        {open && (
          <div id={id} className="mt-2.5 space-y-3">
            <div role="radiogroup" aria-label={t("music.join.label")} className="grid grid-cols-5 gap-1.5">
              {MUSIC_JOINS.map((kind) => {
                const KindIcon = ICONS[kind];
                const active = kind === join.kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChange({ kind })}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-1.5 text-[11px] leading-tight transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <KindIcon className={cn("size-4", active && "text-primary")} aria-hidden />
                    <span className="max-w-full truncate">{t(`music.join.short.${kind}`)}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {t(`music.join.hints.${join.kind}`)}
              {onBeat && ` ${t("music.join.onBeat")}`}
            </p>
            {joinHasDuration(join.kind) && (
              <LabeledValue label={t("music.join.duration")} value={secs(join.durationSec)}>
                <Slider
                  min={JOIN_MIN_SEC}
                  max={JOIN_MAX_SEC}
                  step={0.5}
                  value={[join.durationSec]}
                  onValueChange={([v]) => v !== undefined && onChange({ durationSec: v })}
                  aria-label={t("music.join.duration")}
                />
              </LabeledValue>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
