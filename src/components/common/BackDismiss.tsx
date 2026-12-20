import { useEffect, useRef } from "react";

import { backStack, dismissTopLayer } from "@/platform/back-button";

/**
 * Dentro do conteúdo de um diálogo, gaveta, menu ou select do Radix: enquanto ele
 * está aberto, o Voltar do Android o fecha (como o Esc) em vez de sair da tela.
 *
 * O Select fechado monta os filhos num fragmento fora da página (para conhecer as
 * opções): só conta quando o marcador está de fato no documento.
 */
export function BackDismiss() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ref.current?.isConnected) return;
    return backStack.push(dismissTopLayer);
  }, []);
  return <span ref={ref} hidden aria-hidden data-back-dismiss="" />;
}
