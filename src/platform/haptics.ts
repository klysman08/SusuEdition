/**
 * Resposta tátil (Android). Usa a do sistema: respeita a preferência do usuário e o
 * motor de vibração do aparelho. Em qualquer outra plataforma não faz nada.
 */
import { callDevice } from "./device";

/** `tick`: passou por um corte · `snap`: grudou numa batida · `confirm`: ação concluída. */
export type Haptic = "tick" | "snap" | "confirm";

export function haptic(kind: Haptic): void {
  callDevice("device_haptic", { kind });
}
