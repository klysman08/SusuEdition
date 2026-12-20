import { useEffect, useLayoutEffect, useRef } from "react";

import { backStack } from "@/platform/back-button";

/**
 * Enquanto o componente está montado (e `enabled`), o Voltar do Android chama `close`
 * em vez de sair da tela. O mais recente fica por cima.
 */
export function useBackClose(close: () => void, enabled = true): void {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!enabled) return;
    return backStack.push(() => latest.current());
  }, [enabled]);
}
