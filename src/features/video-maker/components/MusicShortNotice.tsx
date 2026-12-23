import { Repeat } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { TimelineResult } from "@/engine/timeline";
import { formatTime } from "@/lib/format";

import { undo } from "../history";
import { videoMusicStore } from "../store";

/** A música acaba antes do vídeo: avisa e completa com um toque (dá para desfazer). */
export function MusicShortNotice({ timeline }: { timeline: TimelineResult }) {
  const { t } = useTranslation();
  const short = timeline.warnings.find((w) => w.kind === "musicShorterThanVideo");
  if (short?.kind !== "musicShorterThanVideo") return null;

  const fill = () => {
    const before = videoMusicStore.getState().clips.length;
    videoMusicStore.getState().fillTo(short.videoSec);
    const added = videoMusicStore.getState().clips.length - before;
    toast.success(added > 0 ? t("music.short.repeated", { count: added }) : t("music.short.extended"), {
      id: "music-short",
      action: { label: t("videoMaker.undo"), onClick: () => void undo() },
    });
  };

  return (
    <div
      role="status"
      className="flex animate-in items-center gap-2 rounded-lg bg-amber-500/12 py-1 pr-1 pl-2.5 text-sm duration-200 fade-in slide-in-from-bottom-1 motion-reduce:animate-none"
    >
      <Repeat className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
      <p className="min-w-0 flex-1 leading-tight">
        {t("music.short.message", {
          music: formatTime(short.musicSec, false),
          video: formatTime(short.videoSec, false),
        })}
      </p>
      <Button size="sm" variant="secondary" onClick={fill} className="shrink-0">
        {t("music.short.action")}
      </Button>
    </div>
  );
}
