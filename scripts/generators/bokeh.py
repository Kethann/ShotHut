"""Render out-of-focus lens lights (bokeh) for the backdrop: python scripts/generators/bokeh.py public/backgrounds

Two depths, each a transparent WebP drawn with `screen` over the satin:
  bokeh-far  : many small, dim discs (distant lights)
  bokeh-near : fewer, larger, softer discs (lights close to the lens)
Each disc is what a fast lens makes of a point of light: an even disc with a slightly brighter rim and a soft edge.
The discs gather toward the sides, leaving the middle (where the page's content sits) mostly clear.
Both are taller than the screen, so they can drift with the scroll at their own depth.
"""
import sys
import numpy as np
from PIL import Image

OUT = sys.argv[1]
rng = np.random.default_rng(11)
# Mostly the warm lights of an evening (fairy lights, candles, lamps), with a little rose and violet from the stage.
COLOURS = np.array([
    (255, 196, 120),  # amber
    (255, 214, 150),  # warm white
    (255, 170, 96),   # candle
    (255, 150, 130),  # peach
    (240, 120, 190),  # rose
    (190, 130, 255),  # violet
    (130, 170, 255),  # a rare cool light
]) / 255.0
WEIGHTS = np.array([0.24, 0.2, 0.16, 0.13, 0.12, 0.1, 0.05])


def render(W, H, n, rmin, rmax, alpha, soft, wide):
    acc = np.zeros((H, W, 3))
    clusters = [(W * (0.08 + 0.12 * rng.random()) if i % 2 else W * (0.8 + 0.12 * rng.random()), H * rng.random()) for i in range(6)]
    Y, X = np.mgrid[0:H, 0:W].astype(np.float32)
    for _ in range(n):
        # gather toward the sides: sample x from a distribution that thins out in the middle
        side = rng.choice([-1, 1])
        if rng.random() < 0.75:
            # most lights hang in loose strings, like fairy lights behind a couple
            cx, cy = clusters[rng.integers(len(clusters))]
            x, y = cx + rng.normal(0, W * 0.05), cy + rng.normal(0, H * 0.06)
        else:
            x = W / 2 + side * (W / 2) * (1 - rng.beta(1.2, 2.6 if wide else 1.8))
            y = rng.uniform(0, H)
        r = (rmin + (rmax - rmin) * rng.random() ** 1.8) * (H / 1400)  # many small, few large
        c = COLOURS[rng.choice(len(COLOURS), p=WEIGHTS)]
        # most lights are faint and lost in the blur; a few catch the lens brightly
        a = alpha * (0.15 + 0.85 * rng.random() ** 2.2)
        s = max(0.8, soft * r / 40)  # edge softness in px
        pad = r + 12 * s  # far enough out that the soft edge has fully faded: no square corners
        x0, x1 = int(max(0, x - pad)), int(min(W, x + pad + 1))
        y0, y1 = int(max(0, y - pad)), int(min(H, y + pad + 1))
        if x0 >= x1 or y0 >= y1:
            continue
        d = np.sqrt((X[y0:y1, x0:x1] - x) ** 2 + (Y[y0:y1, x0:x1] - y) ** 2)
        edge = 1 / (1 + np.exp(np.clip((d - r) / s, -60, 60)))  # soft edge
        rim = np.exp(-((d - r * 0.9) ** 2) / (2 * (r * 0.12) ** 2)) * 0.12  # a hint of a brighter rim
        body = edge * (0.8 + 0.2 * (d / r).clip(0, 1) ** 2) + rim * edge
        acc[y0:y1, x0:x1] += body[..., None] * c * a
    # screen-combine into an RGBA layer: colour = light / alpha
    light = 1 - np.exp(-acc * 1.6)
    a = light.max(axis=2)
    rgb = np.where(a[..., None] > 1e-4, light / np.maximum(a[..., None], 1e-4), 0)
    img = np.dstack([(rgb * 255).clip(0, 255), (a * 255).clip(0, 255)]).astype(np.uint8)
    return Image.fromarray(img, "RGBA")


for suffix, (W, H, wide) in {"": (1600, 1400, True), "-tall": (900, 2000, False)}.items():
    far = render(W, H, 48 if wide else 38, 10, 46, 0.55, 4.0, wide)
    near = render(W, H, 9 if wide else 7, 90, 230, 0.22, 14.0, wide)
    far.save(f"{OUT}/bokeh-far{suffix}.webp", "WEBP", quality=72, alpha_quality=72, method=6)
    near.save(f"{OUT}/bokeh-near{suffix}.webp", "WEBP", quality=72, alpha_quality=72, method=6)
print("done")
