import { Images, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { TimelineResult } from "@/engine/timeline";
import { formatTime } from "@/lib/format";

import { planFitAll } from "../fit-all";
import { undo } from "../history";
import { videoMediaStore, videoMusicStore, videoProjectStore } from "../store";
import { computeTimeline, musicRhythm } from "../timeline-input";

/** Aplica o plano de `planFitAll` ao projeto e devolve a timeline resultante. */
function includeAll(): TimelineResult {
  const { order, items } = videoMediaStore.getState();
  const project = videoProjectStore.getState();
  const music = videoMusicStore.getState();
  const selection = music.status === "ready" ? music.selection : null;
  const content = computeTimeline(
    order,
    items,
    project.overrides,
    { ...project.timeline, total: { mode: "items" } },
    null,
  );
  const plan = planFitAll({
    count: content.segments.length,
    contentSec: content.durationSec,
    settings: project.timeline,
    selection,
    musicDurationSec: music.analysis?.durationSec ?? 0,
  });
  if (plan.selection) music.setSelection(plan.selection);
  const now = videoMusicStore.getState();
  // Um número fixo de batidas por mídia impediria de encurtar: volta ao automático.
  const timeline = { ...plan.timeline, beatSync: { ...project.timeline.beatSync, every: undefined } };
  project.patchTimeline(timeline);
  return computeTimeline(
    order,
    items,
    project.overrides,
    { ...project.timeline, ...timeline },
    selection && now.selection,
    musicRhythm(now.analysis, project.markers, project.timeline.beatSync.barShift),
    now.tempo,
  );
}

/**
 * Aviso de que nem todas as mídias couberam no vídeo, com o conserto a um toque. Sem ele,
 * quem adiciona 200 fotos a uma música de um minuto só descobre a falta no vídeo pronto.
 */
export function LeftoverNotice({ timeline }: { timeline: TimelineResult }) {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(false);
  const dropped = timeline.warnings.find((w) => w.kind === "itemsDropped");
  if (dropped?.kind !== "itemsDropped" || dismissed) return null;

  const apply = () => {
    const next = includeAll();
    const count = next.segments.length;
    toast.success(t("leftover.done", { count }), {
      id: "leftover",
      description: t("leftover.doneHint", {
        time: formatTime(next.durationSec, false),
        each: (next.durationSec / Math.max(1, count)).toLocaleString(undefined, { maximumFractionDigits: 1 }),
      }),
      action: { label: t("videoMaker.undo"), onClick: () => void undo() },
    });
  };

  return (
    <div
      role="status"
      className="flex animate-in items-center gap-2 rounded-lg bg-amber-500/12 py-1 pr-1 pl-2.5 text-sm duration-200 fade-in slide-in-from-bottom-1 motion-reduce:animate-none"
    >
      <Images className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
      <p className="min-w-0 flex-1 leading-tight">{t("leftover.message", { count: dropped.mediaIds.length })}</p>
      <Button size="sm" variant="secondary" onClick={apply} className="shrink-0">
        {t("leftover.action")}
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label={t("leftover.dismiss")} onClick={() => setDismissed(true)}>
        <X />
      </Button>
    </div>
  );
}
