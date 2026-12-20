import { describe, expect, it, vi } from "vitest";

import { createBackStack, dismissTopLayer, type BackRegistrar } from "./back-button";

/** Registro nativo de mentira: guarda o ouvinte ativo e conta registros/remoções. */
function fakeNative(delayMs = 0) {
  let onBack: ((canGoBack: boolean) => void) | null = null;
  const calls = { register: 0, unregister: 0 };
  const wait = () => new Promise((r) => setTimeout(r, delayMs));
  const register: BackRegistrar = async (handler) => {
    calls.register++;
    await wait();
    onBack = handler;
    return {
      async unregister() {
        calls.unregister++;
        await wait();
        onBack = null;
      },
    };
  };
  return {
    register,
    calls,
    press: (canGoBack = true) => onBack?.(canGoBack),
    get active() {
      return onBack !== null;
    },
  };
}

describe("botão Voltar", () => {
  it("só fica registrado enquanto há algo aberto, sem registrar de novo a cada camada", async () => {
    const native = fakeNative();
    const stack = createBackStack(native.register);
    expect(native.active).toBe(false);

    const popDialog = stack.push(() => {});
    const popMenu = stack.push(() => {});
    await stack.settled();
    expect(native.active).toBe(true);
    expect(native.calls.register).toBe(1);

    popMenu();
    await stack.settled();
    expect(native.active).toBe(true);

    popDialog();
    await stack.settled();
    expect(native.active).toBe(false);
    expect(native.calls).toEqual({ register: 1, unregister: 1 });
  });

  it("fecha só o que está por cima", async () => {
    const native = fakeNative();
    const stack = createBackStack(native.register);
    const closed: string[] = [];
    const popPanel = stack.push(() => closed.push("painel"));
    const popDialog = stack.push(() => closed.push("diálogo"));
    await stack.settled();

    native.press();
    expect(closed).toEqual(["diálogo"]);
    popDialog();
    native.press();
    expect(closed).toEqual(["diálogo", "painel"]);
    popPanel();
    await stack.settled();
    expect(native.active).toBe(false);
  });

  it("abrir e fechar antes do registro terminar não deixa o ouvinte preso", async () => {
    const native = fakeNative(5);
    const stack = createBackStack(native.register);
    const pop = stack.push(() => {});
    pop();
    stack.push(() => {})();
    await stack.settled();
    expect(stack.size).toBe(0);
    expect(native.active).toBe(false);
    expect(native.calls.register).toBe(native.calls.unregister);
  });

  it("sem Voltar nativo (desktop, navegador) não tenta registrar de novo", async () => {
    const register = vi.fn<BackRegistrar>(async () => null);
    const stack = createBackStack(register);
    stack.push(() => {})();
    stack.push(() => {});
    await stack.settled();
    expect(register).toHaveBeenCalledTimes(1);
  });

  it("Esc sintético chega a quem está com o foco, como uma tecla de verdade", () => {
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    const seen: string[] = [];
    document.addEventListener("keydown", (e) => seen.push(`${e.key}:${(e.target as HTMLElement).tagName}`), {
      capture: true,
      once: true,
    });
    dismissTopLayer();
    expect(seen).toEqual(["Escape:INPUT"]);
    input.remove();
  });
});
