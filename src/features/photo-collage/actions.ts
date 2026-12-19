/**
 * Ações da colagem usadas pela prévia e pelos painéis (girar, espelhar, cortar,
 * camadas do estilo livre, textos). Mexem só nos stores.
 */
import {
  DEFAULT_COLLAGE_TEXT,
  flipEdit,
  freeItemsFor,
  isFreeLayout,
  normalizeEditCrop,
  previewSize,
  rotateEdit,
  transformCenter,
  type CollageText,
  type FreeItem,
  type PhotoEdit,
  type Rect,
} from "@/engine/collage";
import type { FilterSettings } from "@/engine/render";
import { releaseMedia } from "@/platform/media";

import { currentPhotos } from "./hooks";
import { editOf } from "./project-store";
import { collageMediaStore, collageProjectStore, collageUi, selectText } from "./store";

const project = () => collageProjectStore.getState();

/** Tamanho de referência para posições do estilo livre (só a proporção importa). */
const referenceSize = () => previewSize(project().aspect, { width: 1000, height: 1000 });

/**
 * Grava as posições iniciais de todas as fotos no estilo livre. Assim, mexer numa
 * foto (ou girar outra) nunca faz as demais pularem de lugar.
 */
export function materializeFree(): void {
  const s = project();
  const photos = currentPhotos();
  if (photos.every((p) => s.free[p.id])) return;
  const items = freeItemsFor(s, photos, referenceSize());
  const missing: Record<string, FreeItem> = {};
  photos.forEach((p, i) => {
    if (!s.free[p.id] && items[i]) missing[p.id] = items[i];
  });
  s.setFreeMany(missing);
}

/** Posição atual (gravada ou inicial) de uma foto no estilo livre. */
export function freeItemOf(id: string): FreeItem | null {
  const s = project();
  if (s.free[id]) return s.free[id];
  const photos = currentPhotos();
  const i = photos.findIndex((p) => p.id === id);
  return i >= 0 ? (freeItemsFor(s, photos, referenceSize())[i] ?? null) : null;
}

export function enterFreeLayout(): void {
  project().patch({ layoutId: "free" });
  materializeFree();
}

export function rotatePhoto(id: string, dir: 1 | -1): void {
  const s = project();
  if (isFreeLayout(s.layoutId)) materializeFree();
  s.setEdit(id, rotateEdit(editOf(s, id), dir));
  const c = s.crops[id];
  if (c) {
    const [cx, cy] = transformCenter(c.cx, c.cy, dir === 1 ? "cw" : "ccw");
    s.setCrop(id, { ...c, cx, cy });
  }
}

export function flipPhoto(id: string, axis: "h" | "v"): void {
  const s = project();
  s.setEdit(id, flipEdit(editOf(s, id), axis));
  const c = s.crops[id];
  if (c) {
    const [cx, cy] = transformCenter(c.cx, c.cy, axis);
    s.setCrop(id, { ...c, cx, cy });
  }
}

/** Novo corte (fração da foto já girada); o enquadramento na célula recomeça. */
export function cropPhoto(id: string, crop: Rect | undefined): void {
  const s = project();
  if (isFreeLayout(s.layoutId)) materializeFree();
  s.setEdit(id, { ...editOf(s, id), crop: normalizeEditCrop(crop) });
  s.setCrop(id, null);
}

/** Giro, espelho e corte de uma vez (editor de corte); o enquadramento na célula recomeça. */
export function applyPhotoTransform(id: string, next: Pick<PhotoEdit, "rot" | "flip" | "crop">): void {
  const s = project();
  if (isFreeLayout(s.layoutId)) materializeFree();
  const cur = editOf(s, id);
  const changed =
    cur.rot !== next.rot || cur.flip !== next.flip || JSON.stringify(cur.crop) !== JSON.stringify(next.crop);
  if (!changed) return;
  s.setEdit(id, { ...cur, rot: next.rot, flip: next.flip, crop: normalizeEditCrop(next.crop) });
  s.setCrop(id, null);
}

export function setPhotoFilter(id: string, filter: FilterSettings | undefined): void {
  const s = project();
  s.setEdit(id, { ...editOf(s, id), filter });
}

/** Volta a foto ao original: sem giro, espelho, corte, filtro nem enquadramento. */
export function resetPhoto(id: string): void {
  const s = project();
  if (isFreeLayout(s.layoutId)) materializeFree();
  s.setEdit(id, null);
  s.setCrop(id, null);
}

export function restackPhoto(id: string, to: "front" | "back"): void {
  materializeFree();
  project().restack(id, to);
}

/**
 * Leva a foto para a camada de cima, se outra estiver por cima dela (ou na mesma
 * camada), e devolve o item atualizado. Usado ao começar a mover: a foto que está
 * sendo arrastada nunca fica escondida.
 */
export function raisePhoto(id: string): FreeItem | undefined {
  materializeFree();
  const free = project().free;
  const item = free[id];
  if (!item) return undefined;
  if (Object.entries(free).some(([other, it]) => other !== id && it.z >= item.z)) project().restack(id, "front");
  return project().free[id];
}

export function removePhoto(id: string): void {
  collageMediaStore.getState().remove([id]);
  project().forgetPhoto(id);
  const ui = collageUi.getState();
  if (ui.selected === id || ui.swapFrom === id) collageUi.setState({ selected: null, swapFrom: null });
  void releaseMedia([id]);
}

const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Cria um texto (um pouco abaixo do anterior, para não ficarem empilhados) e o seleciona. */
export function addCollageText(text: string): string {
  const texts = project().texts;
  const last = texts[texts.length - 1];
  const y = last ? (last.y > 0.6 ? 0.15 : Math.min(0.9, last.y + 0.12)) : DEFAULT_COLLAGE_TEXT.y;
  const item: CollageText = { ...DEFAULT_COLLAGE_TEXT, ...(last ? pickStyle(last) : {}), id: newId(), text, x: 0.5, y };
  project().addText(item);
  selectText(item.id);
  return item.id;
}

const pickStyle = (t: CollageText) => ({
  size: t.size,
  color: t.color,
  font: t.font,
  bold: t.bold,
  style: t.style,
  accent: t.accent,
  align: t.align,
});

export function duplicateCollageText(text: CollageText): void {
  const copy: CollageText = { ...text, id: newId(), y: Math.min(0.95, text.y + 0.08) };
  project().addText(copy);
  selectText(copy.id);
}

export function deleteCollageText(id: string): void {
  project().removeText(id);
  if (collageUi.getState().selectedText === id) selectText(null);
}
