/// <reference lib="webworker" />
/**
 * Export da colagem (RF-C7) num Worker: decodifica cada foto só no tamanho que ela
 * precisa, desenha com o mesmo renderizador do preview num OffscreenCanvas e codifica
 * PNG/JPEG. A página continua responsiva mesmo em 4096 px.
 */
import { DEFAULT_EDIT, editDecodeSize } from "./edit";
import type { CollageExportMessage, CollageExportRequest } from "./export-protocol";
import { createCollageRenderer } from "./renderer";
import { backdropDecodeSize, buildScene, collageGeometry } from "./scene";
import { drawCollageTexts, hasVisibleText } from "./text";

const post = (m: CollageExportMessage, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

async function decode(url: string, width: number, height: number): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return createImageBitmap(blob, {
    imageOrientation: "from-image",
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: "high",
  });
}

async function run(req: CollageExportRequest) {
  const { design, photos, size } = req;
  const canvas = new OffscreenCanvas(size.width, size.height);
  const renderer = createCollageRenderer(canvas, { preserveDrawingBuffer: true });
  if (Math.max(size.width, size.height) > renderer.maxSize) {
    renderer.dispose();
    throw new Error(`GPU limitada a ${renderer.maxSize}px`);
  }

  const geo = collageGeometry(design, photos, size);
  const byId = new Map(photos.map((p) => [p.id, p]));
  const bitmaps = new Map<string, ImageBitmap>();
  let backdrop: ImageBitmap | null = null;
  const total = geo.placed.length + (req.backdrop ? 1 : 0);
  let done = 0;
  let next = 0;
  // Poucas decodificações simultâneas: memória previsível com 50+ fotos grandes.
  const worker = async () => {
    while (next < geo.placed.length) {
      const p = geo.placed[next++]!;
      const photo = byId.get(p.id)!;
      const target = editDecodeSize(photo.size, design.edits[p.id] ?? DEFAULT_EDIT, p.need);
      bitmaps.set(p.id, await decode(photo.url, target.width, target.height));
      post({ type: "progress", loaded: ++done, total });
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(3, Math.max(1, geo.placed.length)) }, worker));
    if (req.backdrop) {
      const t = backdropDecodeSize(req.backdrop.size, size, design.backdrop.blur);
      backdrop = await decode(req.backdrop.url, t.width, t.height);
      post({ type: "progress", loaded: ++done, total });
    }

    let overlay = null;
    if (hasVisibleText(design.texts)) {
      const layer = new OffscreenCanvas(size.width, size.height);
      const ctx = layer.getContext("2d");
      if (ctx) {
        drawCollageTexts(ctx, design.texts, size);
        overlay = { source: layer, version: 1 };
      }
    }

    renderer.render(
      buildScene(design, photos, geo, size, {
        photo: (photo) => {
          const bmp = bitmaps.get(photo.id);
          return bmp ? { key: photo.id, source: bmp } : null;
        },
        backdrop: backdrop && req.backdrop ? { key: "__backdrop", source: backdrop, size: req.backdrop.size } : null,
        overlay,
      }),
    );
    post({ type: "encoding" });
    const blob = await canvas.convertToBlob({
      type: req.format === "png" ? "image/png" : "image/jpeg",
      quality: req.format === "jpeg" ? req.quality : undefined,
    });
    const buffer = await blob.arrayBuffer();
    post({ type: "done", buffer, mime: blob.type }, [buffer]);
  } finally {
    for (const b of bitmaps.values()) b.close();
    backdrop?.close();
    renderer.dispose({ releaseContext: true });
  }
}

self.onmessage = (e: MessageEvent<CollageExportRequest>) => {
  run(e.data).catch((err: unknown) =>
    post({ type: "error", message: err instanceof Error ? err.message : String(err) }),
  );
};
