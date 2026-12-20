/**
 * Botão/gesto Voltar do Android: fecha primeiro o que estiver aberto por cima
 * (diálogo, gaveta, menu, lista de opções, painel da ferramenta do editor).
 *
 * Com nada aberto, o comportamento nativo continua igual: volta para a tela anterior
 * (histórico do WebView) ou sai do app. Registrar `onBackButtonPress` desliga esse
 * comportamento, então o ouvinte só fica registrado enquanto há algo para fechar.
 */
import { getPlatform } from ".";

export interface BackListener {
  unregister(): Promise<void>;
}

/** Registra o ouvinte nativo do Voltar; `null` quando a plataforma não tem um. */
export type BackRegistrar = (onBack: (canGoBack: boolean) => void) => Promise<BackListener | null>;

export interface BackStack {
  /** Põe `close` no topo da pilha. Devolve a função que o tira (ao fechar/desmontar). */
  push(close: () => void): () => void;
  /** Quantos itens estão abertos (testes). */
  readonly size: number;
  /** Termina quando o registro nativo acompanha a pilha (testes). */
  settled(): Promise<void>;
}

export function createBackStack(register: BackRegistrar): BackStack {
  const stack: { close: () => void }[] = [];
  let listener: BackListener | null = null;
  /** Sem ouvinte nativo nesta plataforma: não tenta de novo. */
  let unsupported = false;
  let running: Promise<void> | null = null;

  const onBack = (canGoBack: boolean) => {
    const top = stack.at(-1);
    if (top) top.close();
    // Corrida rara (a pilha esvaziou antes do ouvinte sair): faz o que o nativo faria.
    else if (canGoBack) window.history.back();
  };

  const outOfSync = () => !unsupported && stack.length > 0 !== (listener !== null);

  // Registrar/remover é assíncrono: um laço só, até o estado nativo bater com a pilha.
  const loop = async () => {
    try {
      while (outOfSync()) {
        if (stack.length > 0) {
          listener = await register(onBack);
          if (!listener) unsupported = true;
        } else {
          const l = listener!;
          listener = null;
          await l.unregister();
        }
      }
    } catch (err) {
      console.warn("botão Voltar: falha ao registrar", err);
    }
  };

  const sync = (): Promise<void> => {
    // `.finally` roda sempre depois da atribuição (mesmo se o laço não esperar nada).
    // Algo pode ter aberto ou fechado entre o fim do laço e aqui: confere de novo.
    running ??= loop().finally(() => {
      running = null;
      if (outOfSync()) void sync();
    });
    return running;
  };

  return {
    push(close) {
      const entry = { close };
      stack.push(entry);
      void sync();
      return () => {
        const i = stack.lastIndexOf(entry);
        if (i >= 0) stack.splice(i, 1);
        void sync();
      };
    },
    get size() {
      return stack.length;
    },
    async settled() {
      while (running) await running;
    },
  };
}

const tauriRegistrar: BackRegistrar = async (onBack) => {
  if ((await getPlatform()) !== "android") return null;
  const { onBackButtonPress } = await import("@tauri-apps/api/app");
  return onBackButtonPress(({ canGoBack }) => onBack(canGoBack));
};

/** Pilha do app inteiro. */
export const backStack = createBackStack(tauriRegistrar);

/**
 * Fecha a camada do Radix que estiver por cima (diálogo, gaveta, menu, select) como
 * se fosse a tecla Esc: o Radix só fecha a de cima e respeita quem bloqueia o Esc
 * (ex.: uma exportação em andamento).
 */
export function dismissTopLayer(): void {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }),
  );
}
