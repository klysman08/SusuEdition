/**
 * Recursos do aparelho oferecidos pelo `DevicePlugin` (Android). Em qualquer outra
 * plataforma as chamadas não fazem nada: quem usa não precisa testar onde está rodando.
 */
import { getPlatform, isTauri } from "./index";

type Call = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

let connection: Promise<Call | null> | null = null;

async function connect(): Promise<Call | null> {
  if (!isTauri() || (await getPlatform()) !== "android") return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return (command, args) => invoke(command, args);
}

/** Chama um comando do aparelho; falha é só um recurso a menos, nunca um erro na tela. */
export function callDevice(command: string, args?: Record<string, unknown>): void {
  connection ??= connect().catch(() => null);
  void connection.then((call) => call?.(command, args)).catch(() => {});
}

/** Ícones das barras do sistema e fundo da janela acompanham o tema do app. */
export function setSystemAppearance(dark: boolean): void {
  callDevice("device_appearance", { dark });
}

export interface BackgroundTask {
  /** Andamento 0..1 (vai para a notificação, no máximo uma vez por segundo). */
  progress(fraction: number): void;
  /** Fim do trabalho. O resultado só vira notificação se o app estiver fora da tela. */
  end(result?: { title: string; text?: string }): void;
}

const PROGRESS_EVERY_MS = 1000;

/**
 * Trabalho longo que precisa continuar com a tela apagada ou outro app aberto. No Android
 * vira um serviço em primeiro plano com notificação de andamento; nos outros sistemas a
 * janela já continua trabalhando.
 */
export function startBackgroundTask(title: string): BackgroundTask {
  callDevice("device_task_start", { title });
  let last = -1;
  let at = 0;
  return {
    progress(fraction) {
      const percent = Math.min(100, Math.max(0, Math.floor(fraction * 100)));
      const now = performance.now();
      if (percent === last || now - at < PROGRESS_EVERY_MS) return;
      last = percent;
      at = now;
      callDevice("device_task_progress", { percent });
    },
    end(result) {
      callDevice("device_task_end", { ...result });
    },
  };
}

/**
 * Mantém a tela acesa até chamar a função devolvida. O navegador solta a trava quando o
 * app sai da tela: ao voltar, ela é pedida de novo.
 */
export function keepScreenOn(): () => void {
  let lock: WakeLockSentinel | null = null;
  let active = true;
  const request = async () => {
    if (!active || document.visibilityState !== "visible") return;
    try {
      const next = (await navigator.wakeLock?.request("screen")) ?? null;
      if (active) lock = next;
      else await next?.release();
    } catch {
      // Sem a trava (bateria baixa, por exemplo) o trabalho continua igual.
    }
  };
  const onVisible = () => void request();
  document.addEventListener("visibilitychange", onVisible);
  void request();
  return () => {
    active = false;
    document.removeEventListener("visibilitychange", onVisible);
    void lock?.release().catch(() => {});
    lock = null;
  };
}
