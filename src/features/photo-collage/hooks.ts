import { useMemo } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";

import type { CollageDesign, CollagePhoto } from "@/engine/collage";
import type { LibraryItem } from "@/features/media-library";

import type { CollageProjectState } from "./project-store";
import { collageBackdropStore, collageMediaStore, collageProjectStore, collageUi, type CollageUiState } from "./store";

export function useCollage<T>(selector: (s: CollageProjectState) => T): T {
  return useStore(collageProjectStore, selector);
}

export function useCollageUi<T>(selector: (s: CollageUiState) => T): T {
  return useStore(collageUi, selector);
}

/** Só os campos que afetam a imagem. */
export function useCollageDesign(): CollageDesign {
  return useStore(
    collageProjectStore,
    useShallow((s) => ({
      aspect: s.aspect,
      layoutId: s.layoutId,
      margin: s.margin,
      spacing: s.spacing,
      radius: s.radius,
      background: s.background,
      backdrop: s.backdrop,
      crops: s.crops,
      edits: s.edits,
      free: s.free,
      frame: s.frame,
      texts: s.texts,
      filter: s.filter,
    })),
  );
}

const readyPhoto = (id: string, it: LibraryItem | undefined): CollagePhoto | null =>
  it?.kind === "image" && it.status === "ready" && it.meta
    ? { id, size: { width: it.meta.width, height: it.meta.height } }
    : null;

function photosOf(order: readonly string[], items: Readonly<Record<string, LibraryItem>>): CollagePhoto[] {
  const out: CollagePhoto[] = [];
  for (const id of order) {
    const p = readyPhoto(id, items[id]);
    if (p) out.push(p);
  }
  return out;
}

/** Fotos prontas agora (fora do React). */
export function currentPhotos(): CollagePhoto[] {
  const { order, items } = collageMediaStore.getState();
  return photosOf(order, items);
}

/** Fotos prontas, na ordem das células (pendentes/erros ficam de fora). */
export function useCollagePhotos(): CollagePhoto[] {
  const order = useStore(collageMediaStore, (s) => s.order);
  const items = useStore(collageMediaStore, (s) => s.items);
  return useMemo(() => photosOf(order, items), [order, items]);
}

export interface BackdropMedia {
  id: string;
  size: { width: number; height: number };
  thumbUrl?: string;
  /** Importada só para o fundo (e não uma foto da colagem). */
  imported: boolean;
}

/** Mídia da imagem de fundo escolhida, se ainda existir e estiver pronta. */
export function backdropMedia(id: string | null): BackdropMedia | null {
  if (!id) return null;
  for (const [store, imported] of [
    [collageMediaStore, false],
    [collageBackdropStore, true],
  ] as const) {
    const it = store.getState().items[id];
    const p = readyPhoto(id, it);
    if (p) return { id, size: p.size, thumbUrl: it?.thumbUrl, imported };
  }
  return null;
}

export function useBackdropMedia(): BackdropMedia | null {
  const id = useCollage((s) => s.backdrop.id);
  // Reage a mudanças nas duas bibliotecas (a foto pode terminar de carregar depois).
  const a = useStore(collageMediaStore, (s) => (id ? s.items[id] : undefined));
  const b = useStore(collageBackdropStore, (s) => (id ? s.items[id] : undefined));
  return useMemo(() => backdropMedia(id), [id, a, b]); // eslint-disable-line react-hooks/exhaustive-deps
}
