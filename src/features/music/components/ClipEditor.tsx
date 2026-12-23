import { ArrowDown, ArrowUp, Copy, Minus, Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { setEdge, withLength, type Selection } from "@/engine/audio";
import { formatTime } from "@/lib/format";

import type { MusicStore, ReadyClip } from "../store";
import { useSelectionPreview } from "../use-selection-preview";
import { Waveform } from "./Waveform";

const LENGTHS = [15, 30, 60] as const;

function Nudge({ label, value, onStep }: { label: string; value: number; onStep: (delta: number) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-1">
      <span className="w-12 text-xs text-muted-foreground">{label}</span>
      <Button variant="outline" size="icon-xs" aria-label={t("music.earlier", { label })} onClick={() => onStep(-0.1)}>
        <Minus />
      </Button>
      <span className="w-14 text-center text-sm font-medium tabular-nums">{formatTime(value)}</span>
      <Button variant="outline" size="icon-xs" aria-label={t("music.later", { label })} onClick={() => onStep(0.1)}>
        <Plus />
      </Button>
    </div>
  );
}

interface ActionsProps {
  /** Há outros áudios: mostra as setas de ordem. */
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (delta: -1 | 1) => void;
  /** Ausente enquanto o áudio não está pronto. */
  onDuplicate?: () => void;
  onReplace: () => void;
  onRemove: () => void;
}

/** Ações de um áudio da lista. */
export function ClipActions({ canMoveUp, canMoveDown, onMove, onDuplicate, onReplace, onRemove }: ActionsProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {onDuplicate && (
        <Button variant="outline" size="sm" onClick={onDuplicate}>
          <Copy />
          {t("music.duplicate")}
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={onReplace}>
        <RefreshCw />
        {t("music.replace")}
      </Button>
      <span className="ml-auto flex items-center gap-1">
        {(canMoveUp || canMoveDown) && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("music.moveUp")}
              title={t("music.moveUp")}
              disabled={!canMoveUp}
              onClick={() => onMove(-1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("music.moveDown")}
              title={t("music.moveDown")}
              disabled={!canMoveDown}
              onClick={() => onMove(1)}
            >
              <ArrowDown />
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("music.remove")}
          title={t("music.remove")}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </span>
    </div>
  );
}

/** Recorte de um áudio: waveform com o trecho, ajuste fino e durações prontas. */
export function ClipEditor({
  store,
  clip,
  snap,
  stopWhen,
}: {
  store: MusicStore;
  clip: ReadyClip;
  snap: boolean;
  /** Outra coisa começou a tocar no painel. */
  stopWhen: boolean;
}) {
  const { t } = useTranslation();
  const { selection, analysis } = clip;
  const { durationSec: duration, beats } = analysis;
  const preview = useSelectionPreview(clip.track.url, selection);
  const { stop } = preview;
  useEffect(() => {
    if (stopWhen) stop();
  }, [stopWhen, stop]);

  const update = (sel: Selection) => store.getState().patchClip(clip.clipId, { selection: sel });
  const selLength = selection.outSec - selection.inSec;
  const activeLength =
    selLength >= duration - 0.05 ? "full" : (LENGTHS.find((l) => Math.abs(selLength - l) < 0.3)?.toString() ?? "");
  const snapping = snap && beats.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t("music.selectionTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("music.selectionHint")}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-semibold tracking-tight tabular-nums">{formatTime(selLength)}</p>
          <p className="text-xs text-muted-foreground">{t("music.selectionLength")}</p>
        </div>
      </div>

      <Waveform
        peaks={analysis.peaks}
        durationSec={duration}
        beats={beats}
        selection={selection}
        position={preview.position}
        snap={snapping}
        onChange={update}
        onSeek={preview.seek}
      />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button onClick={preview.toggle} className="min-w-32">
          {preview.playing ? <Pause /> : <Play />}
          {preview.playing ? t("music.pause") : t("music.playSelection")}
        </Button>
        <Nudge
          label={t("music.start")}
          value={selection.inSec}
          onStep={(d) => update(setEdge(selection, "in", selection.inSec + d, duration))}
        />
        <Nudge
          label={t("music.end")}
          value={selection.outSec}
          onStep={(d) => update(setEdge(selection, "out", selection.outSec + d, duration))}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={activeLength}
          onValueChange={(v) => {
            if (v) update(withLength(selection, v === "full" ? null : Number(v), duration, beats, snap));
          }}
          aria-label={t("music.quickLength")}
        >
          {LENGTHS.map((l) => (
            <ToggleGroupItem key={l} value={String(l)} disabled={l >= duration} className="px-3 tabular-nums">
              {l}s
            </ToggleGroupItem>
          ))}
          <ToggleGroupItem value="full" className="px-3">
            {t("music.full")}
          </ToggleGroupItem>
        </ToggleGroup>

        <div className="flex items-center gap-2">
          <Switch
            id="snap-beats"
            checked={snapping}
            disabled={beats.length === 0}
            onCheckedChange={(v) => store.getState().setSnapToBeats(v)}
          />
          <Label htmlFor="snap-beats" className="text-sm">
            {t("music.snap")}
          </Label>
        </div>
      </div>
    </div>
  );
}
