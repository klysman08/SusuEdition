import { createStore } from "zustand/vanilla";

import {
  exportFileName,
  lowerQuality,
  resolveExport,
  startExport,
  type ExportHandle,
  type ExportJob,
  type ExportMedia,
  type ExportWaits,
  type ResolvedExport,
} from "@/engine/export";
import { usesBeats } from "@/engine/render/effects";
import { isNeutralFilter, resolveFilter } from "@/engine/render/filters";
import type { TimelineResult } from "@/engine/timeline";
import type { QualityPreset } from "@/engine/types";
import i18n from "@/i18n";
import { keepScreenOn, startBackgroundTask } from "@/platform/device";
import { getExportPlatform, type ExportSink } from "@/platform/export";
import { haptic } from "@/platform/haptics";
import { getMediaBackend } from "@/platform/media";

import { videoMediaStore, videoMusicStore, videoProjectStore } from "../store";
import { timelineBeats } from "../timeline-input";
import { errorMessage } from "@/lib/errors";

export type ExportStatus = "idle" | "running" | "saving" | "done" | "error" | "cancelled";

export interface ExportState {
  status: ExportStatus;
  frame: number;
  totalFrames: number;
  startedAt: number;
  finishedAt: number;
  used: ResolvedExport | null;
  fallback: boolean;
  audioCodec: "aac" | "aac-wasm" | null;
  fileName: string;
  location: string | null;
  /** Onde o arquivo ficou, para mostrar. */
  label: string;
  bytes: number;
  error: string | null;
}

const initial: ExportState = {
  status: "idle",
  frame: 0,
  totalFrames: 0,
  startedAt: 0,
  finishedAt: 0,
  used: null,
  fallback: false,
  audioCodec: null,
  fileName: "",
  location: null,
  label: "",
  bytes: 0,
  error: null,
};

export const exportStore = createStore<ExportState>()(() => initial);

let handle: ExportHandle | null = null;

/** Monta o trabalho de exportação a partir do estado atual do projeto. */
export async function buildJob(timeline: TimelineResult): Promise<ExportJob> {
  const backend = await getMediaBackend();
  const project = videoProjectStore.getState();
  const items = videoMediaStore.getState().items;
  const music = videoMusicStore.getState();

  const media: Record<string, ExportMedia> = {};
  for (const seg of timeline.segments) {
    const it = items[seg.mediaId];
    if (!it?.meta || (it.kind !== "image" && it.kind !== "video")) continue;
    media[seg.mediaId] = {
      kind: it.kind,
      source: backend.probeSource(it.sourceId ?? seg.mediaId),
      size: { width: it.meta.width, height: it.meta.height },
      durationSec: it.meta.durationSec,
    };
  }

  const candidates: ResolvedExport[] = [];
  let q: QualityPreset | null = project.exportQuality;
  while (q) {
    candidates.push(resolveExport({ aspect: project.aspect, quality: q, fps: project.exportFps }));
    q = lowerQuality(q);
  }

  const filter = resolveFilter(project.filter);

  return {
    segments: timeline.segments,
    durationSec: timeline.durationSec,
    audio: timeline.audio,
    media,
    music: music.status === "ready" && music.track && timeline.audio ? backend.probeSource(music.track.id) : null,
    fit: project.fit,
    background: project.background,
    filter: isNeutralFilter(filter) ? null : filter,
    effects: project.effects,
    beats:
      usesBeats(project.effects) && music.status === "ready" && music.analysis
        ? timelineBeats(music.analysis.beats, timeline.audio, timeline.durationSec)
        : [],
    mix: project.mix,
    texts: project.texts,
    candidates,
  };
}

/** Exporta o vídeo. Resolve quando termina, é cancelado ou falha (estado no `exportStore`). */
export async function runVideoExport(timeline: TimelineResult): Promise<void> {
  if (handle || timeline.segments.length === 0) return;
  const platform = await getExportPlatform();
  const info = await platform.info();
  const fileName = exportFileName(new Date());

  let destination: string | null = null;
  if (info.mustPickDestination || videoProjectStore.getState().askDestination) {
    destination = await platform.pickDestination(fileName);
    if (!destination) return; // usuário cancelou o "Salvar como"
  }

  exportStore.setState({ ...initial, status: "running", startedAt: performance.now(), fileName });
  const releaseScreen = keepScreenOn();
  const task = startBackgroundTask(i18n.t("export.running"));
  let sink: ExportSink | null = null;
  let result: { title: string; text?: string } | undefined;

  try {
    const job = await buildJob(timeline);
    const target = (sink = await platform.createSink());
    handle = startExport(job, {
      onChunk: (position, data) => target.write(position, data),
      onMessage: (m) => {
        if (m.type === "started")
          exportStore.setState({ used: m.used, fallback: m.fallback, audioCodec: m.audioCodec });
        else if (m.type === "progress") {
          exportStore.setState({ frame: m.frame, totalFrames: m.totalFrames });
          task.progress(m.totalFrames > 0 ? m.frame / m.totalFrames : 0);
          if (m.waits) (globalThis as { __susuExportWaits?: ExportWaits }).__susuExportWaits = m.waits;
        }
      },
    });
    const end = await handle.finished;
    handle = null;

    if (end.type === "done") {
      exportStore.setState({ status: "saving" });
      const { bytes } = await target.finish();
      const saved = await target.save(fileName, destination);
      exportStore.setState({ status: "done", bytes, ...saved, finishedAt: performance.now() });
      result = { title: i18n.t("export.doneTitle"), text: saved.label };
      haptic("confirm");
    } else {
      if (end.type === "error") result = { title: i18n.t("export.errorTitle"), text: end.message };
      await target.discard();
      exportStore.setState(
        end.type === "cancelled"
          ? { status: "cancelled", finishedAt: performance.now() }
          : { status: "error", error: end.type === "error" ? end.message : null, finishedAt: performance.now() },
      );
    }
  } catch (err) {
    handle = null;
    await sink?.discard().catch(() => {});
    result = { title: i18n.t("export.errorTitle"), text: errorMessage(err) };
    exportStore.setState({ status: "error", error: errorMessage(err), finishedAt: performance.now() });
  } finally {
    releaseScreen();
    task.end(result);
  }
}

export function cancelVideoExport(): void {
  handle?.cancel();
}

export function resetExport(): void {
  if (!handle) exportStore.setState(initial);
}
