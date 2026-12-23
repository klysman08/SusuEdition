import {
  analyzeRhythm,
  buildTimeline,
  mergeMarkers,
  type ClipOverrides,
  type TimelineItem,
  type TimelineResult,
  type TimelineSettings,
} from "@/engine/timeline";
import type { LibraryItem } from "@/features/media-library";
import type { AudioAnalysis, Selection } from "@/engine/audio";
import type { AudioPlan, RhythmBeat, TempoSection } from "@/engine/timeline";
import type { Beat } from "@/engine/types";

const NO_BEATS: readonly RhythmBeat[] = [];

/**
 * Batidas da música (tempo da música) com energia, compassos e mudanças de seção.
 * Marcadores manuais entram como as batidas mais fortes e valem mesmo sem batidas
 * detectadas.
 */
export function musicRhythm(
  analysis: AudioAnalysis | null,
  markers: readonly number[] = [],
  barShift = 0,
): readonly RhythmBeat[] {
  if (!analysis) return NO_BEATS;
  const { beats, peaks, durationSec, beatsPerBar } = analysis;
  const detected = analyzeRhythm(beats, { peaks, durationSec, beatsPerBar, barShift });
  return markers.length > 0 ? mergeMarkers(detected, markers) : detected;
}

/**
 * Batidas da música em tempo de timeline (0 = início do vídeo), só as que caem dentro
 * do vídeo. Alimenta o "pulsar na batida" da prévia e da exportação.
 */
export function timelineBeats(beats: readonly Beat[], plan: AudioPlan | null, durationSec: number): Beat[] {
  if (!plan) return [];
  const out: Beat[] = [];
  for (const b of beats) {
    const timeSec = b.timeSec - plan.musicInSec;
    if (timeSec >= 0 && timeSec <= durationSec) out.push({ timeSec, strength: b.strength });
  }
  return out;
}

/** Mídias prontas e decodificáveis, na ordem da biblioteca. */
export function timelineItems(
  order: readonly string[],
  items: Readonly<Record<string, LibraryItem>>,
  overrides: Readonly<Record<string, ClipOverrides>>,
): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const id of order) {
    const it = items[id];
    const meta = it?.meta;
    if (!it || it.status !== "ready" || !meta || meta.decodable === false) continue;
    out.push({
      media: {
        id,
        kind: it.kind,
        uri: id,
        name: it.name,
        width: meta.width,
        height: meta.height,
        rotation: meta.rotation,
        durationSec: meta.durationSec,
        hasAudio: meta.hasAudio,
        capturedAt: meta.capturedAt,
      },
      overrides: overrides[id],
    });
  }
  return out;
}

export function computeTimeline(
  order: readonly string[],
  items: Readonly<Record<string, LibraryItem>>,
  overrides: Readonly<Record<string, ClipOverrides>>,
  settings: TimelineSettings,
  music: Selection | null,
  beats: readonly RhythmBeat[] = [],
  tempo: readonly TempoSection[] = [],
): TimelineResult {
  const effective: TimelineSettings =
    settings.total.mode === "music" && !music ? { ...settings, total: { mode: "items" } } : settings;
  return buildTimeline({ items: timelineItems(order, items, overrides), settings: effective, music, beats, tempo });
}
