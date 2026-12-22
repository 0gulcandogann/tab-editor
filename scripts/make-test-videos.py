"""Makes short videos of tab with known content, to check Tab from video. Needs Pillow and ffmpeg.

usage: python scripts/make-test-videos.py OUT_DIR
"""
import math, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
W, H, FPS = 960, 540, 10
NAMES = ["e", "B", "G", "D", "A", "E"]
# each bar: eight eighths as (string 1-6, fret)
BARS = [
    [(6, 0), (6, 0), (6, 3), (6, 0), (5, 2), (6, 0), (6, 3), (6, 5)],
    [(6, 0), (6, 0), (5, 5), (6, 0), (5, 3), (6, 0), (5, 2), (5, 0)],
    [(4, 7), (4, 5), (5, 7), (5, 5), (4, 7), (4, 5), (5, 7), (5, 5)],
    [(3, 9), (3, 7), (4, 9), (4, 7), (3, 9), (2, 8), (2, 10), (2, 8)],
    [(1, 12), (1, 15), (2, 12), (2, 15), (3, 12), (3, 14), (4, 12), (4, 14)],
    [(6, 7), (6, 7), (5, 9), (6, 7), (5, 7), (6, 7), (6, 10), (6, 8)],
]
try:
    F = ImageFont.truetype("consola.ttf", 22)
except OSError:
    F = ImageFont.load_default(22)
GAP, STEP, INK, PAPER = 24, 46, (20, 20, 20), (250, 250, 248)
BARW = 8 * STEP + 24

def strip(bars, upto=None):
    """One line of tab as an image; `upto` limits how many notes are written."""
    im = Image.new("RGB", (40 + BARW * len(bars) + 10, 5 * GAP + 50), PAPER)
    d = ImageDraw.Draw(im); y = lambda s: 25 + (s - 1) * GAP
    end = 40 + BARW * len(bars)
    for s in range(1, 7):
        d.line((40, y(s), end, y(s)), fill=(120, 120, 120), width=2)
        d.text((20, y(s)), NAMES[s - 1], font=F, fill=INK, anchor="mm")
    n = 0
    for b, bar in enumerate(bars):
        x0 = 40 + b * BARW
        d.line((x0, y(1), x0, y(6)), fill=INK, width=3)
        for i, (s, f) in enumerate(bar):
            if upto is not None and n >= upto: continue
            n += 1
            x = x0 + 30 + i * STEP; t = str(f); w = 9 * len(t) + 4
            d.rectangle((x - w, y(s) - 11, x + w, y(s) + 11), fill=PAPER)
            d.text((x, y(s)), t, font=F, fill=INK, anchor="mm")
    d.line((end, y(1), end, y(6)), fill=INK, width=3)
    return im

def page(*strips, bg=None):
    im = bg or Image.new("RGB", (W, H), PAPER)
    for i, s in enumerate(strips): im.paste(s, (40, 60 + i * 220))
    return im

def write(name, seconds, frame):
    p = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
                          "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(OUT / f"{name}.mp4")], stdin=subprocess.PIPE)
    for i in range(int(seconds * FPS)): p.stdin.write(frame(i / FPS).tobytes())
    p.stdin.close()
    if p.wait(): sys.exit(f"ffmpeg failed on {name}")

P1, P2, P3 = (page(strip(BARS[i:i + 2])) for i in (0, 2, 4))
def fade(pages, hold, t):
    i = min(int(t / hold), len(pages) - 1); into = t - i * hold
    return Image.blend(pages[i - 1], pages[i], into / 0.6) if i and into < 0.6 else pages[i]

long = strip(BARS)
def scroll(t):
    im = Image.new("RGB", (W, H), PAPER); im.paste(long, (40 - round(min(max(t - 1, 0) * 110, long.width - W + 80)), 180)); return im
def playhead(t):
    im = P1.copy(); x = 90 + (t % 4) / 4 * 760; ImageDraw.Draw(im).rectangle((x, 70, x + 5, 220), fill=(220, 60, 50)); return im
def behind(t):
    bg = Image.new("RGB", (W, H), (70, 50, 40)); d = ImageDraw.Draw(bg)
    x = 480 + 250 * math.sin(t * 2); d.ellipse((x - 120, 260, x + 120, 520), fill=(190, 140, 110)); return page(strip(BARS[:2]), bg=bg)
A, B, C, D = (strip(BARS[i:i + 2]) for i in (0, 2, 4, 1))
def lines(t): return page(A, B) if t < 4 else page(C, B) if t < 8 else page(C, D)

write("pages", 12, lambda t: fade([P1, P2, P3], 4, t))
write("loop", 16, lambda t: fade([P1, P2, P1, P2], 4, t))
write("scroll", 1 + (long.width - W + 80) / 110 + 2, scroll)
write("fill", 10, lambda t: page(strip(BARS[:2], upto=min(16, int(t * 2) + 1))))
write("playhead", 8, playhead)
write("behind", 8, behind)
write("lines", 12, lines)

# A 45 s portrait video whose tab never stops scrolling under a line that stands still.
import random
R = random.Random(7)
LONG = [[(R.randint(1, 6), R.choice([0, 2, 3, 5, 7, 8, 10, 12])) for _ in range(8)] for _ in range(18)]
W, H = 1080, 1920
tape = strip(LONG); tape = tape.resize((int(tape.width * 1.9), int(tape.height * 1.9)), Image.LANCZOS)
def short(t):
    im = Image.new("RGB", (W, H), (60, 48, 42)); d = ImageDraw.Draw(im)
    x = 540 + 260 * math.sin(t * 2.1); d.ellipse((x - 260, 900, x + 260, 1500), fill=(190, 140, 110))
    d.rectangle((0, 260, W, 260 + tape.height), fill=PAPER)
    im.paste(tape, (400 - round(t * (tape.width - 680) / 45), 260))
    d.rectangle((400, 260, 407, 260 + tape.height), fill=(220, 60, 50)); return im
write("long", 45, short)
(OUT / "long.txt").write_text("\n".join(" ".join(f"{s}:{f}" for s, f in b) for b in LONG))
print("ok", long.width)
