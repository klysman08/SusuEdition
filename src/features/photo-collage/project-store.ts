import { createStore, type StoreApi } from "zustand/vanilla";

import {
  clampCrop,
  clampFreeItem,
  DEFAULT_BACKDROP,
  DEFAULT_EDIT,
  DEFAULT_FRAME,
  isDefaultCrop,
  isDefaultEdit,
  type Backdrop,
  type CellCrop,
  type CollageDesign,
  type CollageQuality,
  type CollageText,
  type FreeFrame,
  type FreeItem,
  type ImageFormat,
  type PhotoEdit,
} from "@/engine/collage";
import { DEFAULT_FILTER, type FilterAdjust, type FilterSettings } from "@/engine/render";

/** Opções de export (guardadas junto com a colagem). */
export interface CollageExportSettings {
  exportFormat: ImageFormat;
  /** JPEG, 0.6..1 */
  jpegQuality: number;
  exportQuality: CollageQuality;
  /** Desktop: perguntar onde salvar (senão vai para Imagens/SusuEdition). */
  askDestination: boolean;
}

export const DEFAULT_EXPORT_SETTINGS: CollageExportSettings = {
  exportFormat: "jpeg",
  jpegQuality: 0.92,
  exportQuality: "high",
  askDestination: false,
};

export interface CollageProjectState extends CollageDesign, CollageExportSettings {
  patch: (patch: Partial<Omit<CollageDesign, "crops" | "filter" | "edits" | "free" | "texts">>) => void;
  setCrop: (id: string, crop: CellCrop | null) => void;
  /** Ajustes de uma foto (`null` volta ao original). */
  setEdit: (id: string, edit: PhotoEdit | null) => void;
  /** Posição de uma foto no estilo livre (`null` volta à inicial). */
  setFree: (id: string, item: FreeItem | null) => void;
  /** Esquece as posições do estilo livre: as fotos voltam a se espalhar pelo layout. */
  resetFree: () => void;
  /** Grava várias posições do estilo livre de uma vez. */
  setFreeMany: (items: Record<string, FreeItem>) => void;
  /** Leva a foto para a camada de cima (`front`) ou de baixo (entre as posições gravadas). */
  restack: (id: string, to: "front" | "back") => void;
  patchFrame: (patch: Partial<FreeFrame>) => void;
  patchBackdrop: (patch: Partial<Backdrop>) => void;
  addText: (text: CollageText) => void;
  patchText: (id: string, patch: Partial<Omit<CollageText, "id">>) => void;
  removeText: (id: string) => void;
  /** Esquece tudo o que é de uma foto que saiu da colagem. */
  forgetPhoto: (id: string) => void;
  patchFilter: (patch: Partial<Omit<FilterSettings, "adjust">>) => void;
  setAdjust: (key: keyof FilterAdjust, value: number) => void;
  resetFilter: () => void;
  setExport: (patch: Partial<CollageExportSettings>) => void;
  /** Carrega uma colagem salva (design e opções de export completos). */
  hydrate: (design: CollageDesign, exportSettings: CollageExportSettings) => void;
  /** Volta tudo ao padrão (colagem nova). */
  reset: () => void;
}

export type CollageProjectStore = StoreApi<CollageProjectState>;

export const DEFAULT_DESIGN: CollageDesign = {
  aspect: "4:5",
  layoutId: "auto",
  margin: 0,
  spacing: 0,
  radius: 0,
  background: "#ffffff",
  backdrop: DEFAULT_BACKDROP,
  crops: {},
  edits: {},
  free: {},
  frame: DEFAULT_FRAME,
  texts: [],
  filter: DEFAULT_FILTER,
};

const without = <T>(rec: Record<string, T>, id: string): Record<string, T> => {
  if (!(id in rec)) return rec;
  const next = { ...rec };
  delete next[id];
  return next;
};

export function createCollageProjectStore(): CollageProjectStore {
  return createStore<CollageProjectState>()((set) => ({
    ...DEFAULT_DESIGN,
    ...DEFAULT_EXPORT_SETTINGS,

    patch: (patch) => set(patch),
    setCrop: (id, crop) =>
      set((s) => {
        if (!crop || isDefaultCrop(crop)) return { crops: without(s.crops, id) };
        return { crops: { ...s.crops, [id]: crop } };
      }),
    setEdit: (id, edit) =>
      set((s) => {
        if (!edit || isDefaultEdit(edit)) return { edits: without(s.edits, id) };
        return { edits: { ...s.edits, [id]: edit } };
      }),
    setFree: (id, item) =>
      set((s) => (item ? { free: { ...s.free, [id]: clampFreeItem(item) } } : { free: without(s.free, id) })),
    resetFree: () => set({ free: {} }),
    setFreeMany: (items) => set((s) => ({ free: { ...s.free, ...items } })),
    restack: (id, to) =>
      set((s) => {
        const item = s.free[id];
        if (!item) return {};
        const zs = Object.values(s.free).map((it) => it.z);
        const z = to === "front" ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
        return { free: { ...s.free, [id]: { ...item, z } } };
      }),
    patchFrame: (patch) => set((s) => ({ frame: { ...s.frame, ...patch } })),
    patchBackdrop: (patch) => set((s) => ({ backdrop: { ...s.backdrop, ...patch } })),
    addText: (text) => set((s) => ({ texts: [...s.texts, text] })),
    patchText: (id, patch) => set((s) => ({ texts: s.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
    removeText: (id) => set((s) => ({ texts: s.texts.filter((t) => t.id !== id) })),
    forgetPhoto: (id) =>
      set((s) => ({
        crops: without(s.crops, id),
        edits: without(s.edits, id),
        free: without(s.free, id),
        backdrop: s.backdrop.id === id ? { ...s.backdrop, id: null } : s.backdrop,
      })),
    patchFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
    setAdjust: (key, value) => set((s) => ({ filter: { ...s.filter, adjust: { ...s.filter.adjust, [key]: value } } })),
    resetFilter: () => set({ filter: DEFAULT_FILTER }),
    setExport: (patch) => set(patch),
    hydrate: (design, exportSettings) => set({ ...design, ...exportSettings }),
    reset: () => set({ ...DEFAULT_DESIGN, ...DEFAULT_EXPORT_SETTINGS }),
  }));
}

const DESIGN_KEYS = Object.keys(DEFAULT_DESIGN) as (keyof CollageDesign)[];
const EXPORT_KEYS = Object.keys(DEFAULT_EXPORT_SETTINGS) as (keyof CollageExportSettings)[];

/** Só os campos do design (sem opções de export nem ações). */
export function pickDesign(state: CollageDesign): CollageDesign {
  return Object.fromEntries(DESIGN_KEYS.map((k) => [k, state[k]])) as unknown as CollageDesign;
}

export function pickExportSettings(state: CollageExportSettings): CollageExportSettings {
  return Object.fromEntries(EXPORT_KEYS.map((k) => [k, state[k]])) as unknown as CollageExportSettings;
}

/** Ajustes atuais de uma foto. */
export function editOf(state: Pick<CollageDesign, "edits">, id: string): PhotoEdit {
  return state.edits[id] ?? DEFAULT_EDIT;
}

/** Enquadramento válido para a célula atual (ou `null` se for o padrão). */
export function normalizedCrop(
  src: { width: number; height: number },
  cell: { width: number; height: number },
  crop: CellCrop,
) {
  const c = clampCrop(src, cell, crop);
  return isDefaultCrop(c) ? null : c;
}
