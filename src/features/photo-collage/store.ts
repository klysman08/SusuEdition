import { createStore } from "zustand/vanilla";

import { createMediaLibraryStore } from "@/features/media-library";

import { createCollageProjectStore } from "./project-store";

/**
 * Estado da colagem atual (vive no módulo para sobreviver à navegação).
 * A ordem da biblioteca = ordem das células.
 */
export const collageMediaStore = createMediaLibraryStore();

/** Imagem importada só para o fundo (não vira célula da colagem). */
export const collageBackdropStore = createMediaLibraryStore();

/** Layout, espaçamento, enquadramentos, filtro e opções de export. */
export const collageProjectStore = createCollageProjectStore();

export interface CollageUiState {
  /** Foto selecionada na prévia. */
  selected: string | null;
  /** Texto selecionado (prévia ou painel "Texto"). */
  selectedText: string | null;
  /** Foto escolhida para trocar de lugar com a próxima tocada. */
  swapFrom: string | null;
  /** Foto aberta no editor de corte. */
  cropping: string | null;
}

/** Seleção e diálogos da colagem, compartilhados entre a prévia e os painéis. */
export const collageUi = createStore<CollageUiState>()(() => ({
  selected: null,
  selectedText: null,
  swapFrom: null,
  cropping: null,
}));

export const selectPhoto = (id: string | null) =>
  collageUi.setState(id ? { selected: id, selectedText: null } : { selected: null, swapFrom: null });
export const selectText = (id: string | null) =>
  collageUi.setState(id ? { selectedText: id, selected: null, swapFrom: null } : { selectedText: null });
