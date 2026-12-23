import { defaultSelection, type MusicJoin, type Selection } from "@/engine/audio";
import { errorMessage } from "@/lib/errors";
import { releaseMedia, type MediaBackend, type PickedMedia, type RegisterOutcome } from "@/platform/media";

import { analyzeAudioWithFallback } from "./audio-fallback";
import { createClip, isReady, type MusicClip, type MusicStore } from "./store";

export type LoadMusicResult = "ok" | "cancelled" | "unsupported" | "error";

/** Onde o áudio escolhido entra: no fim da faixa, no lugar de um deles ou de todos. */
export type MusicPlacement = "append" | "replaceAll" | { replace: string };

export interface MusicSourceFile {
  id: string;
  name: string;
  uri?: string;
  size: number;
  /** `unknown`: o conteúdo não foi reconhecido, só decodificando para saber. */
  kind: "audio" | "video" | "unknown";
}

/** O pior resultado de vários arquivos: é o que a tela avisa (os que deram certo já entraram). */
function worst(results: readonly LoadMusicResult[]): LoadMusicResult {
  for (const r of ["error", "unsupported", "ok"] as const) if (results.includes(r)) return r;
  return "cancelled";
}

/**
 * Registra os arquivos escolhidos e analisa (waveform + batidas). Os nomes aparecem na
 * hora; cada áudio entra na música quando a análise dele termina.
 */
export async function loadMusic(
  store: MusicStore,
  backend: MediaBackend,
  picked: PickedMedia[],
  placement: MusicPlacement = "append",
): Promise<LoadMusicResult> {
  if (picked.length === 0) return "cancelled";
  const outcomes = await backend.register(picked);
  const files = outcomes.flatMap((o): MusicSourceFile[] =>
    o.status === "ok" && o.kind !== "image" ? [{ ...o, kind: o.kind }] : [],
  );
  const refused = outcomes.map((o): LoadMusicResult =>
    o.status === "error" ? "error" : o.kind === "image" ? "unsupported" : "ok",
  );
  const images = outcomes.flatMap((o) => (o.status === "ok" && o.kind === "image" ? [o.id] : []));
  if (images.length > 0) void releaseMedia(images);
  if (files.length === 0) return worst(refused);
  return worst([...refused, await addMusicFiles(store, backend, files, placement)]);
}

/**
 * Põe na música arquivos que já estão registrados — por exemplo, a trilha de áudio de um
 * vídeo do projeto.
 */
export async function addMusicFiles(
  store: MusicStore,
  backend: MediaBackend,
  files: readonly MusicSourceFile[],
  placement: MusicPlacement = "append",
): Promise<LoadMusicResult> {
  const { clips: before } = store.getState();
  const replaced = typeof placement === "object" ? before.find((c) => c.clipId === placement.replace) : undefined;
  const added = files.map((f, i) =>
    createClip(
      { id: f.id, name: f.name, uri: f.uri, size: f.size, url: backend.mediaUrl(f.id) },
      i === 0 && replaced ? { join: replaced.join } : {},
    ),
  );
  store
    .getState()
    .setClips(
      placement === "replaceAll"
        ? added
        : replaced
          ? before.flatMap((c) => (c === replaced ? added : [c]))
          : [...before, ...added],
    );
  const gone = placement === "replaceAll" ? before : replaced ? [replaced] : [];
  if (gone.length > 0) void releaseMedia(gone.map((c) => c.track.id));

  // Um de cada vez: decodificar várias músicas inteiras juntas pesa na memória do celular.
  const results: LoadMusicResult[] = [];
  for (const [i, clip] of added.entries()) results.push(await analyzeClip(store, backend, clip, files[i]!.kind, null));
  return worst(results);
}

/** Áudio da música de um projeto salvo. */
export interface SavedMusicClip {
  id: string;
  uri: string;
  name: string;
  size: number;
  selection: Selection | null;
  join?: MusicJoin;
}

/**
 * Reabre a música de um projeto salvo pelos caminhos guardados (a análise vem do cache,
 * então costuma ser imediato). Um áudio cujo arquivo sumiu continua na lista, com erro,
 * para ser trocado sem perder a posição.
 */
export async function restoreMusic(
  store: MusicStore,
  backend: MediaBackend,
  saved: { clips: readonly SavedMusicClip[]; snapToBeats: boolean },
  /** `false` se o projeto foi trocado enquanto os arquivos eram reabertos. */
  isCurrent: () => boolean = () => true,
): Promise<LoadMusicResult> {
  const clips = saved.clips.map(({ id, name, uri, size, selection, join }) =>
    // O trecho fica guardado mesmo se o arquivo sumiu: salvar de novo não o perde.
    createClip({ id, name, uri, size, url: "" }, { selection, ...(join ? { join } : {}) }),
  );
  store.getState().setSnapToBeats(saved.snapToBeats);
  store.getState().setClips(clips, true);
  try {
    const outcomes = await backend.reopen(saved.clips.map(({ id, uri }) => ({ id, uri })));
    const results: LoadMusicResult[] = [];
    for (const [i, clip] of clips.entries()) {
      if (!isCurrent()) return "cancelled";
      results.push(await reopenClip(store, backend, clip, outcomes[i], saved.clips[i]!.selection));
    }
    return isCurrent() ? worst(results) : "cancelled";
  } finally {
    if (isCurrent()) store.getState().setClips(store.getState().clips, false);
  }
}

async function reopenClip(
  store: MusicStore,
  backend: MediaBackend,
  clip: MusicClip,
  outcome: RegisterOutcome | undefined,
  selection: Selection | null,
): Promise<LoadMusicResult> {
  if (!outcome || outcome.status === "error") {
    store.getState().patchClip(clip.clipId, { status: "error", error: outcome?.error });
    return "error";
  }
  const { id, size, kind } = outcome;
  // O nome guardado pode ser o de uma versão antiga, que não sabia lê-lo no Android.
  const track = { ...clip.track, id, name: outcome.name, size, url: backend.mediaUrl(id) };
  store.getState().patchClip(clip.clipId, { track });
  return analyzeClip(store, backend, { ...clip, track }, kind === "image" ? "unknown" : kind, selection);
}

/** Analisa o áudio e o põe na música. `selection`: trecho salvo (senão, o sugerido). */
async function analyzeClip(
  store: MusicStore,
  backend: MediaBackend,
  clip: MusicClip,
  kind: MusicSourceFile["kind"],
  selection: Selection | null,
): Promise<LoadMusicResult> {
  const { clipId, track } = clip;
  const alive = () => store.getState().clips.some((c) => c.clipId === clipId);
  if (!alive()) return "cancelled";
  try {
    const known = store.getState().clips.find((c) => c.track.id === track.id && isReady(c));
    const analysis =
      known?.analysis ?? (await analyzeAudioWithFallback(backend, track.id, kind === "video" ? "video" : "audio"));
    // Tirado da faixa enquanto analisava.
    if (!alive()) return "cancelled";
    const { durationSec, beats } = analysis;
    const fits = selection && selection.outSec <= durationSec + 0.05;
    store.getState().patchClip(clipId, {
      status: "ready",
      analysis,
      selection: fits
        ? { ...selection, outSec: Math.min(selection.outSec, durationSec) }
        : defaultSelection(durationSec, beats),
      // O arquivo pode ter virado uma cópia WAV (navegador: outra URL de blob).
      track: { ...track, url: backend.mediaUrl(track.id) },
    });
    return "ok";
  } catch (err) {
    if (!alive()) return "cancelled";
    if (kind === "unknown") {
      // Não era áudio: nada a mostrar além do aviso.
      store.getState().removeClip(clipId);
      void releaseMedia([track.id]);
      return "unsupported";
    }
    store.getState().patchClip(clipId, { status: "error", error: errorMessage(err) });
    return "error";
  }
}

/** Tira um áudio da música e libera o arquivo (se nada mais no projeto o usa). */
export function removeMusicClip(store: MusicStore, clipId: string): void {
  const clip = store.getState().clips.find((c) => c.clipId === clipId);
  if (!clip) return;
  store.getState().removeClip(clipId);
  void releaseMedia([clip.track.id]);
}
