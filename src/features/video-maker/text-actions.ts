import { createStore } from "zustand/vanilla";

import { DEFAULT_TEXT, MIN_TEXT_SEC, textSpan, type TextOverlay } from "@/engine/render/text";

import { videoProjectStore } from "./store";

/** Texto selecionado para edição (painel "Texto", faixa do tempo e arraste na prévia). */
export const textUi = createStore<{ selectedId: string | null }>()(() => ({ selectedId: null }));

export const selectText = (id: string | null) => textUi.setState({ selectedId: id });

/** Duração de um texto novo (s). */
export const NEW_TEXT_SEC = 3;

const newId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/**
 * Intervalo de um texto novo a partir do cursor: `NEW_TEXT_SEC` segundos, recuando
 * quando o cursor está perto do fim.
 */
export function newTextSpan(timeSec: number, durationSec: number): { startSec: number; endSec: number } {
  const len = Math.min(NEW_TEXT_SEC, Math.max(MIN_TEXT_SEC, durationSec));
  const startSec = Math.max(0, Math.min(timeSec, durationSec - len));
  return { startSec: round(startSec), endSec: round(Math.min(durationSec, startSec + len)) };
}

/** Cria um texto no cursor, seleciona e devolve o id. */
export function addTextAt(timeSec: number, durationSec: number, text: string): string {
  const id = newId();
  videoProjectStore.getState().addText({ ...DEFAULT_TEXT, id, text, ...newTextSpan(timeSec, durationSec) });
  selectText(id);
  return id;
}

/** Copia um texto (logo depois do original, se couber) e seleciona a cópia. */
export function duplicateText(source: TextOverlay, durationSec: number): string {
  const id = newId();
  const { start, end } = textSpan(source, durationSec);
  const len = end - start;
  const startSec = end + len <= durationSec ? end : start;
  videoProjectStore.getState().addText({ ...source, id, startSec, endSec: startSec + len });
  selectText(id);
  return id;
}

export function deleteText(id: string): void {
  videoProjectStore.getState().removeText(id);
  if (textUi.getState().selectedId === id) selectText(null);
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Ajusta início/fim respeitando a duração mínima e os limites do vídeo. */
export function clampSpan(startSec: number, endSec: number, durationSec: number): { startSec: number; endSec: number } {
  const min = Math.min(MIN_TEXT_SEC, durationSec);
  const start = Math.max(0, Math.min(startSec, durationSec - min));
  const end = Math.min(durationSec, Math.max(endSec, start + min));
  return { startSec: round(start), endSec: round(end) };
}

/** Linhas para textos que se sobrepõem no tempo (cada texto na primeira linha livre). */
export function packRows(spans: { id: string; start: number; end: number }[]): Map<string, number> {
  const rows: number[] = [];
  const out = new Map<string, number>();
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    let row = rows.findIndex((end) => end <= s.start + 1e-6);
    if (row < 0) row = rows.push(0) - 1;
    rows[row] = s.end;
    out.set(s.id, row);
  }
  return out;
}
