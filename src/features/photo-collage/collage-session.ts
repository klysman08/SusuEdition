/**
 * Colagem aberta: salvamento automático e histórico (abrir, nova, duplicar, apagar).
 *
 * Assim que a primeira foto entra, a colagem ganha um id e passa a ser gravada sozinha
 * a cada mudança, no mesmo armazenamento dos projetos de vídeo (`summary.kind`
 * separa os dois). O arquivo guarda só os caminhos das fotos e os ajustes (ver
 * `collage-file.ts`) e uma miniatura da colagem pronta para a lista.
 */
import { createStore } from "zustand/vanilla";

import i18n from "@/i18n";
import { restoreMedia, type LibraryItem, type MediaLibraryStore, type SavedMedia } from "@/features/media-library";
import { getMediaBackend, releaseMedia } from "@/platform/media";
import { getProjectStorage } from "@/platform/projects";

import {
  COLLAGE_VERSION,
  collageFingerprint,
  parseCollageFile,
  parseCollageSummary,
  remapDesign,
  type CollageFile,
  type CollageSummary,
} from "./collage-file";
import { renderCollageCover } from "./export/collage-export";
import { currentPhotos } from "./hooks";
import { pickDesign, pickExportSettings } from "./project-store";
import { collageBackdropStore, collageMediaStore, collageProjectStore, collageUi } from "./store";

export type CollageSessionStatus = "idle" | "loading" | "saving" | "saved" | "error";

export interface CollageSessionState {
  /** `null`: ainda não há colagem salva (nenhuma foto adicionada). */
  id: string | null;
  name: string;
  createdAt: number;
  savedAt: number | null;
  status: CollageSessionStatus;
  /** Aumenta a cada gravação/remoção: quem lista colagens recarrega. */
  revision: number;
}

const EMPTY: Omit<CollageSessionState, "revision"> = {
  id: null,
  name: "",
  createdAt: 0,
  savedAt: null,
  status: "idle",
};

export const collageSession = createStore<CollageSessionState>()(() => ({ ...EMPTY, revision: 0 }));

/** Espera depois da última mudança antes de gravar (a miniatura sai junto). */
const AUTOSAVE_DELAY_MS = 1200;

let timer: ReturnType<typeof setTimeout> | null = null;
/** Entre limpar a colagem anterior e carregar as fotos da nova: nada é gravado. */
let restoring = false;
let lastSaved = "";
/** Miniatura do conteúdo `print` (só conta se foi feita com todas as fotos prontas). */
let cover: { print: string; url: string | null } = { print: "", url: null };
/** Muda a cada troca de colagem: tarefas do anterior se descartam. */
let epoch = 0;
/** Abrir/fechar/gravar acontecem um de cada vez. */
let queue: Promise<unknown> = Promise.resolve();

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function bump() {
  collageSession.setState((s) => ({ revision: s.revision + 1 }));
}

function defaultName(): string {
  // Curto (sem o ano): o nome cabe no cartão da lista, que já mostra a data completa.
  const date = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
  return i18n.t("collages.defaultName", { date });
}

function savedMedia(store: MediaLibraryStore): SavedMedia[] {
  const { order, items } = store.getState();
  return order.flatMap((id) => {
    const it = items[id];
    if (!it?.uri) return [];
    return [{ id, uri: it.uri, name: it.name, kind: "image" as const, size: it.size, modifiedMs: it.modifiedMs }];
  });
}

const loading = (items: Readonly<Record<string, LibraryItem>>) =>
  Object.values(items).some((it) => it.status === "pending");

/** Alguma foto (ou o fundo importado) ainda carregando: a miniatura sairia incompleta. */
function photosLoading(): boolean {
  return loading(collageMediaStore.getState().items) || loading(collageBackdropStore.getState().items);
}

/** Estado atual da colagem no formato do arquivo. */
export function buildCollageFile(now = Date.now()): CollageFile {
  const session = collageSession.getState();
  const project = collageProjectStore.getState();
  const photos = savedMedia(collageMediaStore);
  const known = new Set(photos.map((p) => p.id));
  const only = <T>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([id]) => known.has(id)));
  const design = pickDesign(project);
  // O fundo importado é guardado à parte; uma foto da colagem usada como fundo já está em `photos`.
  const backdrop = savedMedia(collageBackdropStore).find((m) => m.id === design.backdrop.id) ?? null;
  const backdropKnown = !design.backdrop.id || known.has(design.backdrop.id) || backdrop !== null;

  return {
    version: COLLAGE_VERSION,
    summary: {
      kind: "collage",
      name: session.name,
      createdAt: session.createdAt,
      updatedAt: now,
      photoCount: photos.length,
      aspect: design.aspect,
      layoutId: design.layoutId,
      cover: null,
    },
    photos,
    backdrop,
    design: {
      ...design,
      crops: only(design.crops),
      edits: only(design.edits),
      free: only(design.free),
      backdrop: backdropKnown ? design.backdrop : { ...design.backdrop, id: null },
    },
    export: pickExportSettings(project),
  };
}

async function writeCurrent(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (restoring) return;
  // Colagem sem fotos não é gravada: tirar todas as fotos não apaga a versão salva.
  if (collageMediaStore.getState().order.length === 0) return;
  let { id } = collageSession.getState();
  if (!id) {
    id = crypto.randomUUID();
    collageSession.setState((s) => ({ id, name: s.name || defaultName(), createdAt: Date.now() }));
  }
  const mine = epoch;
  const file = buildCollageFile();
  const print = collageFingerprint(file);
  const needCover = !photosLoading() && cover.print !== print;
  if (print === lastSaved && !needCover) return;

  collageSession.setState({ status: "saving" });
  try {
    if (needCover) {
      const url = await renderCollageCover(currentPhotos()).catch(() => null);
      if (epoch !== mine) return;
      cover = { print, url: url ?? cover.url };
    }
    file.summary.cover = cover.url;
    await (await getProjectStorage()).write(id, JSON.stringify(file));
    lastSaved = print;
    if (collageSession.getState().id === id) {
      collageSession.setState({ status: "saved", savedAt: file.summary.updatedAt });
    }
    bump();
  } catch (err) {
    console.error("falha ao salvar a colagem", err);
    if (collageSession.getState().id === id) collageSession.setState({ status: "error" });
  }
}

/** Grava agora (se houver mudanças). Usado ao sair, ao trocar de colagem e ao fechar o app. */
export function saveCollageNow(): Promise<void> {
  return serial(writeCurrent);
}

function scheduleSave() {
  if (restoring) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void saveCollageNow(), AUTOSAVE_DELAY_MS);
}

/** Esvazia o editor sem gravar. */
async function clearEditor(): Promise<void> {
  epoch++;
  lastSaved = "";
  cover = { print: "", url: null };
  const ids = [...collageMediaStore.getState().order, ...collageBackdropStore.getState().order];
  collageMediaStore.getState().clear();
  collageBackdropStore.getState().clear();
  collageProjectStore.getState().reset();
  collageUi.setState({ selected: null, selectedText: null, swapFrom: null, cropping: null });
  collageSession.setState({ ...EMPTY });
  await releaseMedia(ids).catch(() => {});
}

/** Salva a colagem atual e deixa o editor vazio, pronto para uma colagem nova. */
export function newCollage(): Promise<void> {
  return serial(async () => {
    await writeCurrent();
    await clearEditor();
  });
}

export interface OpenCollageResult {
  status: "ok" | "notFound" | "invalid";
  /** Nomes das fotos que não estão mais no caminho salvo. */
  missing: string[];
}

/**
 * Abre uma colagem salva: registra de novo as fotos pelos caminhos guardados e
 * restaura os ajustes. A colagem que estava aberta é salva antes.
 */
export function openCollage(id: string): Promise<OpenCollageResult> {
  return serial(async () => {
    const json = await (await getProjectStorage()).read(id);
    if (json === null) return { status: "notFound", missing: [] };
    const file = parseCollageFile(json);
    if (!file) return { status: "invalid", missing: [] };

    await writeCurrent();
    await clearEditor();
    restoring = true;
    collageSession.setState({
      id,
      name: file.summary.name,
      createdAt: file.summary.createdAt,
      savedAt: file.summary.updatedAt,
      status: "loading",
    });

    try {
      const backend = await getMediaBackend();
      const photos = await restoreMedia(collageMediaStore, backend, file.photos);
      const backdrop = await restoreMedia(collageBackdropStore, backend, file.backdrop ? [file.backdrop] : []);
      const idMap = new Map([...photos.idMap, ...backdrop.idMap]);
      collageProjectStore.getState().hydrate(remapDesign(file.design, idMap), file.export);
      restoring = false;
      // O que acabou de ser carregado já está em disco (com a miniatura): só mudanças daqui em diante gravam.
      lastSaved = collageFingerprint(buildCollageFile());
      cover = { print: lastSaved, url: file.summary.cover };
      collageSession.setState({ status: "saved" });
      return { status: "ok", missing: [...photos.missing, ...backdrop.missing] };
    } catch (err) {
      restoring = false;
      await clearEditor();
      throw err;
    }
  });
}

/**
 * Cria uma cópia de uma colagem salva e devolve o id dela. As fotos não são
 * duplicadas: a cópia aponta para os mesmos arquivos.
 */
export function duplicateCollage(id: string): Promise<string | null> {
  return serial(async () => {
    if (collageSession.getState().id === id) await writeCurrent();
    const storage = await getProjectStorage();
    const json = await storage.read(id);
    const file = json ? parseCollageFile(json) : null;
    if (!file) return null;
    const copyId = crypto.randomUUID();
    const now = Date.now();
    const name = i18n.t("collages.copyName", { name: file.summary.name || i18n.t("collages.untitled") });
    await storage.write(
      copyId,
      JSON.stringify({ ...file, summary: { ...file.summary, name, createdAt: now, updatedAt: now } }),
    );
    bump();
    return copyId;
  });
}

export function renameCollage(name: string): void {
  const next = name.trim();
  if (next && next !== collageSession.getState().name) collageSession.setState({ name: next });
}

/** Apaga uma colagem salva. As fotos originais nunca são tocadas. */
export function deleteCollage(id: string): Promise<void> {
  return serial(async () => {
    if (collageSession.getState().id === id) await clearEditor();
    await (await getProjectStorage()).remove(id);
    bump();
  });
}

export interface CollageListItem extends CollageSummary {
  id: string;
}

/** Colagens salvas, da mais recente para a mais antiga. */
export async function listCollages(): Promise<CollageListItem[]> {
  const entries = await (await getProjectStorage()).list();
  return entries
    .flatMap((e) => {
      const summary = parseCollageSummary(e.summary);
      return summary ? [{ id: e.id, ...summary }] : [];
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

let uninstall: (() => void) | null = null;

/** Liga o salvamento automático aos stores da colagem (uma vez por sessão do app). */
export function installCollageAutosave(): void {
  if (uninstall || typeof window === "undefined") return;
  const onHide = () => void saveCollageNow();
  const onVisibility = () => {
    if (document.visibilityState === "hidden") void saveCollageNow();
  };
  const stops = [
    ...[collageMediaStore, collageBackdropStore].map((store) =>
      store.subscribe((s, p) => {
        if (s.order !== p.order || s.items !== p.items) scheduleSave();
      }),
    ),
    collageProjectStore.subscribe(scheduleSave),
    collageSession.subscribe((s, p) => {
      if (s.name !== p.name) scheduleSave();
    }),
  ];
  // Fechar a janela ou mandar o app para segundo plano: grava o que estiver pendente.
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", onVisibility);
  uninstall = () => {
    stops.forEach((stop) => stop());
    window.removeEventListener("pagehide", onHide);
    document.removeEventListener("visibilitychange", onVisibility);
    if (timer) clearTimeout(timer);
    uninstall = null;
  };
}

installCollageAutosave();

// Desenvolvimento: ao recarregar este módulo, a cópia antiga para de ouvir os stores
// (senão ela gravaria a colagem de novo, com o estado dela, como uma colagem extra).
import.meta.hot?.dispose(() => uninstall?.());
