import { Check, ChevronDown, Download, FolderOpen, Loader2, Music2, Video } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useStore } from "zustand";

import { Section } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { sourceOf, type LibraryItem } from "@/features/media-library";
import { loadMusic } from "@/features/music";
import { errorMessage } from "@/lib/errors";
import { formatTime } from "@/lib/format";
import { getExportPlatform, shareExported } from "@/platform/export";
import { getMediaBackend } from "@/platform/media";

import { addVideoAudioToMusic, extractAudioToFile, type AudioFileFormat } from "../extract-audio";
import { videoMediaStore, videoMusicStore } from "../store";

/** Vídeos à vista antes de "mostrar todos" (projetos podem ter centenas). */
const FEW = 4;

/**
 * Áudio dos vídeos: pôr na música a trilha de um vídeo do projeto (ou de outro, sem
 * trazê-lo para as mídias) e salvá-la num arquivo (M4A/WAV).
 */
export function ExtractAudioSection() {
  const { t } = useTranslation();
  const order = useStore(videoMediaStore, (s) => s.order);
  const items = useStore(videoMediaStore, (s) => s.items);
  const clips = useStore(videoMusicStore, (s) => s.clips);
  const musicIds = useMemo(() => new Set(clips.map((c) => c.track.id)), [clips]);
  const musicLoading = clips.some((c) => c.status === "loading");
  const [showAll, setShowAll] = useState(false);
  const [format, setFormat] = useState<AudioFileFormat>("m4a");
  const [busy, setBusy] = useState<{ id: string; progress: number } | null>(null);

  // Um por arquivo: um vídeo dividido em vários trechos aparece uma vez só.
  const videos = useMemo(() => {
    const seen = new Set<string>();
    const out: LibraryItem[] = [];
    for (const id of order) {
      const it = items[id];
      if (!it || it.kind !== "video" || it.status !== "ready" || it.meta?.hasAudio === false) continue;
      const source = sourceOf(it);
      if (seen.has(source)) continue;
      seen.add(source);
      out.push(it);
    }
    return out;
  }, [order, items]);

  const save = async (item: LibraryItem) => {
    if (busy) return;
    setBusy({ id: item.id, progress: 0 });
    try {
      const result = await extractAudioToFile(item.id, format, (progress) => setBusy({ id: item.id, progress }));
      if (result.status === "noAudio") toast.warning(t("audioExtract.noAudio"));
      else if (result.status === "saved") {
        const { location, fileName } = result;
        toast.success(t("audioExtract.saved", { name: result.fileName }), {
          description: result.label,
          action: result.canReveal
            ? { label: t("export.reveal"), onClick: () => void getExportPlatform().then((p) => p.reveal(location)) }
            : result.canShare
              ? { label: t("export.share"), onClick: () => void shareExported(location, fileName) }
              : undefined,
        });
      }
    } catch (err) {
      toast.error(t("audioExtract.error"), { description: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const asMusic = async (item: LibraryItem) => {
    const result = await addVideoAudioToMusic(item.id);
    if (result === "ok") toast.success(t("audioExtract.usedAsMusic", { name: item.name }));
    else if (result === "error") {
      toast.error(t("audioExtract.musicError"), { description: videoMusicStore.getState().error });
    }
  };

  /** Áudio de um vídeo que não está no projeto: entra na música, sem entrar nas mídias. */
  const pickOther = async () => {
    const backend = await getMediaBackend();
    const result = await loadMusic(videoMusicStore, backend, await backend.pickAudio({ from: "video" }));
    if (result === "unsupported") toast.warning(t("music.unsupported"));
    else if (result === "error") toast.error(t("music.error"), { description: videoMusicStore.getState().error });
  };

  return (
    <Section
      title={t("audioExtract.title")}
      description={t("audioExtract.description")}
      action={
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={format}
          onValueChange={(v) => v && setFormat(v as AudioFileFormat)}
          aria-label={t("audioExtract.format")}
        >
          <ToggleGroupItem value="m4a" className="px-2 text-xs" title={t("audioExtract.formatHint.m4a")}>
            M4A
          </ToggleGroupItem>
          <ToggleGroupItem value="wav" className="px-2 text-xs" title={t("audioExtract.formatHint.wav")}>
            WAV
          </ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <div className="space-y-3">
        {videos.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Video className="size-4 shrink-0" aria-hidden />
            {t("audioExtract.empty")}
          </p>
        ) : (
          <ul className="space-y-2">
            {(showAll ? videos : videos.slice(0, FEW)).map((item) => {
              const isMusic = musicIds.has(sourceOf(item));
              const saving = busy?.id === item.id;
              return (
                <li key={item.id} className="space-y-2 rounded-lg border p-2">
                  <div className="flex items-center gap-2.5">
                    {item.thumbUrl ? (
                      <img src={item.thumbUrl} alt="" className="size-10 shrink-0 rounded-md object-cover" />
                    ) : (
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted">
                        <Video className="size-4 text-muted-foreground" aria-hidden />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {saving
                          ? t("audioExtract.saving", { percent: Math.round((busy?.progress ?? 0) * 100) })
                          : formatTime(item.meta?.durationSec ?? 0, false)}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant={isMusic ? "secondary" : "outline"}
                      size="sm"
                      disabled={isMusic || musicLoading}
                      onClick={() => void asMusic(item)}
                      className="min-w-0 flex-1"
                    >
                      {isMusic ? <Check /> : <Music2 />}
                      <span className="truncate">
                        {t(
                          isMusic
                            ? "audioExtract.isMusic"
                            : clips.length > 0
                              ? "audioExtract.addToMusic"
                              : "audioExtract.useAsMusic",
                        )}
                      </span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void save(item)}
                      className="min-w-0 flex-1"
                    >
                      {saving ? <Loader2 className="animate-spin" /> : <Download />}
                      <span className="truncate">{t("audioExtract.save", { format: format.toUpperCase() })}</span>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {videos.length > FEW && !showAll && (
          <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll(true)}>
            <ChevronDown />
            {t("audioExtract.showAll", { count: videos.length })}
          </Button>
        )}
        <Button variant="outline" className="h-10 w-full" disabled={musicLoading} onClick={() => void pickOther()}>
          <FolderOpen />
          {t("audioExtract.pickOther")}
        </Button>
      </div>
    </Section>
  );
}
