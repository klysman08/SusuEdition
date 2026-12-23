import { moveWithMusic } from "@/engine/audio";
import { createMediaLibraryStore } from "@/features/media-library";
import { createMusicStore } from "@/features/music";

import { createVideoProjectStore } from "./project-store";

/**
 * Estado do projeto de vídeo atual. Vive no módulo para sobreviver à navegação
 * entre páginas; salvar/reabrir e autosave ficam em `project-session.ts`.
 */
export const videoMediaStore = createMediaLibraryStore();

/** Música do projeto de vídeo atual (áudios, trechos e emendas). */
export const videoMusicStore = createMusicStore();

/** Formato, tempos, volumes e ajustes por mídia. */
export const videoProjectStore = createVideoProjectStore();

// Marcadores manuais acompanham o áudio em que foram postos (cortar, mover, repetir); a
// correção do tempo 1 vale para a primeira música. Ao reabrir um projeto os dois já vêm
// certos do arquivo, enquanto os áudios chegam um a um.
videoMusicStore.subscribe((s, p) => {
  if (s.restoring || p.restoring) return;
  const project = videoProjectStore.getState();
  if (s.parts !== p.parts && project.markers.length > 0) {
    const markers = moveWithMusic(project.markers, p.parts, s.parts);
    if (markers.join() !== project.markers.join()) videoProjectStore.setState({ markers });
  }
  const first = p.clips[0]?.track.id;
  if (first && s.clips.length > 0 && !s.clips.some((c) => c.track.id === first)) {
    const { beatSync } = project.timeline;
    if (beatSync.barShift) project.patchTimeline({ beatSync: { ...beatSync, barShift: undefined } });
  }
});
