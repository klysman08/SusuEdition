// Benchmark no Android real, via adb + Chrome DevTools Protocol (ver scripts/bench/README.md).
// Uso: node scripts/bench/android-bench.mjs <cenário...> [--serial=<adb>] [--out=<pasta>] [--dir=<mídias no aparelho>] [--pkg=<pacote>]
// Cenários: import · play · scroll · edit · export (na ordem pedida; `import` abre um projeto novo).
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { connect } from "./cdp.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const steps = args.filter((a) => !a.startsWith("--"));
const PKG = opt("pkg", "com.klysman.susuedition");
const DIR = opt("dir", "/data/local/tmp/susu-bench");
const OUT = opt("out", ".");
const PORT = Number(opt("port", "9444"));
const SECONDS = Number(opt("seconds", "12"));
const QUALITY = opt("quality", "1080p");
/** Encerra a exportação depois de N segundos (mede a velocidade sem esperar o vídeo todo). 0 = até o fim. */
const EXPORT_LIMIT = Number(opt("export-limit", "40"));

const ADB = opt(
  "adb",
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android/Sdk/platform-tools/adb.exe") : "adb",
);
const serial = opt("serial", "");
const adb = (...a) => execFileSync(ADB, [...(serial ? ["-s", serial] : []), ...a], { encoding: "utf8" });
const shell = (cmd) => adb("shell", cmd).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pid = shell(`pidof ${PKG}`).split(/\s+/)[0];
if (!pid) throw new Error("abra o app no aparelho antes (build de depuração)");
adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
mkdirSync(OUT, { recursive: true });
const c = await connect(PORT);

/** Memória do app + WebView (processo de renderização), em MB. */
function memory() {
  const pss = (name) =>
    Number(/TOTAL PSS:\s+(\d+)/.exec(shell(`dumpsys meminfo ${name} 2>/dev/null`))?.[1] ?? 0) / 1024;
  // Cada app com WebView tem o seu processo de página: só interessa o deste.
  const renderer = shell("ps -A -o PID,NAME")
    .split("\n")
    .map((l) => l.trim().split(/\s+/))
    .filter(([, name]) => name?.startsWith(`${PKG}:`) && name.includes("sandboxed"))
    .map(([pid]) => pid);
  return { appMB: Math.round(pss(PKG)), rendererMB: Math.max(0, ...renderer.map((p) => Math.round(pss(p)))) };
}

/** Roda `body` medindo quadros, tarefas longas e o trabalho da thread principal. */
async function measure(body, seconds) {
  const metrics = async () => {
    const m = (await c.send("Performance.getMetrics")).result.metrics;
    return Object.fromEntries(m.map((x) => [x.name, x.value]));
  };
  await c.send("Performance.enable");
  const before = await metrics();
  const res = await c.ev(`(async () => {
    const long = [];
    const obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration))));
    obs.observe({ type: "longtask" });
    const gaps = []; let run = true; let last = performance.now();
    const tick = () => { const n = performance.now(); gaps.push(n - last); last = n; if (run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const t0 = performance.now();
    const extra = await (async () => { ${body} })();
    const sec = (performance.now() - t0) / 1000;
    run = false; obs.disconnect();
    gaps.sort((a, b) => a - b);
    return { sec: +sec.toFixed(1), fps: Math.round(gaps.length / sec), p95FrameMs: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0),
      worstFrameMs: Math.round(gaps.at(-1) ?? 0), longTasks: long.length, longTotalMs: long.reduce((a, b) => a + b, 0), ...extra };
  })()`);
  const after = await metrics();
  const busy = (k) => Math.round(((after[k] - before[k]) / Math.max(0.1, res.sec ?? seconds)) * 100);
  return {
    ...res,
    mainThreadPct: busy("TaskDuration"),
    scriptPct: busy("ScriptDuration"),
    layoutPct: busy("LayoutDuration") + busy("RecalcStyleDuration"),
    domNodes: after.Nodes,
    heapMB: Math.round(after.JSHeapUsedSize / 1048576),
  };
}

/** Conta quantos quadros da prévia saíram com a miniatura no lugar da foto nítida. */
const WATCH_BLUR = `
  const p = window.__susuPreview; const cache = p.images; const orig = cache.get.bind(cache);
  let sharp = 0, blurry = 0, blank = 0;
  cache.get = (req, target, priority, ...rest) => {
    const bmp = orig(req, target, priority, ...rest);
    if (priority && !req.id.endsWith(":thumb")) {
      const e = cache.entries.get(req.id);
      if (!bmp) blank++; else if (e?.full && bmp === e.full) sharp++; else blurry++;
    }
    return bmp;
  };`;

const run = {
  async import() {
    const files = shell(`ls ${DIR}`)
      .split("\n")
      .map((f) => f.trim());
    const media = files.filter((f) => !f.endsWith(".mp3")).map((f) => `${DIR}/${f}`);
    const music = files.find((f) => f.endsWith(".mp3"));
    await c.ev(`location.hash = "#/video-maker"; new Promise(r => setTimeout(r, 1200))`);
    // Nunca esvazia um projeto aberto: o salvamento automático gravaria o vazio por cima dele.
    if (await c.ev(`window.__susu.store.getState().order.length`))
      throw new Error("há um projeto aberto: feche o app (am force-stop) e abra de novo antes do import");
    const r = await measure(
      `const s = window.__susu.store; const t0 = performance.now(); let first = null, shown = null;
       const un = s.subscribe((st) => {
         if (shown === null && st.order.length) shown = performance.now() - t0;
         if (first === null && st.order.some((id) => st.items[id].status === "ready")) first = performance.now() - t0;
       });
       await window.__susu.importPaths(${JSON.stringify(media)}); un();
       const st = s.getState(); const status = {};
       for (const id of st.order) status[st.items[id].status] = (status[st.items[id].status] ?? 0) + 1;
       return { items: st.order.length, status, shownMs: Math.round(shown), firstReadyMs: Math.round(first) };`,
      30,
    );
    console.log("import", JSON.stringify(r), JSON.stringify(memory()));
    if (music) {
      // Os ganchos da música só existem com o painel dela montado.
      await c.ev(`(async () => {
        if (!window.__susuMusic) [...document.querySelectorAll("nav button")].find(b => /Música|Music/.test(b.textContent))?.click();
        for (let i = 0; i < 40 && !window.__susuMusic; i++) await new Promise(r => setTimeout(r, 100));
      })()`);
      const t0 = Date.now();
      await c.ev(`window.__susuMusic.loadPath(${JSON.stringify(`${DIR}/${music}`)})`);
      console.log("música", Date.now() - t0, "ms");
      await c.ev(`[...document.querySelectorAll("nav button[aria-pressed=true]")].at(-1)?.click()`);
    }
  },

  async play() {
    await c.ev(`window.__susuPreview.seek(0); new Promise(r => setTimeout(r, 1200))`);
    const r = await measure(
      `${WATCH_BLUR}
       p.play(); await new Promise(r => setTimeout(r, ${SECONDS * 1000})); p.pause();
       const at = p.state.timeSec; delete cache.get;
       const n = sharp + blurry + blank;
       return { videoSec: +at.toFixed(1), sharpPct: Math.round(sharp / Math.max(1, n) * 100), blurryPct: Math.round(blurry / Math.max(1, n) * 100) };`,
      SECONDS,
    );
    console.log("play", JSON.stringify(r), JSON.stringify(memory()));
  },

  /** Toques reais (adb) arrastando a faixa do tempo para os dois lados. */
  async scroll() {
    const box = await c.ev(`(() => { const el = [...document.querySelectorAll('[role=group][tabindex="0"]')].at(-1);
      const r = el.getBoundingClientRect(); const k = devicePixelRatio;
      return { l: Math.round((r.left + 40) * k), r: Math.round((r.right - 40) * k), y: Math.round((r.top + 50) * k) }; })()`);
    const swipe = (from, to) => `input swipe ${from} ${box.y} ${to} ${box.y} 90`;
    const seq = [...Array(5).fill(swipe(box.r, box.l)), ...Array(5).fill(swipe(box.l, box.r))].join("; sleep 0.35; ");
    const fingers = new Promise((res, rej) => {
      execFile(ADB, [...(serial ? ["-s", serial] : []), "shell", `sleep 0.3; ${seq}`], (e) => (e ? rej(e) : res()));
    });
    const r = await measure(`await new Promise(r => setTimeout(r, 7000)); return {};`, 7);
    await fingers;
    console.log("scroll", JSON.stringify(r));
  },

  /** Arrasta um controle de duração: cada passo recalcula a timeline inteira. */
  async edit() {
    const r = await measure(
      `const s = window.__susuProject?.getState?.(); if (!s) return { skipped: "sem __susuProject" };
       const base = s.timeline.photoDurationSec; const t = [];
       for (let i = 0; i < 40; i++) {
         const t0 = performance.now(); window.__susuProject.getState().patchTimeline({ photoDurationSec: 1 + (i % 20) / 10 });
         await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); t.push(performance.now() - t0);
       }
       window.__susuProject.getState().patchTimeline({ photoDurationSec: base }); t.sort((a, b) => a - b);
       return { editMedianMs: Math.round(t[20]), editWorstMs: Math.round(t.at(-1)) };`,
      3,
    );
    console.log("edit", JSON.stringify(r));
  },

  async export() {
    // Troca o "Salvar como" do sistema por um arquivo no cache do app (sem tocar na galeria).
    await c.ev(`(() => { if (window.__benchIpc) return; const real = window.ipc; window.__benchIpc = true;
      window.ipc = { postMessage: (d) => { const m = JSON.parse(d);
        if (m.cmd === "plugin:dialog|save") return void setTimeout(() => window.__TAURI_INTERNALS__.runCallback(m.callback, "file:///data/user/0/${PKG}/cache/bench-export.mp4"));
        real.postMessage(d); } }; })()`);
    const click = (re, sel = "button") =>
      c.ev(`(async () => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(b => ${re}.test(b.textContent.trim())).at(-1);
        if (!b) return false; b.click(); await new Promise(r => setTimeout(r, 500)); return true; })()`);
    await click("/^(Exportar|Export)$/");
    await click(`/^${QUALITY}$/i`, "[role=radio]");
    if (!(await click("/^(Exportar vídeo|Export video)$/"))) throw new Error("botão de exportar não encontrado");
    const t0 = Date.now();
    let text = "";
    let peak = { appMB: 0, rendererMB: 0 };
    let frames = [0, 0];
    for (;;) {
      await sleep(2000);
      text = (await c.ev(`document.querySelector('[role=dialog]')?.innerText ?? ''`)).replace(/\n+/g, " | ");
      const m =
        /([\d.,]+)\s*(?:de|of|\/)\s*([\d.,]+)\s*(?:quadros|frames)/i.exec(text) ??
        /(?:Quadro|Frame)\s*([\d.,]+)\D+([\d.,]+)/i.exec(text);
      if (m) frames = [m[1], m[2]].map((v) => Number(v.replace(/\D/g, "")));
      const mem = memory();
      peak = { appMB: Math.max(peak.appMB, mem.appMB), rendererMB: Math.max(peak.rendererMB, mem.rendererMB) };
      if (/pronto|ready|Não foi|failed|cancelad/i.test(text)) break;
      if (EXPORT_LIMIT > 0 && Date.now() - t0 > EXPORT_LIMIT * 1000) break;
    }
    const sec = (Date.now() - t0) / 1000;
    console.log(
      "export",
      JSON.stringify({ quality: QUALITY, sec: +sec.toFixed(1), frames, fps: +(frames[0] / sec).toFixed(1), ...peak }),
    );
    console.log("  ", text.slice(0, 260));
    // Onde o laço da exportação esperou (ms); só existe em builds com VITE_SUSU_DEBUG=1.
    const waits = await c.ev(`JSON.stringify(window.__susuExportWaits ?? null)`);
    if (waits !== "null") console.log("   esperas (ms)", waits);
    if (EXPORT_LIMIT > 0) await click("/^(Cancelar|Cancel)/", "[role=dialog] button");
    await sleep(1200);
    await click("/^(Fechar|Close)$/", "[role=dialog] button");
    shell(`run-as ${PKG} rm -f cache/bench-export.mp4`);
  },
};

for (const s of steps) {
  if (!run[s]) throw new Error(`cenário desconhecido: ${s}`);
  await run[s]();
}
if (c.errors.length) console.log("erros no console:", c.errors.slice(0, 6));
c.close();
