// Monta timelines com as análises de `beat-eval.py` e mede onde os cortes caem na música.
// Uso: node scripts/bench/beat-cuts.mjs <pasta-de-trabalho>   (chamado por beat-eval.py --cuts)
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { createServer } from "vite";

const dir = process.argv[2];
const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
});
const { analyzeRhythm, buildTimeline, DEFAULT_TIMELINE_SETTINGS } = await vite.ssrLoadModule(
  "/src/engine/timeline/index.ts",
);

const CASES = [
  { name: "2 s dynamic", photo: 2, preset: "dynamic", flexibility: 0.6 },
  { name: "2 s steady", photo: 2, preset: "steady", flexibility: 0.3 },
  { name: "2 s bars", photo: 2, preset: "bars", flexibility: 0.6 },
  { name: "1,3 s dynamic", photo: 1.3, preset: "dynamic", flexibility: 0.6 },
  { name: "150 fotos em 80 s", photo: 2, count: 150, overflow: "fit", preset: "dynamic", flexibility: 0.6 },
];
const near = (list, t) => list.reduce((m, x) => Math.min(m, Math.abs(x - t)), Infinity);
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const pct = (v) => (Number.isNaN(v) ? "—" : `${Math.round(v * 100)}%`).padStart(7);

const results = JSON.parse(readFileSync(join(dir, "analysis.json"), "utf8")).filter((r) => r.path.endsWith(".wav"));
for (const c of CASES) {
  const all = [];
  const lines = [];
  for (const r of results) {
    const name = basename(r.path, ".wav");
    const truth = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
    const beatsPerBar = r.beatsPerBar ?? 4;
    const beats = analyzeRhythm(r.beats, { peaks: r.peaks, durationSec: r.durationSec, beatsPerBar });
    const music = { inSec: 0, outSec: Math.min(80, r.durationSec) };
    const items = Array.from({ length: c.count ?? 200 }, (_, i) => ({
      media: { id: `p${i}`, kind: "image", uri: "", name: "", width: 1, height: 1, rotation: 0 },
    }));
    const settings = {
      ...DEFAULT_TIMELINE_SETTINGS,
      photoDurationSec: c.photo,
      overflow: c.overflow ?? "drop",
      beatSync: { ...DEFAULT_TIMELINE_SETTINGS.beatSync, enabled: true, preset: c.preset, flexibility: c.flexibility },
    };
    const started = performance.now();
    const res = buildTimeline({ items, settings, music, beats });
    const ms = performance.now() - started;
    const cuts = res.segments.slice(1).map((s) => s.startSec);
    const T = truth.beats;
    const half = T.slice(1).map((t, i) => (t + T[i]) / 2);
    const strong = T.filter((_, i) => i % truth.perBar === 0 || (truth.perBar === 4 && i % 4 === 2));
    const inBeats = (a, b) => {
      const pos = (t) => {
        let k = T.findIndex((x) => x > t) - 1;
        k = Math.max(0, Math.min(T.length - 2, k < 0 ? T.length - 2 : k));
        return k + (t - T[k]) / (T[k + 1] - T[k]);
      };
      return pos(b) - pos(a);
    };
    const durs = cuts.slice(1).map((t, i) => inBeats(cuts[i], t));
    const musical = truth.perBar === 3 ? [0.5, 1, 3, 6] : [0.5, 1, 2, 4, 8];
    const density = (type) => {
      let n = 0;
      let sec = 0;
      truth.sections.forEach((s, i) => {
        const end = Math.min(music.outSec, truth.sections[i + 1]?.start ?? truth.end);
        if (s.name !== type || end <= s.start) return;
        sec += end - s.start;
        n += cuts.filter((t) => t >= s.start - 0.05 && t < end - 0.05).length;
      });
      return n / sec;
    };
    const m = {
      beat: mean(cuts.map((t) => +(near(T, t) <= 0.04))),
      half: mean(cuts.map((t) => +(Math.min(near(T, t), near(half, t)) <= 0.04))),
      strong: mean(cuts.map((t) => +(near(strong, t) <= 0.04))),
      down: mean(cuts.map((t) => +(near(truth.downbeats, t) <= 0.04))),
      musical: mean(durs.map((d) => +(Math.min(...musical.map((x) => Math.abs(x - d))) <= 0.12))),
      section: mean(
        truth.sections
          .filter((s) => s.start > 1 && s.start < music.outSec - 1)
          .map((s) => +(near(cuts, s.start) <= 0.06)),
      ),
      pace: density("chorus") / density("verse"),
      n: res.segments.length,
      ms,
    };
    all.push(m);
    lines.push(
      `  ${name.padEnd(11)}${["beat", "half", "strong", "down", "musical", "section"].map((k) => pct(m[k])).join("")}${m.pace.toFixed(2).padStart(7)}${String(m.n).padStart(5)}`,
    );
  }
  const avg = (k) => mean(all.map((m) => m[k]).filter((v) => Number.isFinite(v)));
  console.log(`\n${c.name.padEnd(13)}  batida  ½ bat.  forte comp.1 1/2/4/8  seção ritmo mídias`);
  if (process.argv.includes("--all") || process.env.ALL) console.log(lines.join("\n"));
  console.log(
    `  ${"média".padEnd(11)}${["beat", "half", "strong", "down", "musical", "section"].map((k) => pct(avg(k))).join("")}${avg("pace").toFixed(2).padStart(7)}   (${avg("ms").toFixed(1)} ms)`,
  );
}
await vite.close();
