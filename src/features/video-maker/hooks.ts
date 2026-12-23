import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";

import type { RhythmBeat, TimelineResult } from "@/engine/timeline";
import { getMediaBackend } from "@/platform/media";

import type { VideoProjectState } from "./project-store";
import { videoMediaStore, videoMusicStore, videoProjectStore } from "./store";
import { computeTimeline, musicRhythm } from "./timeline-input";

export function useProject<T>(selector: (s: VideoProjectState) => T): T {
  return useStore(videoProjectStore, selector);
}

/** URL reproduzível do arquivo original de uma mídia (`null` enquanto resolve). */
export function useMediaUrl(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!id) return;
    void getMediaBackend().then((b) => alive && setUrl(b.mediaUrl(id)));
    return () => {
      alive = false;
      setUrl(null);
    };
  }, [id]);
  return url;
}

/**
 * Batidas da música (tempo da música) com energia, compassos e mudanças de seção.
 * Recalculado só quando a música, os marcadores ou o tempo 1 mudam.
 */
export function useRhythm(): readonly RhythmBeat[] {
  const analysis = useStore(videoMusicStore, (s) => s.analysis);
  const markers = useProject((s) => s.markers);
  const barShift = useProject((s) => s.timeline.beatSync.barShift);
  return useMemo(() => musicRhythm(analysis, markers, barShift), [analysis, markers, barShift]);
}

/** Timeline atual (recalculada quando mídias, música ou ajustes mudam). */
export function useVideoTimeline(): TimelineResult {
  const order = useStore(videoMediaStore, (s) => s.order);
  const items = useStore(videoMediaStore, (s) => s.items);
  const selection = useStore(videoMusicStore, (s) => (s.status === "ready" ? s.selection : null));
  const tempo = useStore(videoMusicStore, (s) => s.tempo);
  const beats = useRhythm();
  const settings = useProject((s) => s.timeline);
  const overrides = useProject((s) => s.overrides);
  return useMemo(
    () => computeTimeline(order, items, overrides, settings, selection, beats, tempo),
    [order, items, overrides, settings, selection, beats, tempo],
  );
}
