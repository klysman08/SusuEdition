"""Mede a sincronia com a música contra gabarito conhecido.

Sintetiza músicas de vários estilos (batidas, compassos e seções exatos), analisa com o
mesmo código do app (`cargo run --example analyze_audio`) e compara. Com `--cuts`, também
monta timelines (`beat-cuts.mjs`) e mede onde os cortes caem.

    python scripts/bench/beat-eval.py <pasta-de-trabalho> [--formats wav,mp3,m4a] [--cuts]

Precisa de numpy, scipy e ffmpeg.
"""
import argparse
import json
import subprocess
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
# Release sem LTO: o resultado é o mesmo e recompila em segundos.
FAST_BUILD = ["--config", "profile.release.lto=false", "--config", "profile.release.codegen-units=16", "--config", "profile.release.incremental=true", "--target-dir", str(Path(__file__).resolve().parents[2] / "src-tauri/target/bench")]
ROOT = Path(__file__).resolve().parents[2]
rng = np.random.default_rng(7)


def band(x, lo, hi):
    if lo and hi:
        sos = butter(2, [lo, hi], "band", fs=SR, output="sos")
    elif lo:
        sos = butter(2, lo, "high", fs=SR, output="sos")
    else:
        sos = butter(2, hi, "low", fs=SR, output="sos")
    return sosfilt(sos, x)


def t_axis(sec):
    return np.arange(int(sec * SR)) / SR


def kick():
    t = t_axis(0.28)
    phase = 2 * np.pi * np.cumsum(48 + 110 * np.exp(-t * 38)) / SR
    return np.sin(phase) * np.exp(-t * 13) + 0.25 * band(rng.normal(size=t.size), 1500, None) * np.exp(-t * 300)


def snare():
    t = t_axis(0.22)
    noise = band(rng.normal(size=t.size), 900, 9000) * np.exp(-t * 19)
    return 0.8 * noise + 0.6 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 26)


def hat(open_=False):
    t = t_axis(0.3 if open_ else 0.06)
    return 0.5 * band(rng.normal(size=t.size), 7000, None) * np.exp(-t * (11 if open_ else 70))


def tom(freq=110):
    t = t_axis(0.22)
    return np.sin(2 * np.pi * np.cumsum(freq * (1 + 0.6 * np.exp(-t * 40))) / SR) * np.exp(-t * 16)


def saw(freq, sec, partials=12):
    t = t_axis(sec)
    x = sum(np.sin(2 * np.pi * freq * k * t + k) / k for k in range(1, partials + 1) if freq * k < 9000)
    env = np.minimum(1, t / 0.01) * np.minimum(1, (sec - t) / 0.03).clip(0)
    return x * env


def pluck(freq, sec):
    t = t_axis(sec)
    x = sum(np.sin(2 * np.pi * freq * k * t) / k**1.3 for k in range(1, 9) if freq * k < 9000)
    return x * np.exp(-t * 5) * np.minimum(1, t / 0.003)


CHORDS = [(0, 3, 7), (-4, 0, 3), (3, 7, 10), (-2, 2, 5)]  # i VI III VII em lá menor
A2 = 110.0


def note(semi):
    return A2 * 2 ** (semi / 12)


# Padrões por compasso: (posição em batidas a partir de 0, volume).
P = lambda *xs: [(x, 1.0) if not isinstance(x, tuple) else x for x in xs]
eighths = lambda v=0.5, n=4: [(i / 2, v * (1 if i % 2 == 0 else 0.7)) for i in range(n * 2)]
sixteenths = lambda v=0.45, n=4: [(i / 4, v * (1 if i % 4 == 0 else 0.65)) for i in range(n * 4)]

STYLES = {
    "house": dict(bpm=124, kick=P(0, 1, 2, 3), snare=[(1, 0.6), (3, 0.6)], open=[(i + 0.5, 1.1) for i in range(4)], bass="off", pad=0.5),
    "pop": dict(bpm=100, kick=P(0, 2, (2.5, 0.8)), snare=P(1, 3), hat=eighths(), bass="root", pad=0.6),
    "rock": dict(bpm=142, kick=P(0, (1.5, 0.8), 2), snare=[(1, 1.4), (3, 1.4)], hat=eighths(0.7), bass="eighth", pad=0.8),
    "trap": dict(bpm=140, kick=P(0, (0.75, 0.7), (2.5, 0.8)), snare=[(2, 1.3)], hat=sixteenths(0.6), bass="long", pad=0.4),
    "funk": dict(bpm=130, kick=P(0, (1.5, 0.9), (2, 0.6)), tom=P((0.75, 0.9), (1.5, 0.8), (2.75, 1), (3.5, 0.9)), snare=[(3, 0.9), (1, 0.7)], hat=eighths(0.3), bass="none", pad=0.3),
    "reggaeton": dict(bpm=95, kick=P(0, 1, 2, 3), snare=P((0.75, 0.9), (1.5, 0.9), (2.75, 0.9), (3.5, 0.9)), hat=eighths(0.35), bass="root", pad=0.5),
    "ballad": dict(bpm=72, kick=[(0, 0.6), (2, 0.5)], snare=[(1, 0.4), (3, 0.4)], hat=[], bass="long", pad=0.7, arp=0.7, quiet_verse=True),
    "dnb": dict(bpm=174, kick=P(0, (2.5, 0.9)), snare=[(1, 1.2), (3, 1.2)], hat=eighths(0.6), bass="long", pad=0.4),
    "baiao": dict(bpm=112, kick=P(0, (0.75, 0.8), 2, (2.75, 0.8)), snare=[(1.5, 0.5), (3.5, 0.5)], hat=[(i / 4, 0.8 if i % 4 == 2 else 0.35) for i in range(16)], bass="root", pad=0.6),
    "acoustic": dict(bpm=108, kick=[], snare=[], hat=[], bass="none", pad=0.0, strum=P(0, (1, 0.7), (1.5, 0.5), (2.5, 0.6), (3, 0.8), (3.5, 0.5))),
    "drift": dict(bpm=118, drift=0.05, jitter=0.008, kick=P(0, 2), snare=P(1, 3), hat=eighths(0.5), bass="root", pad=0.6),
    "slowjam": dict(bpm=84, kick=P(0, (1.75, 0.7), (2.5, 0.8)), snare=P(1, 3), hat=sixteenths(0.4), bass="root", pad=0.6, swing=0.08),
    "waltz": dict(bpm=150, per_bar=3, kick=P(0), snare=[(1, 0.4), (2, 0.4)], hat=[], bass="root", pad=0.6),
}
# (nome, compassos, volume, camadas)
FORM = [
    ("intro", 4, 0.45, "pad hat"),
    ("verse", 8, 0.6, "drums bass"),
    ("chorus", 8, 1.0, "drums bass pad lead"),
    ("verse", 8, 0.6, "drums bass"),
    ("chorus", 8, 1.0, "drums bass pad lead"),
    ("break", 4, 0.35, "pad"),
    ("chorus", 8, 1.0, "drums bass pad lead"),
]


def synth(name, seed=0):
    global rng
    rng = np.random.default_rng(zlib.crc32(name.encode()) + seed)
    st = dict(STYLES[name])
    if seed:
        # Outra versão da música: andamento, volumes e intensidade das partes diferentes.
        st["bpm"] = round(st["bpm"] * rng.uniform(0.88, 1.12), 1)
        for key in ("kick", "snare", "tom", "hat", "open"):
            gain = rng.uniform(0.7, 1.3)
            st[key] = [(p, v * gain) for p, v in st.get(key) or []]
        st["pad"] *= rng.uniform(0.6, 1.4)
    per_bar = st.get("per_bar", 4)
    bars = sum(f[1] for f in FORM)
    # Tempo de cada batida (com deriva lenta em "drift").
    n = bars * per_bar + 1
    period = 60 / st["bpm"] * (1 + st.get("drift", 0) * np.sin(np.arange(n) / 23))
    beat_t = 0.31 + np.concatenate([[0], np.cumsum(period)[:-1]])
    at = lambda b: float(np.interp(b, np.arange(n), beat_t))
    out = np.zeros(int((beat_t[-1] + 1.5) * SR))
    drums = np.zeros_like(out)

    def put(buf, x, b, gain):
        s = int((at(b) + rng.normal(0, st.get("jitter", 0.002))) * SR)
        if s < 0 or s >= buf.size:
            return
        e = min(buf.size, s + x.size)
        buf[s:e] += x[: e - s] * gain

    bar = 0
    sections = []
    for sec, length, vol, layers in FORM:
        sections.append((sec, at(bar * per_bar)))
        for b in range(bar, bar + length):
            b0 = b * per_bar
            chord = CHORDS[(b - bar) % 4]
            blen = at(min(n - 1, b0 + per_bar)) - at(b0)
            if "drums" in layers:
                q = 0.35 if st.get("quiet_verse") and sec == "verse" else 1
                swing = lambda p: p + (st.get("swing", 0) if abs(p * 4 % 2 - 1) < 1e-6 else 0)
                for key, make, g in [("kick", kick, 0.95), ("snare", snare, 0.75), ("tom", tom, 0.7), ("hat", hat, 0.55)]:
                    for p, v in st.get(key, []):
                        put(drums, make(), b0 + swing(p), g * v * vol * q)
                for p, v in st.get("open", []):
                    put(drums, hat(True), b0 + p, 0.6 * v * vol)
            elif "hat" in layers:
                for p, v in st.get("hat", []) or []:
                    put(drums, hat(), b0 + p, 0.5 * v * vol)
            if "bass" in layers and st["bass"] != "none":
                f = note(chord[0] - 12)
                pat = {"root": [(0, 1.8), (2, 1.8)], "eighth": [(i / 2, 0.45) for i in range(8)], "long": [(0, per_bar * 0.95)], "off": [(i + 0.5, 0.45) for i in range(4)]}[st["bass"]]
                for p, l in pat:
                    if p < per_bar:
                        put(out, band(saw(f, l * blen / per_bar, 6), None, 500), b0 + p, 0.32 * vol)
            if "pad" in layers and st["pad"]:
                x = sum(saw(note(c + 12), blen, 8) for c in chord)
                put(out, band(x, 200, 3500), b0, 0.10 * st["pad"] * vol * 1.5)
            for p, v in st.get("strum", []):
                for k, c in enumerate(chord):
                    put(out, pluck(note(c + 12), 0.6), b0 + p + 0.012 * k, 0.22 * v * vol)
            if st.get("arp"):
                for i in range(8):
                    put(out, pluck(note(chord[i % 3] + 12 * (1 + i // 3 % 2)), 0.5), b0 + i / 2, 0.22 * st["arp"] * vol)
            if "lead" in layers:
                scale = [0, 3, 5, 7, 10, 12]
                for p in (0, 0.75, 1.5, 2, 3):
                    if p < per_bar:
                        put(out, saw(note(24 + scale[rng.integers(6)]), 0.4 * blen / per_bar * 1.6, 6), b0 + p, 0.06 * vol)
        bar += length
    x = out + drums
    # "Masterização": compressão e limitador, como nas músicas comerciais (picos quase planos).
    env = np.sqrt(np.convolve(x**2, np.ones(4096) / 4096, "same"))
    x = x / np.maximum(env, 0.05) ** 0.45
    x = np.tanh(1.6 * x / np.percentile(np.abs(x), 99.5)) * 0.92
    beats = beat_t[:-1]
    return x, dict(
        name=name, bpm=st["bpm"], beats=beats.tolist(), downbeats=beats[::per_bar].tolist(),
        sections=[dict(name=s, start=t) for s, t in sections], end=float(beat_t[-1]), perBar=per_bar,
    )


def prepare(work, name, formats, seed=0):
    """Gera os arquivos que faltam de uma música."""
    wav = work / f"{name}.wav"
    if not wav.exists():
        x, truth = synth(name, seed)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", str(wav)], input=x.astype("<f4").tobytes(), check=True)
        (work / f"{name}.json").write_text(json.dumps(truth))
    for f in formats:
        if not (work / f"{name}.{f}").exists():
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-b:a", "192k", str(work / f"{name}.{f}")], check=True)


def match(est, ref, tol):
    """Pares um a um dentro da tolerância; devolve os desvios (est − ref)."""
    out, j = [], 0
    for e in est:
        while j < len(ref) and ref[j] < e - tol:
            j += 1
        if j < len(ref) and abs(ref[j] - e) <= tol:
            out.append(e - ref[j])
            j += 1
    return np.array(out)


def fscore(est, ref, tol):
    m = len(match(est, ref, tol))
    return 0.0 if not est or not ref else 2 * m / (len(est) + len(ref))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dir")
    ap.add_argument("--formats", default="wav")
    ap.add_argument("--styles", default=",".join(STYLES))
    ap.add_argument("--cuts", action="store_true")
    ap.add_argument("--seed", type=int, default=0, help="outra versão de cada música (use uma pasta própria)")
    a = ap.parse_args()
    work = Path(a.dir)
    work.mkdir(parents=True, exist_ok=True)
    formats = a.formats.split(",")
    names = a.styles.split(",")
    with ProcessPoolExecutor(6) as pool:
        list(pool.map(prepare, [work] * len(names), names, [formats] * len(names), [a.seed] * len(names)))
    paths = [str(work / f"{n}.{f}") for n in names for f in formats]
    run = subprocess.run(["cargo", "run", "-q", "--release", *FAST_BUILD, "--manifest-path", str(ROOT / "src-tauri/Cargo.toml"), "--example", "analyze_audio", "--", *paths], stdout=subprocess.PIPE, check=True)
    results = [json.loads(l) for l in run.stdout.splitlines() if l.strip()]
    (work / "analysis.json").write_text(json.dumps(results))
    print(f"{'música':16}{'BPM':>6}{'obtido':>8}{'F batida':>10}{'desvio ms':>11}{'± ms':>6}{'comp.1':>8}{'seções':>8}{'verso/refrão':>14}{'ms':>6}")
    fs, downs = [], []
    found = false = wanted = 0
    for r in results:
        p = Path(r["path"])
        truth = json.loads((work / f"{p.stem}.json").read_text())
        est = [b["timeSec"] for b in r["beats"]]
        ref = truth["beats"]
        # Metade ou dobro do andamento também serve para cortar: vale o melhor.
        mids = [(x + y) / 2 for x, y in zip(ref, ref[1:])]
        levels = {"": ref, "2x": sorted(ref + mids), "1/2": ref[::2], "1/2'": ref[1::2]}
        best = max(levels, key=lambda k: fscore(est, levels[k], 0.05))
        d = match(est, levels[best], 0.05)
        f = fscore(est, levels[best], 0.05)
        fs.append(f)
        beats = r["beats"]
        # Tempo 1 detectado que cai mesmo num tempo 1 (na metade do andamento vale o mesmo).
        ones = [b["timeSec"] for b in beats if b.get("position") == 0]
        down = len(match(ones, truth["downbeats"], 0.06)) / max(1, len(ones))
        downs.append(down)
        marks = [b["timeSec"] for b in beats if b.get("boundary", 0) > 0]
        real = [x["start"] for x in truth["sections"][1:]]
        hits = len(match(marks, real, 0.12))
        found += hits
        false += len(marks) - hits
        wanted += len(real)
        sec = f"{hits}/{len(real)}+{len(marks) - hits}"
        mean = lambda kind: np.mean([b.get("energy", 0) for b in beats for i, x in enumerate(truth["sections"]) if x["name"] == kind and x["start"] <= b["timeSec"] < (truth["sections"] + [dict(start=truth["end"])])[i + 1]["start"]] or [0])
        energy = f"{mean('verse'):.2f}/{mean('chorus'):.2f}"
        print(f"{p.name:16}{truth['bpm']:>6}{r['bpm'] or 0:>8}{f:>10.2f}{(1000 * np.median(d) if d.size else 0):>11.0f}{(1000 * d.std() if d.size else 0):>6.0f}{down:>8.0%}{sec:>8}{energy:>14}{r['beatMs']:>6} {best}")
    print(f"média F = {np.mean(fs):.3f} · tempo 1 certo {np.mean(downs):.0%} · seções {found}/{wanted}, {false} a mais")
    if a.cuts:
        sys.stdout.flush()
        subprocess.run(["node", str(ROOT / "scripts/bench/beat-cuts.mjs"), str(work)], check=True, cwd=ROOT)


if __name__ == "__main__":
    main()
