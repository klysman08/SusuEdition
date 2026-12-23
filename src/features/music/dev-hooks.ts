import { getMediaBackend, type PickedMedia } from "@/platform/media";

import { loadMusic } from "./load-music";
import type { MusicStore } from "./store";

declare global {
  interface Window {
    __susuMusic?: {
      store: MusicStore;
      /** Carrega um caminho local (app nativo) sem abrir o seletor — testes E2E. */
      loadPath: (path: string) => Promise<string>;
      /** Carrega uma URL (modo navegador). */
      loadUrl: (url: string) => Promise<string>;
      /** Como `loadPath`/`loadUrl`, mas acrescenta à música em vez de trocar. */
      addPath: (path: string) => Promise<string>;
      addUrl: (url: string) => Promise<string>;
    };
  }
}

const enabled = import.meta.env.DEV || import.meta.env.VITE_SUSU_DEBUG === "1";

export function installMusicDevHooks(store: MusicStore): () => void {
  if (!enabled) return () => {};
  const run = async (picked: PickedMedia[], add = false) =>
    loadMusic(store, await getMediaBackend(), picked, add ? "append" : "replaceAll");
  const fetched = async (url: string): Promise<PickedMedia[]> => {
    const blob = await (await fetch(url)).blob();
    const name = url.split("/").pop() ?? "music";
    return [{ type: "web", file: new File([blob], name, { type: blob.type, lastModified: Date.now() }) }];
  };
  window.__susuMusic = {
    store,
    loadPath: (path) => run([{ type: "native", uri: path }]),
    loadUrl: async (url) => run(await fetched(url)),
    addPath: (path) => run([{ type: "native", uri: path }], true),
    addUrl: async (url) => run(await fetched(url), true),
  };
  return () => {
    delete window.__susuMusic;
  };
}
