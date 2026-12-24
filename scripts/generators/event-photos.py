"""
Renders the home page's stand-in event photos: night celebrations seen through a fast lens, with no people in them.

Each one is built the way a camera would see it, in linear light: out-of-focus lights become discs whose size follows
their distance from the focal plane, with a brighter rim, a trace of colour fringing and cat's-eye clipping towards
the frame edges; candle flames and sparklers glow and bloom; then a filmic tone curve, a warm grade, a vignette and
sensor grain. The result reads as a photograph, not as a drawing of blurred blobs.

    python scripts/generators/event-photos.py            # writes public/demo/photo-01.webp ... photo-NN.webp
"""
import math
import os
import random

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

W, H = 480, 600  # portrait, 4:5
SS = 2  # rendered at twice the size, then reduced, for clean disc edges
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "public", "demo")


def kelvin(t):
    """Approximate linear RGB of a light at colour temperature t (kelvin), normalised to its brightest channel."""
    t /= 100
    r = 255 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.1 if t <= 66 else 288.1 * (t - 60) ** -0.0755
    b = 255 if t >= 66 else (0 if t <= 19 else 138.5 * math.log(t - 10) - 305.0)
    c = np.clip(np.array([r, g, b]) / 255, 0, 1) ** 2.2
    return c / c.max()


class Frame:
    def __init__(self, rng):
        self.rng = rng
        self.w, self.h = W * SS, H * SS
        self.img = np.zeros((self.h, self.w, 3), np.float32)

    def ambient(self, top, bottom, strength):
        y = np.linspace(0, 1, self.h)[:, None, None]
        self.img += (np.array(top) * (1 - y) + np.array(bottom) * y) * strength

    def glow(self, cx, cy, sx, sy, colour, power):
        """A broad soft light: haze, a lamp's spill on a wall, a table lit from below."""
        ys, xs = np.ogrid[: self.h, : self.w]
        g = np.exp(-(((xs - cx) / sx) ** 2 + ((ys - cy) / sy) ** 2) / 2)
        self.img += g[..., None] * np.array(colour) * power

    def disc(self, cx, cy, r, colour, power):
        """One out-of-focus point of light, as a lens draws it."""
        pad = int(r * 1.1) + 3
        x0, x1 = int(max(0, cx - pad)), int(min(self.w, cx + pad))
        y0, y1 = int(max(0, cy - pad)), int(min(self.h, cy + pad))
        if x0 >= x1 or y0 >= y1:
            return
        ys, xs = np.ogrid[y0:y1, x0:x1]
        d = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2)
        # cat's eye: towards the edges of the frame the lens barrel clips the disc from the outside
        ox, oy = (cx - self.w / 2) / self.w, (cy - self.h / 2) / self.h
        d2 = np.sqrt((xs - (cx - ox * r * 0.9)) ** 2 + (ys - (cy - oy * r * 0.9)) ** 2)
        edge = 1.1 * SS
        out = np.zeros(d.shape + (3,), np.float32)
        for ch, scale in enumerate((1.012, 1.0, 0.988)):  # a faint colour fringe at the rim
            rr = r * scale
            m = np.clip((rr - d) / edge, 0, 1) * np.clip((rr * 1.04 - d2) / edge, 0, 1)
            rim = 1 + 0.38 * np.clip((d / rr - 0.72) / 0.28, 0, 1) ** 2  # brighter towards the edge
            onion = 1 + 0.05 * np.sin(d / rr * 18)  # the faint rings of an aspherical element
            out[..., ch] = m * rim * onion
        out *= np.array(colour) * power / max(1.0, (r / (6 * SS)) ** 2) ** 0.85  # same light, bigger disc, dimmer
        self.img[y0:y1, x0:x1] += out

    def point(self, cx, cy, sigma, colour, power):
        """A light in focus: a small bright core."""
        pad = int(sigma * 5) + 2
        x0, x1 = int(max(0, cx - pad)), int(min(self.w, cx + pad))
        y0, y1 = int(max(0, cy - pad)), int(min(self.h, cy + pad))
        if x0 >= x1 or y0 >= y1:
            return
        ys, xs = np.ogrid[y0:y1, x0:x1]
        g = np.exp(-((xs - cx) ** 2 + (ys - cy) ** 2) / (2 * sigma**2))
        self.img[y0:y1, x0:x1] += g[..., None] * np.array(colour) * power

    def flame(self, cx, cy, size, tall=7):
        """A candle flame: a white-hot core, an orange body drawn upward, a blue root, on a cream wax column."""
        s = size * SS
        ys, xs = np.ogrid[: self.h, : self.w]
        # wax: a soft cylinder lit from its own flame
        wax = (np.abs(xs - cx) < s * 1.5) & (ys > cy + s * 1.2) & (ys < cy + s * tall)
        shade = np.clip(1 - np.abs(xs - cx) / (s * 1.5), 0, 1) ** 0.6 * np.exp(-np.clip(ys - cy - s * 1.2, 0, None) / (s * 4))
        self.img += (wax * shade)[..., None] * np.array([1.0, 0.72, 0.45]) * 0.3
        dy = (ys - cy) / s
        body = np.exp(-(((xs - cx) / (s * 0.42)) ** 2 + (np.where(dy < 0, dy / 1.9, dy / 0.7)) ** 2))
        core = np.exp(-(((xs - cx) / (s * 0.2)) ** 2 + ((ys - cy - s * 0.25) / (s * 0.45)) ** 2))
        root = np.exp(-(((xs - cx) / (s * 0.3)) ** 2 + ((ys - cy - s * 0.75) / (s * 0.18)) ** 2))
        self.img += body[..., None] * np.array([1.0, 0.45, 0.08]) * 6
        self.img += core[..., None] * np.array([1.0, 0.95, 0.8]) * 14
        self.img += root[..., None] * np.array([0.25, 0.35, 1.0]) * 0.8
        self.glow(cx, cy, s * 7, s * 7, [1.0, 0.55, 0.2], 0.035)

    def trail(self, pts, colour, power, width):
        """A long-exposure light trail (a sparkler drawn through the air), with sparks thrown off it."""
        rng = self.rng
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            n = int(math.hypot(x1 - x0, y1 - y0) / (width * 0.5)) + 1
            for k in range(n):
                t = k / n
                self.point(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, width, colour, power)
            if rng.random() < 0.55:  # sparks: short bright streaks flying outward
                a = rng.uniform(0, 2 * math.pi)
                L = rng.uniform(8, 40) * SS
                for k in range(8):
                    self.point(x0 + math.cos(a) * L * k / 8, y0 + math.sin(a) * L * k / 8, width * 0.45, [1, 0.85, 0.55], power * 0.6 * (1 - k / 8))

    def beam(self, x, y, angle, spread, colour, power):
        """A stage light cutting through haze: a widening cone that fades with distance, with dust in it."""
        ys, xs = np.ogrid[: self.h, : self.w]
        dx, dy = xs - x, ys - y
        along = dx * math.sin(angle) + dy * math.cos(angle)
        across = dx * math.cos(angle) - dy * math.sin(angle)
        width = np.maximum(along, 1) * math.tan(spread)
        cone = np.exp(-(across / width) ** 2 * 2.2) * (along > 0) * np.exp(-along / (self.h * 0.9))
        dust = 1 + 0.25 * gaussian_filter(self.rng_noise(), 3 * SS)
        self.img += (cone * dust)[..., None] * np.array(colour) * power

    def rng_noise(self):
        return np.asarray(np.random.default_rng(self.rng.randrange(1 << 30)).standard_normal((self.h, self.w)), np.float32)

    def develop(self, warmth, exposure, shadow=(0.012, 0.004, 0.022), vignette=0.75):
        """Bloom, filmic tone curve, grade, vignette, grain; then reduce to the final size."""
        img = self.img * exposure
        hi = np.clip(img - 0.9, 0, None)
        img += gaussian_filter(hi, (6 * SS, 6 * SS, 0)) * 0.35 + gaussian_filter(hi, (26 * SS, 26 * SS, 0)) * 0.22
        a, b, c, d, e = 2.51, 0.03, 2.43, 0.59, 0.14  # ACES-like film curve
        img = np.clip((img * (a * img + b)) / (img * (c * img + d) + e), 0, 1)
        img = img * np.array([1 + 0.04 * warmth, 1.0, 1 - 0.06 * warmth])  # grade: warm highlights
        img += np.array(shadow) * (1 - img)  # lifted shadows in the scene's own tint (plum for night prints)
        ys, xs = np.ogrid[: self.h, : self.w]
        v = ((xs / self.w - 0.5) ** 2 + (ys / self.h - 0.5) ** 2 * 0.8) * 1.6
        img *= (1 - np.clip(v, 0, 1) ** 1.3 * vignette)[..., None]
        img = np.clip(img, 0, 1) ** (1 / 2.2)
        small = np.asarray(Image.fromarray((img * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS), np.float32) / 255
        lum = small.mean(axis=2, keepdims=True)
        grain = np.random.default_rng(self.rng.randrange(1 << 30)).standard_normal((H, W, 1)).astype(np.float32)
        small += grain * (0.018 + 0.03 * (1 - lum) * lum * 4) * 0.8  # most visible in the mid-tones, as on a sensor
        return Image.fromarray((np.clip(small, 0, 1) * 255).astype(np.uint8))


def warm(rng):
    return kelvin(rng.uniform(2200, 3100))


def string_lights(f, rng, rows, size, power, y_range, colour=None):
    """Strings of fairy lights hung in loose curves, all out of focus at one depth."""
    for _ in range(rows):
        y0 = rng.uniform(*y_range) * f.h
        sag = rng.uniform(0.03, 0.12) * f.h
        n = rng.randint(7, 14)
        tilt = rng.uniform(-0.08, 0.08) * f.h
        for k in range(n + 1):
            t = k / n + rng.uniform(-0.02, 0.02)
            x = (t * 1.2 - 0.1) * f.w
            y = y0 + tilt * (t - 0.5) + sag * 4 * t * (1 - t) + rng.uniform(-6, 6) * SS
            f.disc(x, y, size * SS * rng.uniform(0.85, 1.15), (colour or warm)(rng), power * rng.uniform(0.6, 1.3))


def scene_fairy(rng):
    f = Frame(rng)
    f.ambient([0.012, 0.006, 0.02], [0.03, 0.012, 0.018], 1)
    string_lights(f, rng, rng.randint(3, 5), rng.uniform(18, 30), 1.6, (0.0, 0.75))
    for _ in range(rng.randint(10, 18)):  # further lights, smaller
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h * 0.8), rng.uniform(6, 11) * SS, warm(rng), rng.uniform(0.6, 1.4))
    f.glow(f.w * rng.uniform(0.3, 0.7), f.h * 1.05, f.w * 0.6, f.h * 0.3, [0.5, 0.2, 0.35], 0.18)
    return f.develop(1.0, rng.uniform(0.9, 1.15))


def scene_candles(rng):
    f = Frame(rng)
    f.ambient([0.008, 0.004, 0.012], [0.05, 0.022, 0.012], 1)
    for _ in range(rng.randint(14, 26)):  # the room behind, far out of focus
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h * 0.6), rng.uniform(14, 34) * SS, warm(rng), rng.uniform(0.35, 1.0))
    n = rng.randint(1, 3)
    for k in range(n):
        x = f.w * (0.5 + (k - (n - 1) / 2) * rng.uniform(0.22, 0.3)) + rng.uniform(-20, 20) * SS
        f.flame(x, f.h * rng.uniform(0.52, 0.7), rng.uniform(8, 12) * (1 - 0.15 * abs(k - (n - 1) / 2)), rng.uniform(5, 14))
    f.glow(f.w / 2, f.h * 0.98, f.w * 0.6, f.h * 0.08, [1.0, 0.55, 0.25], 0.07)  # light on the table
    return f.develop(1.2, rng.uniform(0.9, 1.1))


def scene_sparklers(rng):
    f = Frame(rng)
    f.ambient([0.006, 0.006, 0.016], [0.02, 0.01, 0.02], 1)
    for _ in range(rng.randint(8, 14)):
        f.disc(rng.uniform(0, f.w), rng.uniform(f.h * 0.2, f.h), rng.uniform(10, 24) * SS, warm(rng), rng.uniform(0.3, 0.8))
    for _ in range(1):  # a heart, a loop or a sweep drawn in the air
        cx, cy = rng.uniform(0.3, 0.7) * f.w, rng.uniform(0.3, 0.55) * f.h
        r = rng.uniform(0.2, 0.3) * f.w
        kind = rng.choice(["loop", "sweep", "heart"])
        pts = []
        for k in range(90):
            t = k / 89
            if kind == "loop":
                a = t * 2 * math.pi * 0.85
                pts.append((cx + r * math.cos(a), cy + r * 0.8 * math.sin(a)))
            elif kind == "sweep":
                pts.append((cx + (t - 0.5) * r * 3, cy - math.sin(t * math.pi) * r * 0.9))
            else:
                a = t * 2 * math.pi
                pts.append((cx + r * 0.06 * 16 * math.sin(a) ** 3, cy - r * 0.06 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))))
        f.trail(pts, [1.0, 0.78, 0.45], rng.uniform(0.9, 1.3), 1.3 * SS)
    return f.develop(0.8, rng.uniform(0.85, 1.0))


def scene_stage(rng):
    f = Frame(rng)
    f.ambient([0.02, 0.006, 0.03], [0.012, 0.004, 0.01], 1)
    hue = rng.choice([[1.0, 0.55, 0.25], [1.0, 0.35, 0.55], [0.75, 0.4, 1.0], [1.0, 0.7, 0.35]])
    for _ in range(rng.randint(2, 3)):
        f.beam(rng.uniform(0.1, 0.9) * f.w, -0.05 * f.h, rng.uniform(-0.45, 0.45), rng.uniform(0.06, 0.12), hue, rng.uniform(0.1, 0.2))
    # marigold strings and lamps at the top of the mandap, out of focus
    string_lights(f, rng, 2, rng.uniform(12, 20), 1.3, (0.02, 0.25))
    for _ in range(rng.randint(10, 20)):
        c = np.array([1.0, rng.uniform(0.35, 0.6), 0.05])
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h * 0.3), rng.uniform(16, 30) * SS, c, rng.uniform(0.5, 1.0))
    f.glow(f.w / 2, f.h * 1.0, f.w * 0.8, f.h * 0.18, hue, 0.08)
    return f.develop(1.0, rng.uniform(0.9, 1.1))


def scene_canopy(rng):
    f = Frame(rng)
    f.ambient([0.01, 0.006, 0.02], [0.02, 0.008, 0.014], 1)
    # a canopy of lights overhead in sharp focus: small points along hanging strands
    for _ in range(rng.randint(8, 13)):
        x0 = rng.uniform(-0.1, 1.1) * f.w
        x1 = x0 + rng.uniform(-0.3, 0.3) * f.w
        sag = rng.uniform(0.05, 0.25) * f.h
        for k in range(40):
            t = k / 39
            x = x0 + (x1 - x0) * t
            y = t * f.h * rng.uniform(0.55, 0.9) + sag * math.sin(t * math.pi) * 0.3
            f.point(x, y, rng.uniform(1.2, 2.2) * SS, warm(rng), rng.uniform(2.5, 5))
    for _ in range(rng.randint(12, 22)):  # nearer strands, far out of focus
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h), rng.uniform(22, 40) * SS, warm(rng), rng.uniform(0.25, 0.6))
    return f.develop(0.9, rng.uniform(0.9, 1.1))


# ---- Brighter, more varied moments, so the gallery reads as a whole celebration and not one dark room ----------------

def scene_golden_hour(rng):
    """Late sun through trees at an outdoor ceremony: an amber-to-rose sky, a soft flare, leaves turned to discs."""
    f = Frame(rng)
    f.ambient([0.9, 0.38, 0.1], [0.32, 0.08, 0.1], 0.075)
    sx, sy = rng.uniform(0.55, 0.85) * f.w, rng.uniform(0.15, 0.32) * f.h
    f.glow(sx, sy, f.w * 0.36, f.h * 0.26, [1.0, 0.62, 0.3], 0.32)
    f.point(sx, sy, 14 * SS, [1.0, 0.88, 0.65], 2.2)
    for _ in range(rng.randint(26, 40)):  # sunlit leaves, out of focus
        c = np.array([1.0, rng.uniform(0.55, 0.8), rng.uniform(0.18, 0.4)])
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h * 0.7), rng.uniform(16, 38) * SS, c, rng.uniform(0.3, 0.8))
    for k in range(4):  # a lens flare running away from the sun
        t = 0.35 + k * 0.28
        f.disc(sx + (f.w / 2 - sx) * t * 2, sy + (f.h * 0.7 - sy) * t * 2, (10 + k * 7) * SS, [1.0, 0.6, 0.45], 0.25)
    f.glow(f.w / 2, f.h * 1.05, f.w * 0.9, f.h * 0.25, [0.3, 0.08, 0.1], 0.06)
    return f.develop(1.3, rng.uniform(0.9, 1.0), shadow=(0.02, 0.006, 0.008), vignette=0.62)


def scene_blue_hour(rng):
    """Just after sunset on a terrace: deep teal sky, warm lamps strung across it - the evening's colour contrast."""
    f = Frame(rng)
    f.ambient([0.012, 0.04, 0.085], [0.006, 0.012, 0.03], 1)
    f.glow(f.w * rng.uniform(0.3, 0.7), f.h * 0.8, f.w * 0.9, f.h * 0.1, [0.7, 0.32, 0.25], 0.06)  # the last light low down
    string_lights(f, rng, rng.randint(2, 4), rng.uniform(16, 26), 1.7, (0.05, 0.6))
    for _ in range(rng.randint(8, 14)):
        f.disc(rng.uniform(0, f.w), rng.uniform(f.h * 0.55, f.h), rng.uniform(8, 16) * SS, warm(rng), rng.uniform(0.5, 1.2))
    return f.develop(0.6, rng.uniform(0.95, 1.05), shadow=(0.003, 0.008, 0.016), vignette=0.7)


def scene_blush(rng):
    """Bright reception hall in soft daylight: blush and cream, a pearly haze of out-of-focus florals and lamps."""
    f = Frame(rng)
    f.ambient([0.55, 0.16, 0.24], [0.42, 0.18, 0.16], 0.085)
    for _ in range(rng.randint(22, 34)):
        c = rng.choice([[1.0, 0.5, 0.62], [1.0, 0.8, 0.62], [0.92, 0.32, 0.5], [1.0, 0.9, 0.8]])
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h), rng.uniform(22, 52) * SS, c, rng.uniform(0.35, 0.75))
    f.glow(f.w * 0.3, f.h * 0.2, f.w * 0.5, f.h * 0.35, [1.0, 0.85, 0.75], 0.1)
    return f.develop(0.7, rng.uniform(0.9, 1.0), shadow=(0.03, 0.014, 0.018), vignette=0.5)


def scene_marigold(rng):
    """A mandap hung with marigolds and roses: saffron, yellow and magenta garlands in warm afternoon light."""
    f = Frame(rng)
    f.ambient([0.12, 0.035, 0.012], [0.05, 0.012, 0.025], 1)
    palette = lambda r: np.array(r.choice([[1.0, 0.55, 0.05], [1.0, 0.75, 0.1], [1.0, 0.45, 0.02], [0.95, 0.2, 0.45]]))
    string_lights(f, rng, rng.randint(4, 6), rng.uniform(14, 22), 1.1, (0.0, 0.85), colour=palette)
    f.glow(f.w * 0.5, f.h * 0.4, f.w * 0.5, f.h * 0.5, [1.0, 0.6, 0.25], 0.12)
    return f.develop(1.1, rng.uniform(0.95, 1.1), shadow=(0.03, 0.01, 0.008), vignette=0.55)


def scene_diyas(rng):
    """Rows of diyas along a courtyard floor, receding into soft focus, with warm lamps beyond."""
    f = Frame(rng)
    f.ambient([0.01, 0.006, 0.012], [0.06, 0.03, 0.015], 1)
    for _ in range(rng.randint(12, 20)):
        f.disc(rng.uniform(0, f.w), rng.uniform(0, f.h * 0.45), rng.uniform(12, 28) * SS, warm(rng), rng.uniform(0.35, 0.9))
    for row in range(3):
        y = f.h * (0.62 + row * 0.12)
        size = 4.5 + row * 2.2
        n = 6 - row
        for k in range(n):
            x = f.w * ((k + 0.5) / n) + rng.uniform(-10, 10) * SS
            f.flame(x, y, size, 1.8)
            f.glow(x, y + size * SS * 2, size * SS * 5, size * SS * 1.6, [1.0, 0.5, 0.18], 0.05)
    return f.develop(1.2, rng.uniform(0.95, 1.1), shadow=(0.02, 0.008, 0.006), vignette=0.65)


SCENES = [scene_fairy, scene_candles, scene_sparklers, scene_stage, scene_canopy,
          scene_golden_hour, scene_blue_hour, scene_blush, scene_marigold, scene_diyas]

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    rng = random.Random(20261218)
    order = [SCENES[i % len(SCENES)] for i in range(20)]
    rng.shuffle(order)
    for i, scene in enumerate(order, 1):
        img = scene(random.Random(rng.randrange(1 << 30)))
        path = os.path.join(OUT, f"photo-{i:02d}.webp")
        img.save(path, "WEBP", quality=72, method=6)
        print(path, scene.__name__, os.path.getsize(path) // 1024, "KB")
