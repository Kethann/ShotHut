"""Render draped satin (python scripts/generators/satin.py public/backgrounds) as a lit height field and export the layers the site uses.

drape  : black/white with alpha, blended with `overlay` into the cloth colour (shadow in the troughs, body light on the folds)
sheen  : white with alpha, the bright satin highlight along the fold crests (normal blend)
gold   : alpha mask, a warm second light catching a few crests (filled with a gold gradient in CSS)
"""
import sys
import numpy as np
from PIL import Image

OUT = sys.argv[1]
rng = np.random.default_rng(7)


def blur_noise(h, w, scale):
    """Smooth random field (gaussian low-pass in frequency space), range about -1..1."""
    n = rng.standard_normal((h, w))
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    k = np.exp(-((fx * w / scale) ** 2 + (fy * h / scale) ** 2) * 8)
    f = np.fft.irfft2(np.fft.rfft2(n) * k, s=(h, w))
    return f / (np.abs(f).max() + 1e-9)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def render(W, H, portrait):
    ar = W / H
    Y, X = np.mgrid[0:H, 0:W].astype(np.float64)
    X /= H
    Y /= H  # y 0..1, x 0..ar (square units)
    n1 = blur_noise(H, W, 2.2)
    n2 = blur_noise(H, W, 3.5)
    n3 = blur_noise(H, W, 7.0)

    th = np.radians(62 if portrait else -26)  # folds rise to the right; steeper on tall screens
    a = X * np.cos(th) + Y * np.sin(th)  # along the folds
    c = -X * np.sin(th) + Y * np.cos(th)  # across the folds
    # the cloth sweeps and bends instead of running straight
    c = c + 0.20 * np.sin(1.25 * a + 0.4) + 0.07 * np.sin(3.0 * a + 2.1) + 0.05 * n1

    TAU = 2 * np.pi
    # big drape: a few deep folds whose phase drifts along their length, so they converge and part
    t1 = c * TAU * 1.9 + 0.7 * np.sin(1.6 * a + 0.3) + 0.6 * n2
    h1 = np.sin(t1) + 0.22 * np.sin(2 * t1 + 0.8)  # rounder crests, tighter troughs
    # secondary folds that come and go along the cloth
    m2 = smoothstep(-0.3, 0.8, np.sin(2.1 * a + 1.7 * c + 0.5) + 0.4 * n3)
    t2 = c * TAU * 4.3 + 1.2 * np.sin(2.4 * a + 1.0)
    h2 = 0.34 * np.sin(t2) * m2
    # small soft ripples where the satin relaxes
    m3 = smoothstep(0.1, 0.9, n3 * 0.5 + 0.5)
    h3 = 0.07 * np.sin(c * TAU * 9.5 + 2.5 * n1) * m3
    h = h1 + h2 + h3

    k = 0.14 if portrait else 0.11  # height scale: how steep the folds are
    dy, dx = np.gradient(h, 1 / H)
    nx, ny, nz = -dx * k, -dy * k, np.ones_like(h)
    inv = 1 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny, nz = nx * inv, ny * inv, nz * inv

    def light(lx, ly, lz):
        L = np.array([lx, ly, lz]) / np.linalg.norm([lx, ly, lz])
        Hv = L + np.array([0, 0, 1.0])
        Hv /= np.linalg.norm(Hv)
        diff = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
        nh = np.clip(nx * Hv[0] + ny * Hv[1] + nz * Hv[2], 0, 1)
        return diff, nh

    diff, nh = light(-0.85, -0.3, 0.5) if portrait else light(-0.5, -0.65, 0.55)  # key light from the upper left
    broad = nh ** 10
    sharp = nh ** 70
    hn = (h - h.min()) / (h.max() - h.min())
    ao = 0.45 + 0.55 * smoothstep(0.0, 0.75, hn)  # troughs fall into shadow

    S = (0.62 * diff + 0.55 * broad) * ao
    S = (S - np.percentile(S, 50)) / (np.percentile(S, 99.5) - np.percentile(S, 50))
    white = np.clip(S, 0, 1) ** 1.15 * 0.85
    black = np.clip(-S * 1.25, 0, 1) ** 0.9 * 0.78

    sheen = 0.5 * np.clip(sharp * 0.75 + broad ** 2.5 * 0.22, 0, 1) * smoothstep(0.25, 0.7, hn)

    # gold: a warm light low on the right, seen only on a band of the cloth
    _, nh2 = light(0.8, 0.1, 0.45) if portrait else light(0.75, 0.35, 0.5)
    g = nh2 ** 55
    if portrait:
        zone = smoothstep(0.55, 0.95, Y) * smoothstep(0.1, 0.7, X / ar) + 0.7 * smoothstep(0.85, 1.0, 1 - Y) * smoothstep(0.5, 1.0, 1 - X / ar)
    else:
        zone = smoothstep(0.45, 0.95, X / ar + 0.35 * Y) * smoothstep(0.25, 0.85, Y) + 0.6 * smoothstep(0.75, 1.0, 1 - X / ar) * smoothstep(0.7, 1.0, 1 - Y)
    gold = np.clip(g * 3.2 * np.clip(zone, 0, 1) * smoothstep(0.3, 0.7, hn), 0, 1)
    return white, black, sheen, gold


def dither(a):
    return np.clip(np.round(a * 255), 0, 255).astype(np.uint8)  # the CSS grain on top hides any banding


def save_rgba(path, rgb, alpha, q):
    h, w = alpha.shape
    img = np.zeros((h, w, 4), np.uint8)
    img[..., :3] = rgb
    img[..., 3] = dither(alpha)
    Image.fromarray(img, "RGBA").save(path, "WEBP", quality=q, alpha_quality=q, method=6)


for name, (W, H, portrait) in {"": (1600, 1000, False), "-tall": (900, 1600, True)}.items():
    white, black, sheen, gold = render(W, H, portrait)
    # drape: one image, white where light, black where shadow (the other is zero at every pixel)
    rgb = np.zeros((H, W, 3), np.uint8)
    rgb[white > 0] = 255
    save_rgba(f"{OUT}/silk-drape{name}.webp", rgb, np.maximum(white, black), 74)
    save_rgba(f"{OUT}/silk-sheen{name}.webp", np.full((H, W, 3), 255, np.uint8), sheen, 74)
    save_rgba(f"{OUT}/silk-gold{name}.webp", np.full((H, W, 3), 255, np.uint8), gold, 74)
print("done")
