import { createStore } from "zustand/vanilla";

import {
  collageFileName,
  collageSize,
  previewSize,
  startCollageExport,
  type CollageExportHandle,
  type CollageExportRequest,
  type CollagePhoto,
  type ImageFormat,
} from "@/engine/collage";
import type { Size } from "@/engine/types";
import { getExportPlatform } from "@/platform/export";
import { haptic } from "@/platform/haptics";
import { getMediaBackend } from "@/platform/media";

import { backdropMedia } from "../hooks";
import { pickDesign } from "../project-store";
import { collageProjectStore } from "../store";
import { errorMessage } from "@/lib/errors";

export type CollageExportStatus = "idle" | "loading" | "encoding" | "saving" | "done" | "error" | "cancelled";

export interface CollageExportState {
  status: CollageExportStatus;
  loaded: number;
  total: number;
  startedAt: number;
  finishedAt: number;
  size: Size | null;
  fileName: string;
  location: string | null;
  /** Onde o arquivo ficou, para mostrar. */
  label: string;
  bytes: number;
  error: string | null;
}

const initial: CollageExportState = {
  status: "idle",
  loaded: 0,
  total: 0,
  startedAt: 0,
  finishedAt: 0,
  size: null,
  fileName: "",
  location: null,
  label: "",
  bytes: 0,
  error: null,
};

export const collageExportStore = createStore<CollageExportState>()(() => initial);

let handle: CollageExportHandle | null = null;
let gpuMax: number | null = null;

/** Maior lado que a GPU consegue renderizar (texturas/framebuffers). */
export function gpuMaxSize(): number {
  if (gpuMax !== null) return gpuMax;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gpuMax = gl
      ? Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number)
      : 4096;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    gpuMax = 4096;
  }
  return gpuMax;
}

/** Resolução final do export para o estado atual. */
export function currentExportSize(): Size {
  const s = collageProjectStore.getState();
  return collageSize(s.aspect, s.exportQuality, gpuMaxSize());
}

const CHUNK = 8 * 1024 * 1024;

/** Pedido de export para o estado atual da colagem, num tamanho e formato. */
async function exportRequest(
  photos: readonly CollagePhoto[],
  size: Size,
  format: ImageFormat,
  quality: number,
): Promise<CollageExportRequest> {
  const project = collageProjectStore.getState();
  const backend = await getMediaBackend();
  const absolute = (id: string) => new URL(backend.mediaUrl(id), location.href).href;
  const bd = backdropMedia(project.backdrop.id);
  return {
    design: pickDesign(project),
    photos: photos.map((p) => ({ ...p, url: absolute(p.id) })),
    backdrop: bd ? { url: absolute(bd.id), size: bd.size } : null,
    size,
    format,
    quality,
  };
}

/**
 * Miniatura da colagem atual (data URL JPEG com `maxSide` px no lado maior), feita no
 * mesmo Worker do export. Vai no resumo da colagem salva para a lista de colagens.
 */
export async function renderCollageCover(photos: readonly CollagePhoto[], maxSide = 480): Promise<string | null> {
  if (photos.length === 0) return null;
  const { aspect } = collageProjectStore.getState();
  const size = previewSize(aspect, { width: maxSide, height: maxSide }, maxSide);
  const end = await startCollageExport(await exportRequest(photos, size, "jpeg", 0.8), () => {}).finished;
  if (end.type !== "done") return null;
  const blob = new Blob([end.bytes as BlobPart], { type: "image/jpeg" });
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/** Gera e salva a colagem (estado em `collageExportStore`). */
export async function runCollageExport(photos: readonly CollagePhoto[]): Promise<void> {
  if (handle || photos.length === 0) return;
  const project = collageProjectStore.getState();
  const platform = await getExportPlatform();
  const info = await platform.info("image");
  const fileName = collageFileName(new Date(), project.exportFormat);

  let destination: string | null = null;
  if (info.mustPickDestination || project.askDestination) {
    destination = await platform.pickDestination(fileName);
    if (!destination) return;
  }

  const size = currentExportSize();
  collageExportStore.setState({
    ...initial,
    status: "loading",
    total: photos.length,
    startedAt: performance.now(),
    size,
    fileName,
  });

  try {
    handle = startCollageExport(await exportRequest(photos, size, project.exportFormat, project.jpegQuality), (m) => {
      if (m.type === "progress") collageExportStore.setState({ loaded: m.loaded, total: m.total });
      else collageExportStore.setState({ status: "encoding" });
    });
    const end = await handle.finished;
    handle = null;
    if (end.type !== "done") {
      collageExportStore.setState(
        end.type === "cancelled"
          ? { status: "cancelled", finishedAt: performance.now() }
          : { status: "error", error: end.message, finishedAt: performance.now() },
      );
      return;
    }

    collageExportStore.setState({ status: "saving" });
    const sink = await platform.createSink();
    try {
      for (let pos = 0; pos < end.bytes.length; pos += CHUNK) {
        await sink.write(pos, end.bytes.subarray(pos, Math.min(end.bytes.length, pos + CHUNK)));
      }
      const { bytes } = await sink.finish();
      const saved = await sink.save(fileName, destination, "image");
      collageExportStore.setState({ status: "done", bytes, ...saved, finishedAt: performance.now() });
      haptic("confirm");
    } catch (err) {
      await sink.discard().catch(() => {});
      throw err;
    }
  } catch (err) {
    handle = null;
    collageExportStore.setState({ status: "error", error: errorMessage(err) });
  }
}

export function cancelCollageExport(): void {
  handle?.cancel();
}

export function resetCollageExport(): void {
  if (!handle) collageExportStore.setState(initial);
}
