import type { Selection } from "@/engine/audio";
import type { TimelineSettings } from "@/engine/timeline";

/** Com menos que isto por mídia o vídeo vira um borrão: vale mais alongar do que encurtar. */
const COMFORT_SEC = 0.8;
/** Mínimo aceito quando nem a música inteira dá o tempo confortável. */
const TIGHT_SEC = 0.5;

export interface FitAllPlan {
  timeline: Pick<TimelineSettings, "total" | "overflow">;
  /** Novo trecho da música; `null` = o trecho atual continua. */
  selection: Selection | null;
}

/**
 * Como fazer todas as mídias entrarem no vídeo mexendo o mínimo possível:
 *
 * 1. se cabem com um tempo confortável na duração atual, só encurta;
 * 2. senão usa mais da música (até ela inteira);
 * 3. se nem a música inteira basta, o vídeo passa a ter a soma das mídias.
 */
export function planFitAll(input: {
  /** Mídias prontas para uso. */
  count: number;
  /** Soma do tempo desejado de todas. */
  contentSec: number;
  settings: Pick<TimelineSettings, "total" | "overflow">;
  selection: Selection | null;
  musicDurationSec: number;
}): FitAllPlan {
  const { count, contentSec, settings, selection, musicDurationSec } = input;
  const fits = (sec: number, each: number) => sec >= Math.min(contentSec, count * each) - 1e-6;
  const { total } = settings;
  if (total.mode === "custom" && fits(total.seconds, COMFORT_SEC))
    return { timeline: { total, overflow: "fit" }, selection: null };
  if (!selection) return { timeline: { total: { mode: "items" }, overflow: "fit" }, selection: null };

  const music = { total: { mode: "music" }, overflow: "fit" } as const;
  if (total.mode === "music" && fits(selection.outSec - selection.inSec, COMFORT_SEC))
    return { timeline: music, selection: null };
  const lengthSec = Math.min(musicDurationSec, contentSec);
  if (!fits(lengthSec, TIGHT_SEC)) return { timeline: { total: { mode: "items" }, overflow: "fit" }, selection: null };
  // Mantém o começo escolhido; só recua se a música acabaria antes.
  const inSec = Math.max(0, Math.min(selection.inSec, musicDurationSec - lengthSec));
  return { timeline: music, selection: { inSec, outSec: inSec + lengthSec } };
}
