import { Activity, AudioLines, ChevronDown, Loader2, Music2, Plus, TriangleAlert } from "lucide-react";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useStore } from "zustand";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getMediaBackend } from "@/platform/media";

import { installMusicDevHooks } from "../dev-hooks";
import { loadMusic, removeMusicClip, type MusicPlacement } from "../load-music";
import { isReady, type MusicClip, type MusicStore } from "../store";
import { useJoinPreview } from "../use-join-preview";
import { ClipActions, ClipEditor } from "./ClipEditor";
import { JoinRow } from "./JoinRow";

/** Resumo de um áudio na lista: duração do trecho e BPM (ou o que está acontecendo com ele). */
function ClipMeta({ clip }: { clip: MusicClip }) {
  const { t } = useTranslation();
  if (clip.status === "loading") return <span>{t("music.analyzing")}</span>;
  if (!isReady(clip)) return <span className="text-destructive">{t("music.error")}</span>;
  const { selection, analysis } = clip;
  return (
    <>
      <span className="tabular-nums">
        {formatTime(selection.inSec, false)}–{formatTime(selection.outSec, false)}
      </span>
      {analysis.bpm !== null ? (
        <Badge variant="secondary" className="gap-1">
          <Activity className="size-3" aria-hidden />
          {t("music.bpm", { bpm: Math.round(analysis.bpm) })}
        </Badge>
      ) : (
        <span>{t("music.noBeats")}</span>
      )}
    </>
  );
}

/**
 * Passo "Música": a faixa do vídeo, com um ou mais áudios em sequência. Cada um tem o
 * próprio trecho; entre eles, uma transição. Tocar num áudio abre o recorte dele.
 */
export function MusicPanel({ store }: { store: MusicStore }) {
  const { t } = useTranslation();
  const clips = useStore(store, (s) => s.clips);
  const selection = useStore(store, (s) => s.selection);
  const snap = useStore(store, (s) => s.snapToBeats);
  const busy = useStore(store, (s) => s.clips.some((c) => c.status === "loading"));
  const [picked, setPicked] = useState<string | null>(null);
  const [openJoin, setOpenJoin] = useState<string | null>(null);
  const join = useJoinPreview(store);

  useEffect(() => installMusicDevHooks(store), [store]);

  const pick = useCallback(
    async (placement: MusicPlacement) => {
      const backend = await getMediaBackend();
      const files = await backend.pickAudio({ multiple: placement === "append" });
      if (files.length === 0) return;
      join.stop();
      const known = new Set(store.getState().clips.map((c) => c.clipId));
      const loading = loadMusic(store, backend, files, placement);
      // Um áudio novo já abre para escolher o trecho; vários ficam fechados, na ordem.
      const unsubscribe = store.subscribe((s) => {
        const added = s.clips.filter((c) => !known.has(c.clipId));
        if (added.length === 0) return;
        unsubscribe();
        setPicked(added.length === 1 ? added[0]!.clipId : null);
      });
      const result = await loading.finally(unsubscribe);
      if (result === "unsupported") toast.warning(t("music.unsupported"));
      else if (result === "error") toast.error(t("music.error"), { description: store.getState().error });
    },
    [store, t, join],
  );

  if (clips.length === 0) {
    return (
      <button
        type="button"
        onClick={() => void pick("append")}
        className="group flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors outline-none hover:border-primary/50 hover:bg-primary/[0.03] focus-visible:ring-2 focus-visible:ring-ring sm:gap-4 sm:px-6 sm:py-14"
      >
        <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105 sm:size-14 sm:rounded-2xl">
          <Music2 className="size-5 sm:size-7" aria-hidden />
        </span>
        <span>
          <span className="block text-base font-semibold sm:text-lg">{t("music.emptyTitle")}</span>
          <span className="mx-auto mt-1 block max-w-md text-sm text-muted-foreground">
            {t("music.emptyDescription")}
          </span>
        </span>
        <Button asChild className="pointer-events-none sm:h-9">
          <span>
            <Music2 />
            {t("music.choose")}
          </span>
        </Button>
      </button>
    );
  }

  const many = clips.length > 1;
  // Um só fica sempre aberto: o recorte é o motivo de estar aqui.
  const openId = many ? picked : clips[0]!.clipId;
  const hasBeats = (c: MusicClip | undefined) => !!c && isReady(c) && c.analysis.beats.length > 1;

  return (
    <div className="space-y-3">
      {many && (
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h3 className="text-sm font-medium">{t("music.trackTitle", { count: clips.length })}</h3>
          {selection && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {t("music.trackTotal", { time: formatTime(selection.outSec - selection.inSec, false) })}
            </p>
          )}
        </div>
      )}

      <ol className="list-none">
        {clips.map((clip, i) => {
          const open = clip.clipId === openId;
          const panelId = `music-clip-${clip.clipId}`;
          const summary = (
            <>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-violet-500 text-white sm:size-11">
                {clip.status === "loading" ? (
                  <Loader2 className="size-5 animate-spin" aria-hidden />
                ) : clip.status === "error" ? (
                  <TriangleAlert className="size-5" aria-hidden />
                ) : many ? (
                  <span className="text-base font-semibold tabular-nums">{i + 1}</span>
                ) : (
                  <AudioLines className="size-5" aria-hidden />
                )}
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium">{clip.track.name}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <ClipMeta clip={clip} />
                </span>
              </span>
            </>
          );
          return (
            <Fragment key={clip.clipId}>
              {i > 0 && (
                <li>
                  <JoinRow
                    join={clip.join}
                    onBeat={snap && hasBeats(clips[i - 1]) && hasBeats(clip)}
                    open={openJoin === clip.clipId}
                    playing={join.playing === clip.clipId}
                    onToggle={() => setOpenJoin((id) => (id === clip.clipId ? null : clip.clipId))}
                    onListen={() => join.toggle(clip.clipId)}
                    onChange={(patch) => store.getState().setJoin(clip.clipId, patch)}
                  />
                </li>
              )}
              <li className="rounded-xl border bg-card">
                {many ? (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setPicked(open ? null : clip.clipId)}
                    className="flex w-full items-center gap-3 rounded-xl p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
                  >
                    {summary}
                    <ChevronDown
                      className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
                      aria-hidden
                    />
                  </button>
                ) : (
                  <div className="flex items-center gap-3 p-3 sm:p-4">{summary}</div>
                )}

                {open && (
                  <div id={panelId} className="space-y-4 border-t p-3 sm:p-4">
                    {isReady(clip) ? (
                      <ClipEditor store={store} clip={clip} snap={snap} stopWhen={join.playing !== null} />
                    ) : clip.status === "loading" ? (
                      <div className="space-y-2">
                        <Skeleton className="h-28 w-full rounded-lg sm:h-36" />
                        <p className="text-center text-xs text-muted-foreground">{t("music.analyzingHint")}</p>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t("music.errorHint")}</p>
                    )}
                    <ClipActions
                      canMoveUp={i > 0}
                      canMoveDown={i < clips.length - 1}
                      onMove={(delta) => store.getState().moveClip(clip.clipId, delta)}
                      onDuplicate={
                        isReady(clip)
                          ? () => {
                              const id = store.getState().duplicateClip(clip.clipId);
                              // Fecha o original: a cópia e a emenda ficam à vista.
                              setPicked(null);
                              setOpenJoin(id);
                            }
                          : undefined
                      }
                      onReplace={() => void pick({ replace: clip.clipId })}
                      onRemove={() => removeMusicClip(store, clip.clipId)}
                    />
                  </div>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>

      <Button variant="outline" className="h-10 w-full" disabled={busy} onClick={() => void pick("append")}>
        <Plus />
        {t("music.add")}
      </Button>
    </div>
  );
}
