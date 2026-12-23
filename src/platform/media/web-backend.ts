import { computePeaks, detectBeats, type AudioAnalysis } from "@/engine/audio";
import { createProbePool, type ProbePool } from "@/engine/decode";
import { convertibleImage, convertImageToJpeg } from "@/engine/decode/convert-image";
import type { MediaKind } from "@/engine/types";

import { ACCEPT_ATTRIBUTE, AUDIO_ACCEPT_ATTRIBUTE, VIDEO_ACCEPT_ATTRIBUTE } from "./formats";
import type { MediaBackend, PickedMedia, RegisterOutcome } from "./types";

/** Hash FNV-1a de 64 bits em hex — id estável para arquivos do navegador. */
function fnv1a(input: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < input.length; i++) {
    h ^= BigInt(input.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

function kindOf(file: File): MediaKind | "audio" | "unknown" {
  // HEIC muitas vezes chega sem tipo (o navegador não o conhece).
  if (file.type.startsWith("image/") || convertibleImage(file.type, file.name)) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  return "unknown";
}

function pickFiles(accept = ACCEPT_ATTRIBUTE, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = accept;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/**
 * Backend para o navegador comum (`pnpm dev`): usa File/Blob em memória, sem cache
 * persistente. Serve para iterar na UI; o desempenho de referência é o do app nativo.
 */
export function createWebBackend(): MediaBackend {
  const files = new Map<string, File>();
  /**
   * Arquivos já vistos nesta sessão. O navegador não pode reabrir um caminho do disco,
   * então reabrir um projeto só funciona enquanto a página não for recarregada.
   */
  const seen = new Map<string, File>();
  const outcome = (id: string, f: File): RegisterOutcome => ({
    status: "ok",
    id,
    uri: f.name,
    name: f.name,
    kind: kindOf(f),
    mime: f.type,
    size: f.size,
    modifiedMs: f.lastModified,
  });
  const thumbs = new Map<string, string>();
  const mediaUrls = new Map<string, string>();
  let imagePool: ProbePool | null = null;
  const pool = () => (imagePool ??= createProbePool(Math.max(2, Math.min(4, navigator.hardwareConcurrency >> 1))));

  const storeConverted = async (id: string, data: Blob, ext: "jpg" | "wav") => {
    const file = files.get(id);
    if (!file) throw new Error(`arquivo não registrado: ${id}`);
    const converted = new File([data], file.name.replace(/\.[^.]+$/, "") + "." + ext, {
      type: ext === "jpg" ? "image/jpeg" : "audio/wav",
      lastModified: file.lastModified,
    });
    files.set(id, converted);
    const url = mediaUrls.get(id);
    if (url) URL.revokeObjectURL(url);
    mediaUrls.delete(id);
  };

  return {
    name: "web",
    videoProbeConcurrency: 2,

    async pick(opts) {
      const accept = opts?.imagesOnly ? "image/*" : ACCEPT_ATTRIBUTE;
      return (await pickFiles(accept)).map((file): PickedMedia => ({ type: "web", file }));
    },

    async pickAudio(opts) {
      const accept = opts?.from === "video" ? VIDEO_ACCEPT_ATTRIBUTE : AUDIO_ACCEPT_ATTRIBUTE;
      const files = await pickFiles(accept, opts?.multiple ?? false);
      return files.map((file): PickedMedia => ({ type: "web", file }));
    },

    /** Navegador: waveform + batidas pelo detector em TypeScript (o app nativo usa o de Rust). */
    async analyzeAudio(id): Promise<AudioAnalysis> {
      const file = files.get(id);
      if (!file) throw new Error(`arquivo não registrado: ${id}`);
      const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: 11025 });
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      const mono = new Float32Array(buffer.length);
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const ch = buffer.getChannelData(c);
        for (let i = 0; i < ch.length; i++) mono[i]! += ch[i]! / buffer.numberOfChannels;
      }
      return {
        durationSec: buffer.duration,
        sourceRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        peaks: computePeaks(mono, 4000),
        ...detectBeats(mono, buffer.sampleRate),
      };
    },

    async register(picked) {
      return picked.flatMap((p): RegisterOutcome[] => {
        if (p.type !== "web") return [];
        const f = p.file;
        const id = fnv1a(`${f.name}|${f.size}|${f.lastModified}`);
        files.set(id, f);
        seen.set(id, f);
        return [outcome(id, f)];
      });
    },

    async reopen(refs) {
      return refs.map((ref): RegisterOutcome => {
        const f = files.get(ref.id) ?? seen.get(ref.id);
        if (!f) return { status: "error", uri: ref.uri, error: "missing" };
        files.set(ref.id, f);
        return outcome(ref.id, f);
      });
    },

    async unregister(ids) {
      for (const id of ids) {
        files.delete(id);
        for (const map of [thumbs, mediaUrls]) {
          const url = map.get(id);
          if (url) URL.revokeObjectURL(url);
          map.delete(id);
        }
      }
    },

    storeConverted,

    async analyzePcm(id) {
      // No navegador a análise já usa o decodificador do WebView.
      return this.analyzeAudio(id);
    },

    async processImages(ids, onEvent) {
      await Promise.all(
        ids.map(async (id) => {
          let file = files.get(id);
          if (!file) return onEvent({ type: "failed", id, error: "arquivo não registrado" });
          try {
            const format = convertibleImage(file.type, file.name);
            if (format) {
              await storeConverted(id, await convertImageToJpeg(file, format), "jpg");
              file = files.get(id)!;
            }
            const res = await pool().run({ id, kind: "image", source: { type: "blob", blob: file } });
            if (!res.ok) return onEvent({ type: "failed", id, error: res.error });
            if (res.thumb) thumbs.set(id, URL.createObjectURL(res.thumb));
            onEvent({ type: "done", id, meta: res.meta });
          } catch (err) {
            onEvent({ type: "failed", id, error: String(err) });
          }
        }),
      );
    },

    probeSource(id) {
      const file = files.get(id);
      if (!file) throw new Error(`arquivo não registrado: ${id}`);
      return { type: "blob", blob: file };
    },

    async cacheGet(ids) {
      return ids.map(() => null);
    },

    async cachePut(id, _meta, thumb) {
      const url = URL.createObjectURL(thumb);
      thumbs.set(id, url);
      return url;
    },

    thumbUrl: (id) => thumbs.get(id) ?? "",
    mediaUrl: (id) => {
      const cached = mediaUrls.get(id);
      if (cached) return cached;
      const f = files.get(id);
      if (!f) return "";
      const url = URL.createObjectURL(f);
      mediaUrls.set(id, url);
      return url;
    },

    async onFileDrop(cb, onHover) {
      const over = (e: DragEvent) => {
        if (!e.dataTransfer?.types.includes("Files")) return;
        e.preventDefault();
        onHover?.(true);
      };
      const leave = (e: DragEvent) => {
        if (e.relatedTarget === null) onHover?.(false);
      };
      const drop = (e: DragEvent) => {
        e.preventDefault();
        onHover?.(false);
        const dropped = Array.from(e.dataTransfer?.files ?? []);
        if (dropped.length > 0) cb(dropped.map((file) => ({ type: "web", file })));
      };
      window.addEventListener("dragover", over);
      window.addEventListener("dragleave", leave);
      window.addEventListener("drop", drop);
      return () => {
        window.removeEventListener("dragover", over);
        window.removeEventListener("dragleave", leave);
        window.removeEventListener("drop", drop);
      };
    },
  };
}
