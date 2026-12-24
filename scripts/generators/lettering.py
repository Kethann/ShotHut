"""
Renders the pieces of the home page's lettered occasions (frontend/components/home/occasion-wall.tsx), as photographs of
real objects rather than flat drawings:

  glyph-candle.webp   a spiral-striped birthday candle, wax lit from within, wick (the i of Birthdays)
  glyph-flame.webp    its flame and glow, on its own so it can flicker
  glyph-ring.webp     a solitaire ring seen almost edge-on, polished gold and a brilliant-cut stone (the i of Weddings)
  glyph-marigold.webp a marigold head, ruffled petals shaded as a dome (the dot of the i of Haldi)
  tex-turmeric.webp   turmeric paste, to fill the letters of Haldi
  tex-henna.webp      a henna stain with its line work, to fill the letters of Mehendi

Glyph pieces share one box: 26 × 100 units per em, baseline at the bottom, x-height at 54 (Cormorant Garamond).

    python scripts/generators/lettering.py
"""
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "public", "lettering")
U = 6  # pixels per unit: a 26 × 100 box becomes 156 × 600 pixels, sharp at the largest size the wall is set


def save(arr, name, quality=88):
    img = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8), "RGBA")
    path = os.path.join(OUT, name)
    img.save(path, "WEBP", quality=quality, method=6, exact=True)
    print(path, img.size, os.path.getsize(path) // 1024, "KB")


def grid(w, h):
    ys, xs = np.mgrid[:h, :w].astype(np.float32)
    return xs / U, ys / U  # in units


def noise(shape, sigma, seed):
    n = np.random.default_rng(seed).standard_normal(shape).astype(np.float32)
    n = gaussian_filter(n, sigma)
    return n / (n.std() + 1e-6)


def candle():
    w, h = 26 * U, 100 * U
    x, y = grid(w, h)
    out = np.zeros((h, w, 4), np.float32)
    cx, half, top, bottom = 13, 4.6, 55.5, 100
    across = (x - cx) / half  # -1 .. 1 across the stick
    inside = (np.abs(across) <= 1) & (y >= top) & (y <= bottom)
    nz = np.sqrt(np.clip(1 - across**2, 0, 1))  # the cylinder's facing
    # a spiral stripe, wrapping round the stick: the phase follows the angle round the cylinder and the height
    ang = np.arcsin(np.clip(across, -1, 1))
    phase = (y * 0.55 + ang * 2.2) % (2 * math.pi)
    stripe = 0.5 + 0.5 * np.tanh(np.sin(phase) * 6)
    cream, pink = np.array([0.98, 0.93, 0.86]), np.array([0.9, 0.42, 0.56])
    col = cream * (1 - stripe[..., None]) + pink * stripe[..., None]
    # wax lit from the flame above and the room on the left; translucent near the top, where the flame shines through
    light = 0.38 + 0.55 * nz * (0.75 + 0.25 * -across) + 0.35 * np.exp(-(y - top) / 6)
    spec = 0.55 * np.exp(-((across + 0.42) ** 2) / 0.02)
    rgb = col * light[..., None] + spec[..., None]
    rgb *= (1 + 0.04 * noise((h, w), 1.5, 3))[..., None]  # the slight unevenness of poured wax
    edge = np.clip((1 - np.abs(across)) * half * U / 1.2, 0, 1) * np.clip((y - top) * U / 1.2, 0, 1) * np.clip((bottom - y) * U, 0, 1)
    a = inside * edge
    # a drip of melted wax down the front
    drip = np.exp(-(((x - (cx + 1.2)) / 0.9) ** 2)) * (y > top) * (y < top + 7) * np.clip(1 - (y - top) / 7, 0, 1)
    rgb += drip[..., None] * np.array([0.12, 0.1, 0.1]) * a[..., None]
    out[..., :3] = rgb
    out[..., 3] = a
    # the wick: dark, curling slightly, its tip glowing
    for k in range(60):
        t = k / 59
        wx, wy = cx + 0.6 * t * t, top - t * 5.8
        r = 0.55 if t < 0.85 else 0.65
        d = np.sqrt((x - wx) ** 2 + (y - wy) ** 2)
        m = np.clip((r - d) * U, 0, 1)
        c = np.array([0.08, 0.05, 0.04]) if t < 0.8 else np.array([0.9, 0.35, 0.1])
        out[..., :3] = out[..., :3] * (1 - m[..., None]) + c * m[..., None]
        out[..., 3] = np.maximum(out[..., 3], m)
    save(out, "glyph-candle.webp")

    # the flame and its glow, drawn above the wick, additive light stored as colour with alpha
    out = np.zeros((h, w, 4), np.float32)
    fx, fy = cx + 0.5, 44.2
    dy = (y - fy) / 6.2
    body = np.exp(-(((x - fx) / 2.6) ** 2 + np.where(dy < 0, dy / 1.75, dy / 0.62) ** 2))
    core = np.exp(-(((x - fx) / 1.05) ** 2 + ((y - fy - 1.6) / 3.2) ** 2))
    root = np.exp(-(((x - fx) / 1.6) ** 2 + ((y - fy - 5.2) / 1.0) ** 2))
    halo = np.exp(-(((x - fx) / 9) ** 2 + ((y - fy) / 11) ** 2)) * 0.5
    rgb = (body[..., None] * np.array([1.0, 0.62, 0.18]) * 1.4 + core[..., None] * np.array([1.0, 0.97, 0.85]) * 2.2
           + root[..., None] * np.array([0.3, 0.45, 1.0]) * 0.7 + halo[..., None] * np.array([1.0, 0.7, 0.35]))
    lum = rgb.max(axis=2)
    alpha = np.clip(lum, 0, 1)
    out[..., :3] = np.clip(rgb / np.maximum(lum, 1e-4)[..., None], 0, 1)  # colour; strength goes in alpha
    out[..., 3] = alpha
    save(out, "glyph-flame.webp")


def ring():
    w, h = 26 * U, 100 * U
    x, y = grid(w, h)
    out = np.zeros((h, w, 4), np.float32)
    rng = random.Random(11)
    cx, cy, a, b, t = 13, 77.5, 6.0, 22.0, 2.25  # the band: a tall, narrow ellipse; t is the tube's half thickness
    e = np.sqrt(((x - cx) / a) ** 2 + ((y - cy) / b) ** 2)
    # distance across the tube, measured in units along the local normal (the ellipse is narrow, so scale by axis)
    th = np.arctan2((y - cy) / b, (x - cx) / a)
    local = np.sqrt((a * np.cos(th)) ** 2 + (b * np.sin(th)) ** 2)
    u = (e - 1) * local / t  # -1 .. 1 across the tube
    m = np.clip((1 - np.abs(u)) * t * U / 1.0, 0, 1)
    nz = np.sqrt(np.clip(1 - u**2, 0, 1))
    # polished gold: mostly a reflection of the room, dark below, a bright window above, a hard highlight on the crown
    env = 0.42 + 0.6 * np.clip(-np.sin(th) * 0.5 + 0.5, 0, 1) ** 1.3
    stripes = 0.5 + 0.5 * np.cos(th * 5 + u * 1.5)
    spec = np.exp(-((u + 0.3) ** 2) / 0.025) * (0.5 + 0.5 * np.cos(th + 1.9)) * 1.4
    rim = np.exp(-((u - 0.75) ** 2) / 0.02) * 0.35
    light = env * (0.55 + 0.45 * stripes) * (0.35 + 0.65 * nz) + spec + rim
    gold = np.array([1.0, 0.74, 0.34])
    rgb = gold * light[..., None]
    rgb += np.clip(spec - 0.8, 0, None)[..., None] * 0.6  # highlights burn to white
    back = np.sin(th) < -0.15  # the far side of the band, seen through the ring: darker, partly hidden by the near side
    rgb = np.where(back[..., None], rgb * 0.72, rgb)
    out[..., :3], out[..., 3] = rgb, m
    # the setting: four prongs rising from the crown of the band to hold the stone
    for px in (10.3, 12.2, 13.8, 15.7):
        for k in range(30):
            tt = k / 29
            sx, sy = 13 + (px - 13) * (0.4 + 0.6 * tt), 55 - tt * 11
            d = np.sqrt((x - sx) ** 2 + (y - sy) ** 2)
            pm = np.clip((0.55 - d) * U, 0, 1)
            shade = 0.5 + 0.5 * (px > 13)
            out[..., :3] = out[..., :3] * (1 - pm[..., None]) + gold * (0.55 + 0.6 * shade * (1 - tt * 0.3)) * pm[..., None]
            out[..., 3] = np.maximum(out[..., 3], pm)
    # the stone, a brilliant cut seen from the side: crown facets above the girdle, pavilion below, each facet
    # throwing back either the light (white, a little blue or warm fire) or the dark room, which is what makes it sparkle
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    S = lambda px, py: (px * U, py * U)  # noqa: E731
    gx, gy, gw = 13, 41.8, 7.6  # girdle centre and half width
    table_w, crown_h, pav_h = 3.6, 3.0, 9.0
    crown = [S(gx - gw, gy), S(gx - table_w, gy - crown_h), S(gx + table_w, gy - crown_h), S(gx + gw, gy)]
    tones = [(255, 255, 255), (232, 240, 255), (40, 44, 62), (190, 205, 235), (255, 250, 236), (90, 98, 128), (255, 236, 210), (150, 170, 210)]
    xs_c = np.linspace(gx - gw, gx + gw, 7)
    for i in range(6):  # crown facets: triangles between girdle and table
        x0, x1 = xs_c[i], xs_c[i + 1]
        tx0 = gx - table_w + (2 * table_w) * (i / 6)
        tx1 = gx - table_w + (2 * table_w) * ((i + 1) / 6)
        d.polygon([S(x0, gy), S(x1, gy), S(tx1, gy - crown_h), S(tx0, gy - crown_h)], fill=tones[rng.randrange(len(tones))] + (255,))
    d.polygon([S(gx - table_w, gy - crown_h), S(gx + table_w, gy - crown_h), S(gx + table_w * 0.8, gy - crown_h - 0.35), S(gx - table_w * 0.8, gy - crown_h - 0.35)], fill=(250, 252, 255, 255))
    for i in range(6):  # pavilion facets meeting at the culet
        x0, x1 = xs_c[i], xs_c[i + 1]
        d.polygon([S(x0, gy), S(x1, gy), S(gx, gy + pav_h)], fill=tones[rng.randrange(len(tones))] + (255,))
    for i in range(7):  # facet edges
        d.line([S(xs_c[i], gy), S(gx, gy + pav_h)], fill=(120, 130, 160, 200), width=1)
    d.line([S(gx - gw, gy), S(gx + gw, gy)], fill=(225, 232, 248, 255), width=2)
    del crown
    stone = np.asarray(img.filter(ImageFilter.GaussianBlur(0.5)), np.float32) / 255
    sa = stone[..., 3:4]
    out[..., :3] = out[..., :3] * (1 - sa) + stone[..., :3] * sa
    out[..., 3] = np.maximum(out[..., 3], sa[..., 0])
    save(out, "glyph-ring.webp")


def marigold():
    n = 256
    ys, xs = np.mgrid[:n, :n].astype(np.float32)
    x, y = (xs - n / 2) / (n / 2), (ys - n / 2) / (n / 2)
    r = np.sqrt(x**2 + y**2)
    th = np.arctan2(y, x)
    wob = noise((n, n), 4, 5) * 0.025
    R = 0.9 + 0.045 * np.sin(th * 23) + 0.03 * np.sin(th * 41 + 1) + wob  # the ruffled outline
    alpha = np.clip((R - r) * n / 3, 0, 1)
    # rings of frilled petals, each ring's frills offset from the last; shadows in the folds between petals
    rr = r / R
    ring_i = rr * 7
    frill = np.cos(th * (14 + np.floor(ring_i) * 4) + np.floor(ring_i) * 1.7 + noise((n, n), 2, 9) * 0.6)
    fold = 0.5 + 0.5 * np.cos((ring_i % 1) * math.pi)  # dark at each ring's inner edge, where the next row overlaps
    dome = np.sqrt(np.clip(1 - rr**2 * 0.85, 0, 1))  # the head is a dome, lit from the upper left
    lit = np.clip(0.55 + 0.45 * (-x * 0.5 - y * 0.6 + dome * 0.8), 0, 1.2)
    shade = lit * (0.55 + 0.25 * frill + 0.2 * fold)
    deep, mid, bright = np.array([0.62, 0.2, 0.0]), np.array([0.96, 0.46, 0.04]), np.array([1.0, 0.74, 0.2])
    tt = np.clip(shade, 0, 1)[..., None]
    col = np.where(tt < 0.55, deep + (mid - deep) * (tt / 0.55), mid + (bright - mid) * ((tt - 0.55) / 0.45))
    col *= (0.75 + 0.25 * rr)[..., None]  # the centre is deeper, tighter
    out = np.zeros((n, n, 4), np.float32)
    out[..., :3], out[..., 3] = col, alpha
    save(out, "glyph-marigold.webp")


def turmeric():
    w, h = 640, 240
    n1 = noise((h, w), 1.0, 21)
    smear = gaussian_filter(np.random.default_rng(4).standard_normal((h, w)).astype(np.float32), (5, 9))  # dabs of paste
    smear /= smear.std()
    height = smear * 0.45 + n1 * 0.15 + noise((h, w), 12, 8) * 0.8
    # the paste's surface lit from above: a soft sheen on the ridges, deeper colour in the hollows
    gy, gx = np.gradient(gaussian_filter(height, 1.2))
    shade = np.clip(0.8 - gy * 1.6 - gx * 0.6, 0, 1.4)
    base = np.array([0.98, 0.66, 0.06])
    deep = np.array([0.82, 0.42, 0.02])
    t = np.clip(0.5 + height * 0.22, 0, 1)[..., None]
    col = deep + (base - deep) * t
    col = col * shade[..., None] + np.clip(shade - 1.0, 0, None)[..., None] * 0.8
    grain = noise((h, w), 0.6, 33) * 0.035
    col += grain[..., None]
    out = np.ones((h, w, 4), np.float32)
    out[..., :3] = col
    save(out, "tex-turmeric.webp", 84)


def henna():
    w, h = 640, 240
    S = 3
    img = Image.new("L", (w * S, h * S), 0)
    d = ImageDraw.Draw(img)
    rng = random.Random(7)
    # the line work: paisleys, petals, dot rows and a fine net, as a hand would draw them
    for _ in range(22):
        cx, cy, R = rng.uniform(0, w) * S, rng.uniform(0, h) * S, rng.uniform(12, 26) * S
        for ring_r, n in ((0.35, 8), (0.65, 12), (1.0, 18)):
            for k in range(n):
                a = k / n * 2 * math.pi
                px, py = cx + math.cos(a) * R * ring_r, cy + math.sin(a) * R * ring_r
                pl = R * 0.22
                pts = [(px + math.cos(a) * pl * math.cos(t) - math.sin(a) * pl * 0.45 * math.sin(t), py + math.sin(a) * pl * math.cos(t) + math.cos(a) * pl * 0.45 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 18)]
                d.line(pts, fill=255, width=S)
            d.ellipse([cx - R * (ring_r + 0.12), cy - R * (ring_r + 0.12), cx + R * (ring_r + 0.12), cy + R * (ring_r + 0.12)], outline=255, width=max(1, S - 1))
        d.ellipse([cx - 4 * S, cy - 4 * S, cx + 4 * S, cy + 4 * S], fill=255)
    for i in range(0, w * S, 9 * S):  # a fine net in the gaps
        d.line([(i, 0), (i + h * S * 0.6, h * S)], fill=150, width=1)
        d.line([(i, 0), (i - h * S * 0.6, h * S)], fill=150, width=1)
    lines = np.asarray(img.resize((w, h), Image.LANCZOS), np.float32) / 255
    lines = gaussian_filter(lines, 0.4)
    # the stain: orange-brown, uneven, darker where the paste sat longer
    stain = noise((h, w), 10, 3) * 0.5 + noise((h, w), 2, 4) * 0.2
    light, dark = np.array([0.86, 0.42, 0.16]), np.array([0.55, 0.2, 0.06])
    t = np.clip(0.5 + stain * 0.4, 0, 1)[..., None]
    col = dark + (light - dark) * t
    ink = np.array([0.3, 0.08, 0.02])
    col = col * (1 - lines[..., None] * 0.85) + ink * lines[..., None] * 0.85
    out = np.ones((h, w, 4), np.float32)
    out[..., :3] = col
    save(out, "tex-henna.webp", 84)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    candle()
    ring()
    marigold()
    turmeric()
    henna()
