import { describe, expect, it } from "vitest";

import { DEFAULT_TIMELINE_SETTINGS } from "@/engine/timeline";
import type { LibraryItem } from "@/features/media-library";

import { planFitAll } from "./fit-all";
import { computeTimeline } from "./timeline-input";

const music = { total: { mode: "music" }, overflow: "drop" } as const;

describe("planFitAll", () => {
  it("só encurta quando o trecho atual da música dá um tempo confortável", () => {
    const plan = planFitAll({
      count: 50,
      contentSec: 100,
      settings: music,
      selection: { inSec: 10, outSec: 70 },
      musicDurationSec: 240,
    });
    expect(plan).toEqual({ timeline: { total: { mode: "music" }, overflow: "fit" }, selection: null });
  });

  it("usa mais da música, sem passar do que as mídias pedem", () => {
    const base = { settings: music, selection: { inSec: 20, outSec: 80 }, musicDurationSec: 240 };
    expect(planFitAll({ ...base, count: 90, contentSec: 180 }).selection).toEqual({ inSec: 20, outSec: 200 });
    // A partir de 20 s faltaria música: recua o começo.
    expect(planFitAll({ ...base, count: 210, contentSec: 480 }).selection).toEqual({ inSec: 0, outSec: 240 });
  });

  it("com música curta demais, vale a soma das mídias", () => {
    const plan = planFitAll({
      count: 400,
      contentSec: 800,
      settings: music,
      selection: { inSec: 0, outSec: 60 },
      musicDurationSec: 90,
    });
    expect(plan.timeline.total).toEqual({ mode: "items" });
    expect(plan.selection).toBeNull();
  });

  it("respeita a duração personalizada quando ela dá conta", () => {
    const custom = (seconds: number) => ({ total: { mode: "custom", seconds }, overflow: "drop" }) as const;
    const base = { count: 40, contentSec: 80, selection: null, musicDurationSec: 0 };
    expect(planFitAll({ ...base, settings: custom(40) }).timeline).toEqual({
      total: { mode: "custom", seconds: 40 },
      overflow: "fit",
    });
    expect(planFitAll({ ...base, settings: custom(15) }).timeline.total).toEqual({ mode: "items" });
  });

  it("aplicado a 210 mídias, nenhuma fica de fora", () => {
    const order = Array.from({ length: 210 }, (_, i) => `m${i}`);
    const items = Object.fromEntries(
      order.map((id, i) => [
        id,
        {
          id,
          name: id,
          status: "ready",
          kind: i % 5 === 0 ? "video" : "image",
          meta: { width: 1080, height: 1920, rotation: 0, durationSec: i % 5 === 0 ? 4 : undefined },
        } as unknown as LibraryItem,
      ]),
    );
    const settings = { ...DEFAULT_TIMELINE_SETTINGS, total: { mode: "music" }, overflow: "drop" } as const;
    const selection = { inSec: 0, outSec: 60 };
    const before = computeTimeline(order, items, {}, settings, selection);
    expect(before.segments.length).toBeLessThan(40);
    const content = computeTimeline(order, items, {}, { ...settings, total: { mode: "items" } }, null);
    const plan = planFitAll({
      count: 210,
      contentSec: content.durationSec,
      settings,
      selection,
      musicDurationSec: 240,
    });
    const after = computeTimeline(order, items, {}, { ...settings, ...plan.timeline }, plan.selection ?? selection);
    expect(after.segments).toHaveLength(210);
    expect(after.durationSec).toBeCloseTo(240, 1);
  });
});
