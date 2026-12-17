import { useSyncExternalStore } from "react";

/** Tela larga (painel ao lado do palco nos editores). */
export const isWideScreen = () => typeof matchMedia === "function" && matchMedia("(min-width: 1024px)").matches;

const COARSE = "(pointer: coarse)";

function subscribeCoarse(cb: () => void) {
  if (typeof matchMedia !== "function") return () => {};
  const mq = matchMedia(COARSE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** Toque como entrada principal (celular, tablet): mesma condição do `pointer-coarse:` do Tailwind. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarse,
    () => typeof matchMedia === "function" && matchMedia(COARSE).matches,
    () => false,
  );
}
