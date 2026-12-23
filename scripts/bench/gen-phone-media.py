# Gera um projeto grande "de celular" para os benchmarks no Android: 170 fotos (12 MP, algumas
# de 50 MP, retrato e paisagem com EXIF) e 40 videos H.264/HEVC (1080p, alguns 4K), mais uma
# musica com batida. As fotos tem textura e ruido: pesam e decodificam como fotos de verdade.
# Uso: python scripts/bench/gen-phone-media.py <pasta-de-saida>   (requer Pillow, numpy e ffmpeg)
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw, ImageFont

PHOTOS = 170
VIDEOS = 40


def photo(args):
    out, i = args
    rng = np.random.default_rng(i)
    big = i % 17 == 0  # 50 MP
    w, h = (8160, 6120) if big else (4080, 3072)
    img = np.zeros((h // 4, w // 4, 3), np.float32)
    for cells, amp in ((3, 90), (12, 45), (60, 22), (240, 10)):
        layer = rng.random((max(2, cells * 3 // 4), cells, 3), np.float32) * 255
        up = Image.fromarray(layer.astype(np.uint8)).resize((w // 4, h // 4), Image.BICUBIC)
        img += np.asarray(up, np.float32) * (amp / 167)
    img += rng.normal(0, 5, img.shape).astype(np.float32)
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    d = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype("arialbd.ttf", h // 6)
    except OSError:
        font = ImageFont.load_default()
    d.text((w // 2, h // 2), f"#{i + 1:03d}", fill="white", font=font, anchor="mm")
    exif = Image.Exif()
    exif[0x0112] = 6 if i % 3 else 1  # a maioria em retrato, como no celular
    exif.get_ifd(0x8769)[0x9003] = f"2026:{(i % 12) + 1:02d}:{(i % 27) + 1:02d} 1{i % 10}:{i % 60:02d}:00"
    im.save(os.path.join(out, f"foto_{i + 1:03d}.jpg"), quality=90, exif=exif)


def video(args):
    out, i = args
    uhd = i % 8 == 0
    hevc = i % 4 == 1
    size = "3840x2160" if uhd else ("1080x1920" if i % 2 else "1920x1080")
    dur = 4 + i % 5
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-threads", "2"]
    cmd += ["-f", "lavfi", "-i", f"testsrc2=size={size}:rate=30:duration={dur}"]
    cmd += ["-f", "lavfi", "-i", f"sine=frequency={220 + i * 10}:duration={dur}"]
    cmd += ["-c:v", "libx265" if hevc else "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "30"]
    if hevc:
        cmd += ["-tag:v", "hvc1", "-x265-params", "log-level=error:pools=2"]
    cmd += ["-c:a", "aac", "-b:a", "128k", "-shortest", os.path.join(out, f"video_{i + 1:03d}.mp4")]
    subprocess.run(cmd, check=True)


def music(out, seconds=240, bpm=122):
    sr = 44100
    t = np.arange(seconds * sr) / sr
    beat = 60 / bpm
    phase = t % beat
    kick = np.sin(2 * np.pi * (55 + 90 * np.exp(-phase * 30)) * phase) * np.exp(-phase * 9)
    hat = np.random.default_rng(1).normal(0, 1, t.size) * np.exp(-((t + beat / 2) % beat) * 60) * 0.15
    chord = sum(np.sin(2 * np.pi * f * t) for f in (220, 277.2, 329.6)) * 0.06
    section = 0.45 + 0.55 * (np.floor(t / 16) % 2)
    x = np.clip((kick * 0.75 + hat + chord) * section, -1, 1)
    pcm = (x * 30000).astype("<i2").tobytes()
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(sr), "-ac", "1", "-i", "-"]
    subprocess.run([*cmd, "-b:a", "192k", os.path.join(out, "musica.mp3")], input=pcm, check=True)


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    with ProcessPoolExecutor(6) as px, ThreadPoolExecutor(3) as tx:
        jobs = [tx.submit(music, out)]
        jobs += [tx.submit(video, (out, i)) for i in range(VIDEOS)]
        jobs += [px.submit(photo, (out, i)) for i in range(PHOTOS)]
        for j in jobs:
            j.result()
    total = sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out))
    print("ok", len(os.listdir(out)), "arquivos,", round(total / 1e6), "MB")
