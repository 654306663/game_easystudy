"""Generate the cover and diagrams for the Xingya Island design document.

All artwork is original procedural illustration built with Pillow; no external
images, fonts, or copyrighted assets are used.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

FONT_REG = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_LIGHT = r"C:\Windows\Fonts\msyhl.ttc"

# Brand palette
PINE = (15, 54, 52)
PINE_DEEP = (9, 39, 38)
PINE_MID = (25, 76, 69)
INK = (20, 56, 52)
TEXT = (37, 55, 51)
MUTED = (101, 116, 111)
PAPER = (251, 248, 241)
CARD = (255, 254, 250)
LINE = (222, 225, 214)
MINT = (226, 241, 232)
MINT_SOFT = (238, 247, 241)
CREAM = (246, 240, 224)
CORAL = (232, 121, 91)
CORAL_DEEP = (200, 90, 64)
GOLD = (234, 177, 68)
GOLD_DEEP = (199, 140, 39)
BLUE = (78, 147, 194)
BLUE_DEEP = (47, 112, 158)
GREEN = (101, 166, 114)
GREEN_DEEP = (57, 122, 83)


def font(size: int, weight: str = "regular") -> ImageFont.FreeTypeFont:
    path = {"regular": FONT_REG, "bold": FONT_BOLD, "light": FONT_LIGHT}[weight]
    return ImageFont.truetype(path, size)


def rgba(color: tuple[int, int, int], alpha: int = 255) -> tuple[int, int, int, int]:
    return (*color, alpha)


def vertical_gradient(w: int, h: int, c1: tuple, c2: tuple) -> Image.Image:
    """Diagonal gradient with subtle paper grain, returned as RGBA."""
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    t = np.clip(0.58 * yy + 0.42 * xx, 0.0, 1.0)[..., None]
    a = np.array(c1, dtype=np.float32)
    b = np.array(c2, dtype=np.float32)
    arr = a * (1.0 - t) + b * t
    rng = np.random.default_rng(7)
    grain = rng.normal(0.0, 2.2, (h, w, 1)).astype(np.float32)
    arr = np.clip(arr + grain, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def soft_shape(
    img: Image.Image,
    draw_fn,
    blur: float,
    offset: tuple[int, int] = (0, 0),
    opacity: float = 1.0,
) -> None:
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(layer))
    if opacity < 1.0:
        a = layer.getchannel("A").point(lambda v: int(v * opacity))
        layer.putalpha(a)
    if blur:
        layer = layer.filter(ImageFilter.GaussianBlur(blur))
    if offset != (0, 0):
        shifted = Image.new("RGBA", img.size, (0, 0, 0, 0))
        shifted.alpha_composite(layer, dest=offset)
        layer = shifted
    img.alpha_composite(layer)


def rounded_card(
    img: Image.Image,
    box: tuple[int, int, int, int],
    radius: int,
    fill: tuple,
    outline: tuple | None = None,
    width: int = 2,
    shadow: bool = True,
    shadow_alpha: int = 44,
    shadow_blur: int = 18,
    shadow_offset: tuple[int, int] = (0, 10),
) -> None:
    if shadow:
        def shadow_fn(d):
            d.rounded_rectangle(
                (box[0], box[1] + 4, box[2], box[3] + 4),
                radius=radius,
                fill=rgba((15, 48, 43), shadow_alpha),
            )
        soft_shape(img, shadow_fn, shadow_blur, shadow_offset)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def draw_spaced_text(
    img: Image.Image,
    text: str,
    xy: tuple[float, float],
    fnt: ImageFont.FreeTypeFont,
    fill: tuple,
    spacing: float,
    anchor: str = "la",
) -> float:
    """Draw text with extra tracking; returns the end x position."""
    d = ImageDraw.Draw(img)
    x, y = xy
    widths = [d.textlength(ch, font=fnt) for ch in text]
    total = sum(widths) + spacing * max(0, len(text) - 1)
    if anchor.startswith("m"):
        x -= total / 2
    elif anchor.startswith("r"):
        x -= total
    for ch, w in zip(text, widths):
        d.text((x, y), ch, font=fnt, fill=fill, anchor="l" + anchor[1:])
        x += w + spacing
    return x


def polygon_regular(
    cx: float,
    cy: float,
    radius: float,
    n: int,
    rotation: float = 0.0,
    inner: float | None = None,
) -> list[tuple[float, float]]:
    pts = []
    for i in range(n):
        ang = rotation + i * math.tau / n
        r = radius if inner is None or i % 2 == 0 else inner
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts


def star_points(cx: float, cy: float, outer: float, inner: float, n: int = 4, rot: float = -math.pi / 2):
    return polygon_regular(cx, cy, outer, n * 2, rotation=rot, inner=inner)


def blob_points(
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    seed: int = 1,
    wobble: float = 0.035,
    n: int = 260,
) -> list[tuple[float, float]]:
    rng = random.Random(seed)
    p1, p2, p3 = rng.random() * math.tau, rng.random() * math.tau, rng.random() * math.tau
    pts = []
    for i in range(n):
        ang = math.tau * i / n
        r = 1.0 + wobble * math.sin(3 * ang + p1) + wobble * 0.65 * math.sin(5 * ang + p2) + wobble * 0.35 * math.sin(7 * ang + p3)
        pts.append((cx + rx * r * math.cos(ang), cy + ry * r * math.sin(ang)))
    return pts


def draw_arrow(
    draw: ImageDraw.ImageDraw,
    p1: tuple[float, float],
    p2: tuple[float, float],
    fill: tuple,
    width: int = 8,
    head: int = 26,
    dashed: bool = False,
) -> None:
    x1, y1 = p1
    x2, y2 = p2
    ang = math.atan2(y2 - y1, x2 - x1)
    bx = x2 - head * 0.86 * math.cos(ang)
    by = y2 - head * 0.86 * math.sin(ang)
    if dashed:
        dist = math.hypot(bx - x1, by - y1)
        steps = max(2, int(dist / 30))
        for i in range(steps):
            if i % 2 == 0:
                a0 = i / steps
                a1 = (i + 0.62) / steps
                draw.line(
                    (x1 + (bx - x1) * a0, y1 + (by - y1) * a0, x1 + (bx - x1) * a1, y1 + (by - y1) * a1),
                    fill=fill,
                    width=width,
                )
    else:
        draw.line((x1, y1, bx, by), fill=fill, width=width)
    hx, hy = x2, y2
    left = (hx - head * math.cos(ang - 0.48), hy - head * math.sin(ang - 0.48))
    right = (hx - head * math.cos(ang + 0.48), hy - head * math.sin(ang + 0.48))
    draw.polygon([(hx, hy), left, right], fill=fill)


def sparkle(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, fill: tuple) -> None:
    draw.polygon(star_points(cx, cy, r, r * 0.25, n=4), fill=fill)


def dashed_curve(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    fill: tuple,
    width: int,
    dash: float = 26,
    gap: float = 20,
) -> None:
    """Approximate a polyline with dashes."""
    carry = 0.0
    on = True
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        seg = math.hypot(x2 - x1, y2 - y1)
        if seg == 0:
            continue
        pos = 0.0
        while pos < seg:
            target = dash if on else gap
            remaining = target - carry
            step = min(remaining, seg - pos)
            if on:
                a = pos / seg
                b = (pos + step) / seg
                draw.line(
                    (x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b),
                    fill=fill,
                    width=width,
                )
            pos += step
            carry += step
            if carry >= target - 0.01:
                carry = 0.0
                on = not on


def bezier(p0, p1, p2, p3, n: int = 40) -> list[tuple[float, float]]:
    pts = []
    for i in range(n + 1):
        t = i / n
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


# ---------------------------------------------------------------------------
# Cover
# ---------------------------------------------------------------------------


def draw_cover_logo(img: Image.Image, x: int, y: int, d: int = 132) -> None:
    draw = ImageDraw.Draw(img)
    cx, cy = x + d / 2, y + d / 2
    draw.ellipse((x, y, x + d, y + d), fill=rgba(CREAM))
    colors = [CORAL, GOLD, BLUE, GREEN]
    for i, col in enumerate(colors):
        ang = -math.pi / 2 + i * math.pi / 2
        px = cx + 25 * math.cos(ang)
        py = cy + 25 * math.sin(ang)
        draw.ellipse((px - 23, py - 13, px + 23, py + 13), fill=rgba(col, 240))
        # Rotated leaf is approximated by a second narrow ellipse.
        draw.ellipse((px - 9, py - 25, px + 9, py + 22), fill=rgba(col, 240))
    draw.ellipse((cx - 13, cy - 13, cx + 13, cy + 13), fill=rgba(CREAM))
    draw.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=rgba(GOLD_DEEP))


def draw_tree(img: Image.Image, cx: float, base_y: float, scale: float = 1.0) -> None:
    draw = ImageDraw.Draw(img)
    # Trunk
    trunk = [
        (cx - 22 * scale, base_y),
        (cx - 13 * scale, base_y - 90 * scale),
        (cx - 30 * scale, base_y - 150 * scale),
        (cx - 4 * scale, base_y - 128 * scale),
        (cx + 18 * scale, base_y - 170 * scale),
        (cx + 15 * scale, base_y - 92 * scale),
        (cx + 30 * scale, base_y),
    ]
    draw.polygon(trunk, fill=(104, 72, 47, 255))
    draw.line((cx - 4 * scale, base_y - 5 * scale, cx - 2 * scale, base_y - 90 * scale), fill=(133, 94, 61, 255), width=max(3, int(8 * scale)))
    # Foliage clusters, back to front
    clusters = [
        (-78, -205, 86, 76, (58, 126, 86)),
        (79, -212, 94, 80, (57, 122, 84)),
        (4, -282, 112, 98, (83, 151, 100)),
        (-112, -270, 70, 62, (101, 170, 112)),
        (118, -292, 68, 58, (115, 176, 118)),
        (-24, -342, 84, 72, (131, 187, 122)),
        (38, -340, 70, 60, (153, 199, 128)),
    ]
    for dx, dy, rx, ry, col in clusters:
        ex = cx + dx * scale
        ey = base_y + dy * scale
        draw.ellipse(
            (ex - rx * scale, ey - ry * scale, ex + rx * scale, ey + ry * scale),
            fill=rgba(col),
            outline=rgba((40, 96, 70), 70),
            width=3,
        )
    # Tiny fruit / knowledge lights in four subject colours
    for dx, dy, col in [
        (-118, -246, CORAL),
        (126, -262, GOLD),
        (-14, -320, BLUE),
        (70, -343, GREEN),
    ]:
        ex = cx + dx * scale
        ey = base_y + dy * scale
        draw.ellipse((ex - 12 * scale, ey - 12 * scale, ex + 12 * scale, ey + 12 * scale), fill=rgba(col), outline=rgba(tuple(max(0, c - 34) for c in col), 190), width=3)
    # Star on top
    sparkle(draw, cx + 12, base_y - 402, 38 * scale, rgba(GOLD))
    sparkle(draw, cx + 12, base_y - 402, 20 * scale, rgba(CREAM, 230))


def draw_pagoda(img: Image.Image, cx: float, base_y: float, scale: float = 1.0) -> None:
    d = ImageDraw.Draw(img)
    cream = (247, 236, 213)
    roof = CORAL
    roof_dark = CORAL_DEEP
    # base
    d.rounded_rectangle((cx - 88 * scale, base_y - 22 * scale, cx + 88 * scale, base_y + 8 * scale), radius=12, fill=rgba((228, 217, 194)))
    d.rounded_rectangle((cx - 68 * scale, base_y - 80 * scale, cx + 68 * scale, base_y - 16 * scale), radius=8, fill=rgba(cream))
    for i in range(2):
        y = base_y - 80 * scale - i * 72 * scale
        w = (118 - i * 22) * scale
        d.rounded_rectangle((cx - w * 0.64, y - 56 * scale, cx + w * 0.64, y + 2 * scale), radius=8, fill=rgba(cream))
        # curved roof
        roof_pts = [
            (cx - w, y - 36 * scale),
            (cx - w * 0.72, y - 56 * scale),
            (cx - w * 0.32, y - 68 * scale),
            (cx, y - 86 * scale),
            (cx + w * 0.32, y - 68 * scale),
            (cx + w * 0.72, y - 56 * scale),
            (cx + w, y - 36 * scale),
            (cx + w * 0.76, y - 42 * scale),
            (cx - w * 0.76, y - 42 * scale),
        ]
        d.polygon(roof_pts, fill=rgba(roof))
        d.line((cx - w * 0.78, y - 40 * scale, cx + w * 0.78, y - 40 * scale), fill=rgba(roof_dark), width=max(2, int(4 * scale)))
        d.rectangle((cx - 7 * scale, y - 36 * scale, cx + 7 * scale, y - 4 * scale), fill=rgba(roof_dark, 220))
    # top roof + spire
    y = base_y - 224 * scale
    d.polygon(
        [
            (cx, y - 52 * scale),
            (cx + 56 * scale, y - 4 * scale),
            (cx + 40 * scale, y + 4 * scale),
            (cx - 40 * scale, y + 4 * scale),
            (cx - 56 * scale, y - 4 * scale),
        ],
        fill=rgba(roof),
    )
    d.line((cx, y - 52 * scale, cx, y - 88 * scale), fill=rgba(GOLD_DEEP), width=max(4, int(7 * scale)))
    d.ellipse((cx - 9 * scale, y - 98 * scale, cx + 9 * scale, y - 80 * scale), fill=rgba(GOLD))
    # warm window
    d.ellipse((cx - 14 * scale, base_y - 64 * scale, cx + 14 * scale, base_y - 36 * scale), fill=rgba(GOLD, 235))
    d.line((cx, base_y - 64 * scale, cx, base_y - 36 * scale), fill=rgba(roof_dark, 160), width=3)


def draw_gear_tower(img: Image.Image, cx: float, base_y: float, scale: float = 1.0) -> None:
    d = ImageDraw.Draw(img)
    cream = (247, 236, 213)
    d.rounded_rectangle((cx - 94 * scale, base_y - 26 * scale, cx + 94 * scale, base_y + 8 * scale), radius=12, fill=rgba((224, 213, 190)))
    d.rounded_rectangle((cx - 68 * scale, base_y - 172 * scale, cx + 68 * scale, base_y - 18 * scale), radius=14, fill=rgba(cream))
    d.rounded_rectangle((cx - 50 * scale, base_y - 150 * scale, cx + 50 * scale, base_y - 42 * scale), radius=10, fill=rgba((232, 219, 193)))
    # Gear
    gy = base_y - 262 * scale
    outer = 78 * scale
    inner = 62 * scale
    pts = []
    teeth = 12
    for i in range(teeth * 2):
        ang = i * math.pi / teeth
        r = outer if i % 2 == 0 else inner
        pts.append((cx + r * math.cos(ang), gy + r * math.sin(ang)))
    d.polygon(pts, fill=rgba(GOLD))
    d.ellipse((cx - 48 * scale, gy - 48 * scale, cx + 48 * scale, gy + 48 * scale), fill=rgba(GOLD_DEEP))
    d.ellipse((cx - 24 * scale, gy - 24 * scale, cx + 24 * scale, gy + 24 * scale), fill=rgba(cream))
    d.ellipse((cx - 8 * scale, gy - 8 * scale, cx + 8 * scale, gy + 8 * scale), fill=rgba(GOLD_DEEP))
    # smaller gear
    gx, gyy = cx + 76 * scale, base_y - 194 * scale
    pts = []
    for i in range(16):
        ang = i * math.pi / 8
        r = (34 if i % 2 == 0 else 26) * scale
        pts.append((gx + r * math.cos(ang), gyy + r * math.sin(ang)))
    d.polygon(pts, fill=rgba((244, 201, 107)))
    d.ellipse((gx - 12 * scale, gyy - 12 * scale, gx + 12 * scale, gyy + 12 * scale), fill=rgba(GOLD_DEEP))
    # Clock / window
    d.ellipse((cx - 26 * scale, base_y - 118 * scale, cx + 26 * scale, base_y - 66 * scale), fill=rgba(BLUE_DEEP, 235))
    d.line((cx, base_y - 93 * scale, cx, base_y - 108 * scale), fill=rgba(CREAM), width=4)
    d.line((cx, base_y - 93 * scale, cx + 13 * scale, base_y - 86 * scale), fill=rgba(CREAM), width=4)


def draw_lighthouse(img: Image.Image, cx: float, base_y: float, scale: float = 1.0) -> None:
    d = ImageDraw.Draw(img)
    cream = (247, 236, 213)
    # rocks
    d.ellipse((cx - 96 * scale, base_y - 28 * scale, cx - 8 * scale, base_y + 22 * scale), fill=rgba((92, 107, 101)))
    d.ellipse((cx - 24 * scale, base_y - 16 * scale, cx + 96 * scale, base_y + 26 * scale), fill=rgba((113, 126, 118)))
    d.ellipse((cx - 28 * scale, base_y - 32 * scale, cx + 48 * scale, base_y + 8 * scale), fill=rgba((214, 204, 182)))
    # tower body
    top_w, bot_w = 38 * scale, 68 * scale
    top_y, bot_y = base_y - 274 * scale, base_y - 26 * scale
    body = [(cx - top_w, top_y), (cx + top_w, top_y), (cx + bot_w, bot_y), (cx - bot_w, bot_y)]
    d.polygon(body, fill=rgba(cream))
    # stripes clipped by drawing horizontal bands as trapezoids
    bands = [(0.10, 0.30), (0.50, 0.70)]
    for a, b in bands:
        ya = top_y + (bot_y - top_y) * a
        yb = top_y + (bot_y - top_y) * b
        wa = top_w + (bot_w - top_w) * a
        wb = top_w + (bot_w - top_w) * b
        d.polygon(
            [(cx - wa, ya), (cx + wa, ya), (cx + wb, yb), (cx - wb, yb)],
            fill=rgba(BLUE),
        )
    d.rectangle((cx - 20 * scale, base_y - 96 * scale, cx + 20 * scale, base_y - 56 * scale), fill=rgba(BLUE_DEEP, 235))
    d.rectangle((cx - 20 * scale, base_y - 116 * scale, cx + 20 * scale, base_y - 98 * scale), fill=rgba((214, 211, 199)))
    # gallery and lantern
    gy = top_y - 8 * scale
    d.rounded_rectangle((cx - 56 * scale, gy - 16 * scale, cx + 56 * scale, gy + 14 * scale), radius=6, fill=rgba(BLUE_DEEP))
    d.rectangle((cx - 37 * scale, gy - 82 * scale, cx + 37 * scale, gy - 20 * scale), fill=rgba((255, 233, 167)))
    for dx in (-20, 0, 20):
        d.line((cx + dx * scale, gy - 82 * scale, cx + dx * scale, gy - 20 * scale), fill=rgba(BLUE_DEEP, 190), width=max(2, int(5 * scale)))
    d.polygon([(cx - 54 * scale, gy - 82 * scale), (cx, gy - 142 * scale), (cx + 54 * scale, gy - 82 * scale)], fill=rgba(BLUE_DEEP))
    d.ellipse((cx - 10 * scale, gy - 156 * scale, cx + 10 * scale, gy - 136 * scale), fill=rgba(GOLD))


def draw_lab(img: Image.Image, cx: float, base_y: float, scale: float = 1.0) -> None:
    d = ImageDraw.Draw(img)
    cream = (247, 236, 213)
    d.rounded_rectangle((cx - 100 * scale, base_y - 24 * scale, cx + 100 * scale, base_y + 8 * scale), radius=12, fill=rgba((222, 216, 198)))
    # main dome
    d.ellipse((cx - 92 * scale, base_y - 156 * scale, cx + 92 * scale, base_y + 24 * scale), fill=rgba(GREEN))
    d.rectangle((cx - 92 * scale, base_y - 68 * scale, cx + 92 * scale, base_y - 6 * scale), fill=rgba(GREEN))
    d.ellipse((cx - 58 * scale, base_y - 132 * scale, cx + 28 * scale, base_y - 56 * scale), fill=rgba((197, 226, 184), 130))
    # glass front
    d.rounded_rectangle((cx - 38 * scale, base_y - 94 * scale, cx + 50 * scale, base_y - 18 * scale), radius=16, fill=rgba((214, 237, 219), 235), outline=rgba((43, 104, 80)), width=max(2, int(5 * scale)))
    # flask icon inside
    fx, fy = cx + 6 * scale, base_y - 60 * scale
    d.polygon(
        [
            (fx - 8 * scale, fy - 42 * scale),
            (fx + 8 * scale, fy - 42 * scale),
            (fx + 8 * scale, fy - 18 * scale),
            (fx + 25 * scale, fy + 16 * scale),
            (fx - 25 * scale, fy + 16 * scale),
            (fx - 8 * scale, fy - 18 * scale),
        ],
        fill=rgba(BLUE_DEEP, 210),
    )
    d.ellipse((fx - 25 * scale, fy + 3 * scale, fx + 25 * scale, fy + 30 * scale), fill=rgba(GREEN_DEEP))
    d.line((fx - 15 * scale, fy - 42 * scale, fx + 15 * scale, fy - 42 * scale), fill=rgba((58, 100, 87)), width=max(3, int(7 * scale)))
    # side tower with antenna
    d.rounded_rectangle((cx + 72 * scale, base_y - 176 * scale, cx + 116 * scale, base_y - 10 * scale), radius=14, fill=rgba(cream))
    d.rounded_rectangle((cx + 84 * scale, base_y - 152 * scale, cx + 104 * scale, base_y - 92 * scale), radius=8, fill=rgba(BLUE))
    d.line((cx + 94 * scale, base_y - 176 * scale, cx + 94 * scale, base_y - 244 * scale), fill=rgba(GOLD_DEEP), width=max(4, int(7 * scale)))
    d.ellipse((cx + 82 * scale, base_y - 262 * scale, cx + 106 * scale, base_y - 238 * scale), fill=rgba(GOLD))
    # leaf
    d.ellipse((cx - 74 * scale, base_y - 110 * scale, cx - 36 * scale, base_y - 62 * scale), fill=rgba((123, 181, 112)))
    d.line((cx - 62 * scale, base_y - 72 * scale, cx - 48 * scale, base_y - 94 * scale), fill=rgba((53, 112, 76)), width=4)


def draw_cover() -> None:
    W, H = 2100, 2970
    img = vertical_gradient(W, H, (21, 68, 62), (7, 34, 34))

    # --- Background texture: contour lines, stars, soft glows -----------------
    bg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    rng = random.Random(42)
    for _ in range(110):
        x = rng.uniform(0, W)
        y = rng.uniform(0, 1650)
        r = rng.choice([2, 2, 3, 4, 5])
        bd.ellipse((x - r, y - r, x + r, y + r), fill=rgba(CREAM, rng.randint(22, 85)))
    for i in range(7):
        bd.ellipse(
            (W - 560 - i * 74, -300 - i * 74, W + 560 + i * 74, 780 + i * 74),
            outline=rgba(CREAM, 17 + i * 2),
            width=3,
        )
    for i in range(6):
        bd.arc(
            (-450 - i * 80, H - 920 - i * 80, 900 - i * 80, H + 400 - i * 80),
            start=285,
            end=35,
            fill=rgba(CREAM, 15),
            width=3,
        )
    img.alpha_composite(bg)

    soft_shape(
        img,
        lambda d: d.ellipse((910, 480, 1580, 1020), fill=rgba((242, 198, 109), 25)),
        150,
    )
    soft_shape(
        img,
        lambda d: d.ellipse((460, 1640, 2080, 2660), fill=rgba((83, 171, 151), 38)),
        160,
    )

    d = ImageDraw.Draw(img)
    # Brand lockup
    draw_cover_logo(img, 148, 148, 124)
    d = ImageDraw.Draw(img)
    d.text((312, 150), "星芽岛", font=font(64, "bold"), fill=rgba(CREAM), anchor="la")
    draw_spaced_text(img, "XINGYA ISLAND", (318, 236), font(25, "bold"), rgba((191, 220, 202)), 7.0)

    # Top right edition marker
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((W - 310, 158, W - 148, 226), radius=34, fill=None, outline=rgba(CREAM, 100), width=3)
    d.text((W - 229, 192), "v1.0", font=font(36, "bold"), fill=rgba(CREAM), anchor="mm")

    # Title block
    d = ImageDraw.Draw(img)
    d.line((152, 792, 248, 792), fill=rgba(GOLD), width=7)
    draw_spaced_text(img, "DESIGN DOCUMENT  /  PRODUCT & SYSTEM", (270, 774), font(27, "bold"), rgba((225, 204, 156)), 4.2)

    d = ImageDraw.Draw(img)
    d.text((142, 854), "星芽岛", font=font(302, "bold"), fill=rgba(CREAM), anchor="la")
    d.text((154, 1226), "小学生娱乐学习平台", font=font(104, "bold"), fill=rgba((223, 237, 220)), anchor="la")
    d.text((156, 1380), "产品与系统设计文档", font=font(67, "light"), fill=rgba((194, 220, 202)), anchor="la")
    d.text((154, 1488), "让每一次动手，都让知识发芽。", font=font(47, "light"), fill=rgba((225, 204, 156)), anchor="la")

    # Feature pill
    pill = (156, 1587, 1016, 1681)
    d.rounded_rectangle(pill, radius=47, fill=rgba((37, 87, 78)), outline=rgba(CREAM, 105), width=2)
    draw_spaced_text(img, "HTML5  ·  WEBGL2  ·  LOCAL-FIRST  ·  NO VIDEO", (218, 1619), font(30, "bold"), rgba((229, 238, 225)), 1.8)

    # --- Island illustration --------------------------------------------------
    # Water rings
    soft_shape(
        img,
        lambda dd: dd.ellipse((420, 1980, 2040, 2740), fill=rgba((8, 30, 30), 110)),
        80,
    )
    d = ImageDraw.Draw(img)
    for i, (rx, ry, a, w) in enumerate(
        [(790, 360, 36, 5), (700, 315, 54, 4), (610, 272, 72, 3), (520, 235, 86, 3)]
    ):
        pts = blob_points(1260, 2364, rx, ry, seed=11 + i, wobble=0.045)
        d.line(pts + [pts[0]], fill=rgba((117, 188, 168), a), width=w, joint="curve")
    for i in range(3):
        d.arc((540 + i * 26, 2150 + i * 20, 1920 - i * 40, 2520 - i * 10), start=28, end=152, fill=rgba((110, 185, 161), 55), width=4)

    # Island slab
    top_pts = blob_points(1260, 2310, 660, 330, seed=5, wobble=0.04)
    bottom_pts = [(x, y + 104) for x, y in top_pts]
    side_pts = bottom_pts + list(reversed(top_pts))
    soft_shape(img, lambda dd: dd.polygon([(x, y + 46) for x, y in top_pts], fill=rgba((0, 0, 0), 110)), 40)
    d = ImageDraw.Draw(img)
    d.polygon(side_pts, fill=rgba((37, 92, 79)))
    d.polygon([(x, y + 58) for x, y in top_pts], fill=rgba((27, 75, 65)))
    d.polygon(top_pts, fill=rgba((209, 222, 187)))
    # top surface layers
    inner_top = blob_points(1260, 2286, 570, 274, seed=6, wobble=0.045)
    d.polygon(inner_top, fill=rgba((224, 232, 202)))
    # little grass patches
    rng2 = random.Random(9)
    for _ in range(70):
        ang = rng2.uniform(0, math.tau)
        rr = math.sqrt(rng2.random())
        gx = 1260 + 560 * rr * math.cos(ang)
        gy = 2288 + 270 * rr * math.sin(ang)
        d.arc((gx - 16, gy - 10, gx + 16, gy + 10), start=200, end=340, fill=rgba((143, 176, 127), 120), width=4)

    # Paths
    path_color = rgba((250, 242, 220), 215)
    paths = [
        bezier((1260, 2245), (1140, 2170), (1030, 2150), (940, 2140)),
        bezier((1260, 2245), (1380, 2160), (1490, 2150), (1575, 2140)),
        bezier((1260, 2245), (1130, 2370), (960, 2440), (790, 2470)),
        bezier((1260, 2245), (1400, 2360), (1550, 2430), (1695, 2450)),
    ]
    for pts in paths:
        dashed_curve(d, pts, path_color, width=9, dash=22, gap=18)
    # Turn paths toward landmark doors
    d = ImageDraw.Draw(img)
    d.ellipse((1250, 2258, 1270, 2278), fill=rgba(GOLD))
    # Make central plaza pad
    d.ellipse((1118, 2208, 1402, 2334), fill=rgba((236, 228, 205)))
    d.ellipse((1144, 2222, 1376, 2320), outline=rgba((194, 174, 138), 200), width=5)

    # Small background trees and rocks on island before landmarks
    def small_tree(x, y, s=1.0, col=(93, 147, 98)):
        d.rectangle((x - 6 * s, y - 44 * s, x + 6 * s, y + 2 * s), fill=rgba((106, 77, 53)))
        d.ellipse((x - 36 * s, y - 100 * s, x + 36 * s, y - 34 * s), fill=rgba(col))
        d.ellipse((x - 26 * s, y - 126 * s, x + 25 * s, y - 70 * s), fill=rgba(tuple(min(255, c + 20) for c in col)))

    for (x, y, s, col) in [
        (660, 2130, 0.70, (94, 148, 100)),
        (1120, 1950, 0.64, (109, 159, 108)),
        (1400, 1960, 0.64, (105, 157, 112)),
        (1840, 2100, 0.72, (92, 147, 103)),
        (1830, 2410, 0.62, (110, 160, 112)),
        (1110, 2490, 0.66, (95, 151, 108)),
        (590, 2390, 0.62, (115, 161, 113)),
    ]:
        small_tree(x, y, s, col)
    # rocks
    for (x, y, rx, ry, col) in [
        (590, 2280, 50, 26, (146, 157, 144)),
        (1895, 2210, 46, 22, (135, 149, 137)),
        (1518, 2518, 38, 20, (128, 146, 133)),
        (487, 2400, 22, 14, (130, 148, 139)),
    ]:
        d.ellipse((x - rx, y - ry, x + rx, y + ry), fill=rgba(col))

    # Landmarks
    draw_pagoda(img, 925, 2150, 0.94)
    draw_gear_tower(img, 1585, 2150, 0.93)
    draw_lighthouse(img, 760, 2495, 0.92)
    draw_lab(img, 1718, 2470, 0.92)

    # Central tree, drawn after the roads
    draw_tree(img, 1260, 2320, 1.14)
    # central plaque
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((1142, 2430, 1380, 2498), radius=34, fill=rgba((244, 236, 216)), outline=rgba((184, 160, 119)), width=4)
    d.text((1261, 2462), "星芽树", font=font(39, "bold"), fill=rgba(PINE), anchor="mm")

    # Little fireflies & stars around illustration
    for (x, y, r, a) in [
        (545, 1880, 12, 190), (1920, 1780, 10, 170), (2020, 2050, 7, 140),
        (390, 2120, 8, 140), (1500, 1720, 8, 150), (1080, 1800, 7, 170),
        (1940, 2510, 9, 150), (310, 2500, 6, 120), (650, 1770, 6, 130),
    ]:
        sparkle(d, x, y, r, rgba(GOLD, a))

    # Bottom metadata
    d.line((150, 2798, W - 150, 2798), fill=rgba(CREAM, 45), width=2)
    d = ImageDraw.Draw(img)
    draw_spaced_text(img, "2026.12  ·  DESIGN REVIEW DRAFT", (152, 2836), font(27, "bold"), rgba((192, 212, 195)), 2.6)
    d.text((W - 152, 2834), "内部资料  ·  星芽岛项目组", font=font(28, "regular"), fill=rgba((188, 210, 194)), anchor="ra")

    # Save at 2100x2970; this is ~254 dpi at 21 cm width.
    img.convert("RGB").save(ASSETS / "cover.png", optimize=True)
    print("cover saved", (ASSETS / "cover.png").stat().st_size)


# ---------------------------------------------------------------------------
# Shared diagram helpers
# ---------------------------------------------------------------------------


def diagram_canvas(w: int, h: int) -> Image.Image:
    return Image.new("RGBA", (w, h), rgba(PAPER))


def diagram_header(img: Image.Image, title: str, right: str | None = None) -> None:
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((80, 54, 93, 104), radius=6, fill=rgba(CORAL))
    d.text((116, 48), title, font=font(44, "bold"), fill=rgba(INK), anchor="la")
    if right:
        d.text((2120, 64), right, font=font(28, "regular"), fill=rgba(MUTED), anchor="ra")
    d.line((80, 124, 2120, 124), fill=rgba(LINE), width=2)


def save_diagram(img: Image.Image, name: str) -> None:
    path = ASSETS / name
    img.convert("RGB").save(path, optimize=True)
    print(name, "saved", path.stat().st_size)


def lines_text(
    draw: ImageDraw.ImageDraw,
    lines: list[str],
    x: float,
    y: float,
    fnt: ImageFont.FreeTypeFont,
    fill: tuple,
    line_height: float,
    anchor: str = "la",
) -> None:
    for i, line in enumerate(lines):
        draw.text((x, y + i * line_height), line, font=fnt, fill=fill, anchor=anchor)


def band_label(img: Image.Image, y: int, text: str) -> None:
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((80, y + 5, 89, y + 37), radius=4, fill=rgba(CORAL))
    d.text((104, y), text, font=font(32, "bold"), fill=rgba(INK), anchor="la")


def draw_tree_emblem(img: Image.Image, cx: int, cy: int, scale: float = 1.0) -> None:
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(
        (cx - 36 * scale, cy + 66 * scale, cx + 36 * scale, cy + 92 * scale),
        radius=16,
        fill=rgba((208, 222, 190)),
    )
    d.polygon(
        [
            (cx - 10 * scale, cy + 72 * scale),
            (cx - 4 * scale, cy + 20 * scale),
            (cx + 8 * scale, cy + 20 * scale),
            (cx + 16 * scale, cy + 72 * scale),
        ],
        fill=rgba((112, 79, 53)),
    )
    for dx, dy, r, col in [
        (-42, -10, 44, (92, 155, 106)),
        (42, -16, 46, (104, 166, 113)),
        (-2, -48, 52, (131, 187, 122)),
        (-18, 4, 42, (78, 143, 99)),
        (28, 10, 38, (114, 175, 116)),
    ]:
        d.ellipse(
            (cx + (dx - r) * scale, cy + (dy - r) * scale, cx + (dx + r) * scale, cy + (dy + r) * scale),
            fill=rgba(col),
        )
    sparkle(d, cx + 6 * scale, cy - 74 * scale, 22 * scale, rgba(GOLD))
    for dx, dy, col in [(-34, -24, CORAL), (37, -34, GOLD), (12, 4, BLUE)]:
        d.ellipse(
            (cx + (dx - 8) * scale, cy + (dy - 8) * scale, cx + (dx + 8) * scale, cy + (dy + 8) * scale),
            fill=rgba(col),
        )


# ---------------------------------------------------------------------------
# Figure 2-1: learning loop
# ---------------------------------------------------------------------------


def draw_learning_loop() -> None:
    W, H = 2200, 760
    img = diagram_canvas(W, H)
    diagram_header(img, "学习闭环：从动手操作到复习巩固", "单次 10–15 分钟  ·  主线默认无计时")
    d = ImageDraw.Draw(img)
    steps = [
        ("01", "选目标", ["走近站点，接取", "1–2 个学习目标"], CORAL),
        ("02", "动手做", ["搭建、切割、寻路、", "连接或调试"], GOLD_DEEP),
        ("03", "看得见", ["世界给出变化与原因，", "不只有对错"], BLUE_DEEP),
        ("04", "留证据", ["关键操作映射到目标，", "更新掌握度"], GREEN_DEEP),
        ("05", "会复习", ["1 / 3 / 7 / 14 / 30 天后", "在新情境中再见"], PINE),
    ]
    margin, gap = 80, 52
    card_w = (W - 2 * margin - 4 * gap) / 5
    card_y, card_h = 158, 400
    for i, (num, title, desc, col) in enumerate(steps):
        x = margin + i * (card_w + gap)
        rounded_card(img, (int(x), card_y, int(x + card_w), card_y + card_h), 26, rgba(CARD), rgba(LINE), 2, shadow_alpha=30, shadow_blur=16)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((x + 30, card_y + 28, x + 118, card_y + 38), radius=5, fill=rgba(col))
        d.ellipse((x + 34, card_y + 74, x + 102, card_y + 142), fill=rgba(col))
        d.text((x + 68, card_y + 106), num, font=font(30, "bold"), fill=rgba(CREAM), anchor="mm")
        d.text((x + 34, card_y + 174), title, font=font(44, "bold"), fill=rgba(INK), anchor="la")
        lines_text(d, desc, x + 34, card_y + 252, font(31), rgba(TEXT), 48)
    # arrows between cards
    for i in range(4):
        x1 = margin + (i + 1) * card_w + i * gap + 8
        x2 = x1 + gap - 14
        draw_arrow(d, (x1, 372), (x2, 372), rgba((142, 154, 146)), width=6, head=22)
    # bottom guarantees band
    rounded_card(img, (80, 612, 2120, 714), 48, rgba(MINT_SOFT), None, 0, shadow=False)
    d = ImageDraw.Draw(img)
    items = [("错误不惩罚", CORAL), ("提示不扣星", GOLD_DEEP), ("主线无计时", BLUE_DEEP), ("自动保存", GREEN_DEEP)]
    xs = [330, 800, 1300, 1770]
    for (text, col), cx in zip(items, xs):
        fnt = font(36, "bold")
        tw = d.textlength(text, font=fnt)
        d.ellipse((cx - tw / 2 - 38, 648, cx - tw / 2 - 14, 672), fill=rgba(col))
        d.text((cx, 660), text, font=fnt, fill=rgba(INK), anchor="mm")
    for x in (575, 1060, 1545):
        d.line((x, 636, x, 686), fill=rgba((206, 219, 208)), width=2)
    save_diagram(img, "fig_learning_loop.png")


# ---------------------------------------------------------------------------
# Figure 3-1: world map
# ---------------------------------------------------------------------------


def draw_world_map() -> None:
    W, H = 2200, 1600
    img = diagram_canvas(W, H)
    diagram_header(img, "星芽岛 · 世界结构", "星芽广场为枢纽  ·  一区三站  ·  12 个 3D 玩法")

    zones = [
        {
            "x": 80, "y": 160, "side": "left", "subject": "语文", "char": "文", "color": CORAL, "deep": CORAL_DEEP,
            "zone": "字林书院", "desc": "识字写字 · 古诗文 · 语境运用",
            "stations": [("汉字积木坊", "1–2 年级"), ("诗词灯阵", "3–4 年级"), ("成语飞桥", "5–6 年级")],
        },
        {
            "x": 1390, "y": 160, "side": "right", "subject": "数学", "char": "数", "color": GOLD, "deep": GOLD_DEEP,
            "zone": "齿轮工坊", "desc": "数感 · 分数 · 空间与度量",
            "stations": [("果园装箱", "1–2 年级"), ("分数披萨店", "3–4 年级"), ("几何搭建师", "5–6 年级")],
        },
        {
            "x": 80, "y": 1060, "side": "left", "subject": "英语", "char": "英", "color": BLUE, "deep": BLUE_DEEP,
            "zone": "回声码头", "desc": "听说启蒙 · 词汇拼写 · 问路",
            "stations": [("字母回声谷", "1–2 年级"), ("单词集市", "3–4 年级"), ("问路小镇", "5–6 年级")],
        },
        {
            "x": 1390, "y": 1060, "side": "right", "subject": "科学", "char": "科", "color": GREEN, "deep": GREEN_DEEP,
            "zone": "万象实验室", "desc": "光与影 · 电路 · 生态系统",
            "stations": [("光影剧场", "1–2 年级"), ("电路小屋", "3–4 年级"), ("生态补给站", "5–6 年级")],
        },
    ]
    card_w, card_h = 730, 420
    for z in zones:
        x, y = z["x"], z["y"]
        rounded_card(img, (x, y, x + card_w, y + card_h), 28, rgba(CARD), rgba(LINE), 2, shadow_alpha=36)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((x + 26, y + 30, x + 36, y + card_h - 30), radius=5, fill=rgba(z["color"]))
        d.ellipse((x + 62, y + 38, x + 140, y + 116), fill=rgba(z["color"]))
        d.text((x + 101, y + 74), z["char"], font=font(42, "bold"), fill=rgba(CREAM), anchor="mm")
        d.text((x + 162, y + 28), f'{z["subject"]} · {z["zone"]}', font=font(44, "bold"), fill=rgba(INK), anchor="la")
        d.text((x + 162, y + 94), z["desc"], font=font(28), fill=rgba(MUTED), anchor="la")
        d.line((x + 58, y + 150, x + card_w - 44, y + 150), fill=rgba(LINE), width=2)
        for j, (name, band) in enumerate(z["stations"]):
            ry = y + 178 + j * 66
            d.ellipse((x + 68, ry + 15, x + 82, ry + 29), fill=rgba(z["deep"]))
            d.text((x + 100, ry), name, font=font(35, "bold"), fill=rgba(TEXT), anchor="la")
            d.text((x + card_w - 48, ry + 5), band, font=font(28), fill=rgba(MUTED), anchor="ra")
        d.text((x + 62, y + 380), "3 个站点在场景内可步行到达", font=font(25), fill=rgba((135, 146, 139)), anchor="la")

    # central hub
    soft_shape(img, lambda dd: dd.ellipse((860, 575, 1340, 1055), fill=rgba((20, 56, 52), 55)), 30, offset=(0, 14))
    d = ImageDraw.Draw(img)
    d.ellipse((860, 575, 1340, 1055), fill=rgba(CARD), outline=rgba(GOLD_DEEP), width=6)
    d.ellipse((886, 601, 1314, 1029), fill=rgba(MINT_SOFT))
    draw_tree_emblem(img, 1100, 748, 0.92)
    d = ImageDraw.Draw(img)
    d.text((1100, 850), "星芽广场 · 星芽树", font=font(42, "bold"), fill=rgba(INK), anchor="mm")
    d.text((1100, 915), "探索起点 · 今日复习 · 成长记录", font=font(28), fill=rgba(MUTED), anchor="mm")

    # connectors from cards to hub, in subject tint
    connectors = [
        ((810, 410), (932, 640), (230, 151, 128)),
        ((1390, 410), (1268, 640), (229, 202, 128)),
        ((810, 1210), (932, 985), (132, 181, 215)),
        ((1390, 1210), (1268, 985), (149, 197, 160)),
    ]
    for p1, p2, col in connectors:
        draw_arrow(ImageDraw.Draw(img), p1, p2, rgba(col), width=7, head=22, dashed=True)

    d = ImageDraw.Draw(img)
    d.text((1100, 1530), "进入路径：星芽广场 → 穿过学科门 → 学科场景 → 走到站点 → 进入 3D 玩法 → 返回原位", font=font(30, "bold"), fill=rgba(TEXT), anchor="mm")
    save_diagram(img, "fig_world_map.png")


# ---------------------------------------------------------------------------
# Figure 5-1: architecture
# ---------------------------------------------------------------------------


def draw_architecture() -> None:
    W, H = 2200, 1500
    img = diagram_canvas(W, H)
    diagram_header(img, "总体架构：一个无后端的 HTML5 PWA", "运行时：现代浏览器 / 可安装 PWA")

    # --- experience layer ---
    band_label(img, 148, "体验层｜玩家看到与操作的一切")
    cards = [
        (80, 640, "3D 世界", ["星芽广场 · 4 个学科场景", "角色 · 相机 · 输入 · 寻路"], PINE),
        (750, 740, "3D 玩法模块", ["12 个模板 · 统一 GameContract", "操作 · 提示 · 证据 · 检查点"], GOLD_DEEP),
        (1520, 600, "界面与无障碍层", ["HUD · 字幕 · 报告 · 设置", "语义化 HTML / CSS"], BLUE_DEEP),
    ]
    y1 = 205
    for x, w, title, sub, col in cards:
        rounded_card(img, (x, y1, x + w, y1 + 218), 24, rgba(CARD), rgba(LINE), 2, shadow_alpha=30)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((x + 24, y1 + 22, x + 112, y1 + 32), radius=5, fill=rgba(col))
        d.text((x + 28, y1 + 52), title, font=font(40, "bold"), fill=rgba(INK), anchor="la")
        lines_text(d, sub, x + 28, y1 + 124, font(30), rgba(MUTED), 44)

    # --- core services ---
    band_label(img, 452, "核心服务｜全部在浏览器内运行")
    rounded_card(img, (80, 502, 2120, 868), 26, rgba(CARD), rgba(LINE), 2, shadow_alpha=30)
    chips1 = [
        ("场景与资源管理", "加载 · 释放 · 预取"),
        ("角色 · 相机 · 输入", "键鼠 / 触屏 / 寻路"),
        ("任务与关卡运行时", "回合 · 提示 · 证据"),
        ("音频服务", "语音 · 音效 · 字幕同步"),
    ]
    chips2 = [
        ("掌握度与复习", "证据更新 · 间隔重复"),
        ("存档与检查点", "事务写入 · 版本迁移"),
        ("可访问性与设置", "减少动态 · 文本缩放 · 家长门"),
    ]
    cw, ch = 481, 120
    for i, (title, sub) in enumerate(chips1):
        x = 108 + i * (cw + 20)
        y = 535
        rounded_card(img, (x, y, x + cw, y + ch), 18, rgba(MINT_SOFT), rgba((214, 230, 219)), 2, shadow=False)
        d = ImageDraw.Draw(img)
        d.text((x + 24, y + 22), title, font=font(33, "bold"), fill=rgba(INK), anchor="la")
        d.text((x + 24, y + 72), sub, font=font(26), fill=rgba(MUTED), anchor="la")
    row2_w = 3 * cw + 2 * 20
    start2 = 108 + (1984 - row2_w) / 2
    for i, (title, sub) in enumerate(chips2):
        x = start2 + i * (cw + 20)
        y = 680
        rounded_card(img, (int(x), y, int(x + cw), y + ch), 18, rgba(MINT_SOFT), rgba((214, 230, 219)), 2, shadow=False)
        d = ImageDraw.Draw(img)
        d.text((x + 24, y + 22), title, font=font(33, "bold"), fill=rgba(INK), anchor="la")
        d.text((x + 24, y + 72), sub, font=font(26), fill=rgba(MUTED), anchor="la")

    # --- browser platform ---
    band_label(img, 902, "平台能力｜由浏览器直接提供")
    platforms = [
        ("WebGL2", "3D 场景渲染", PINE),
        ("Web Audio", "音频播放与合成", GOLD_DEEP),
        ("IndexedDB", "进度 · 设置 · 检查点", GREEN_DEEP),
        ("Cache + SW", "资源缓存与离线", BLUE_DEEP),
    ]
    pw = 492
    for i, (title, sub, col) in enumerate(platforms):
        x = 80 + i * (pw + 24)
        y = 950
        rounded_card(img, (x, y, x + pw, y + 178), 22, rgba(CARD), rgba(LINE), 2, shadow_alpha=26)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((x, y, x + 12, y + 178), radius=6, fill=rgba(col))
        d.text((x + 38, y + 40), title, font=font(40, "bold"), fill=rgba(INK), anchor="la")
        d.text((x + 38, y + 108), sub, font=font(29), fill=rgba(MUTED), anchor="la")

    # --- delivery pipeline ---
    band_label(img, 1172, "交付管线｜构建期完成，发布为静态文件")
    steps = [
        ("内容与资产", "JSON · glTF · KTX2 · AAC"),
        ("构建与压缩", "Vite · meshopt · 字体子集"),
        ("体积门禁", "CI 硬上限 · 超标阻断"),
        ("静态 HTTPS", "同源 · 自托管 · PWA"),
    ]
    sw = 480
    sy = 1225
    for i, (title, sub) in enumerate(steps):
        x = 80 + i * (sw + 40)
        rounded_card(img, (x, sy, x + sw, sy + 152), 20, rgba((244, 249, 245)), rgba((207, 225, 212)), 2, shadow=False)
        d = ImageDraw.Draw(img)
        d.text((x + 26, sy + 30), title, font=font(34, "bold"), fill=rgba(INK), anchor="la")
        d.text((x + 26, sy + 92), sub, font=font(26), fill=rgba(MUTED), anchor="la")
        if i < 3:
            draw_arrow(d, (x + sw + 6, sy + 76), (x + sw + 34, sy + 76), rgba((155, 168, 159)), width=5, head=18)
    d = ImageDraw.Draw(img)
    d.text((1100, 1440), "数据边界：学习进度只写入本机 IndexedDB；Service Worker 只缓存资源；无账号、无上传、无第三方运行时脚本。", font=font(28), fill=rgba(MUTED), anchor="mm")
    save_diagram(img, "fig_architecture.png")


# ---------------------------------------------------------------------------
# Figure 6-1: storage layers
# ---------------------------------------------------------------------------


def draw_storage_layers() -> None:
    W, H = 2200, 1180
    img = diagram_canvas(W, H)
    diagram_header(img, "两类存储：资源可以重下，进度不能丢", "同一浏览器源（origin）内，职责严格分离")

    rounded_card(img, (80, 162, 2120, 242), 26, rgba(PINE), None, 0, shadow=False)
    d = ImageDraw.Draw(img)
    d.text((1100, 202), "星芽岛应用：3D 场景  /  3D 玩法  /  界面", font=font(38, "bold"), fill=rgba(CREAM), anchor="mm")
    for x in (565, 1635):
        draw_arrow(d, (x, 246), (x, 300), rgba((134, 150, 141)), width=7, head=24)

    # left card
    lx, ly, lw, lh = 80, 315, 970, 625
    rounded_card(img, (lx, ly, lx + lw, ly + lh), 26, rgba(CARD), rgba(LINE), 2, shadow_alpha=32)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((lx, ly, lx + lw, ly + 14), radius=7, fill=rgba(BLUE_DEEP))
    d.text((lx + 42, ly + 46), "可重新获取的资源", font=font(42, "bold"), fill=rgba(INK), anchor="la")
    d.text((lx + 42, ly + 112), "Cache Storage（Service Worker 管理）", font=font(27, "bold"), fill=rgba(BLUE_DEEP), anchor="la")
    d.line((lx + 42, ly + 170, lx + lw - 42, ly + 170), fill=rgba(LINE), width=2)
    items_left = ["应用壳：HTML / CSS / JS", "3D 模型、贴图与动画", "音频与内容 JSON", "PWA 清单与图标"]
    for i, text in enumerate(items_left):
        yy = ly + 198 + i * 52
        d.ellipse((lx + 48, yy + 13, lx + 62, yy + 27), fill=rgba(BLUE_DEEP))
        d.text((lx + 80, yy), text, font=font(32), fill=rgba(TEXT), anchor="la")
    d.text((lx + 42, ly + 424), "处理原则", font=font(27, "bold"), fill=rgba(MUTED), anchor="la")
    chips = ["可重新下载", "按版本缓存", "旧版本可清理"]
    cx = lx + 42
    for ch in chips:
        w = d.textlength(ch, font=font(27, "bold")) + 44
        d.rounded_rectangle((cx, ly + 470, cx + w, ly + 520), radius=25, fill=rgba((231, 240, 247)))
        d.text((cx + w / 2, ly + 494), ch, font=font(27, "bold"), fill=rgba(BLUE_DEEP), anchor="mm")
        cx += w + 14
    d.text((lx + 42, ly + 558), "浏览器可以回收 → 只影响离线，不影响学习记录", font=font(27, "bold"), fill=rgba(BLUE_DEEP), anchor="la")

    # right card
    rx, ry, rw, rh = 1150, 315, 970, 625
    rounded_card(img, (rx, ry, rx + rw, ry + rh), 26, rgba(CARD), rgba(LINE), 2, shadow_alpha=32)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((rx, ry, rx + rw, ry + 14), radius=7, fill=rgba(GREEN_DEEP))
    d.text((rx + 42, ry + 46), "不可丢失的学习数据", font=font(42, "bold"), fill=rgba(INK), anchor="la")
    d.text((rx + 42, ry + 112), "IndexedDB（唯一真源）", font=font(29, "bold"), fill=rgba(GREEN_DEEP), anchor="la")
    d.line((rx + 42, ry + 170, rx + rw - 42, ry + 170), fill=rgba(LINE), width=2)
    items_right = ["掌握度与复习计划", "关卡完成、通关星与解锁", "检查点与未完成会话", "位置、徽章、设置与报告"]
    for i, text in enumerate(items_right):
        yy = ry + 198 + i * 52
        d.ellipse((rx + 48, yy + 13, rx + 62, yy + 27), fill=rgba(GREEN_DEEP))
        d.text((rx + 80, yy), text, font=font(32), fill=rgba(TEXT), anchor="la")
    d.text((rx + 42, ry + 424), "处理原则", font=font(27, "bold"), fill=rgba(MUTED), anchor="la")
    chips = ["事务写入", "版本迁移", "可导出 JSON"]
    cx = rx + 42
    for ch in chips:
        w = d.textlength(ch, font=font(27, "bold")) + 44
        d.rounded_rectangle((cx, ry + 470, cx + w, ry + 520), radius=25, fill=rgba((232, 244, 235)))
        d.text((cx + w / 2, ry + 494), ch, font=font(27, "bold"), fill=rgba(GREEN_DEEP), anchor="mm")
        cx += w + 14
    d.text((rx + 42, ry + 558), "不自动清理；可导出备份，或由家长确认后重置", font=font(27, "bold"), fill=rgba(GREEN_DEEP), anchor="la")

    # rules band
    rounded_card(img, (80, 968, 2120, 1108), 28, rgba(PINE), None, 0, shadow=False)
    d = ImageDraw.Draw(img)
    d.text((1100, 1006), "Service Worker 只拦截静态资源请求，不读写学习进度。", font=font(30, "bold"), fill=rgba(CREAM), anchor="mm")
    d.text((1100, 1062), "清除站点数据会同时删除两类数据 —— 自动保存之外，必须保留“导出备份”的退路。", font=font(29), fill=rgba((206, 224, 208)), anchor="mm")
    save_diagram(img, "fig_storage_layers.png")


# ---------------------------------------------------------------------------
# Figure 7-1: size budget
# ---------------------------------------------------------------------------


def draw_size_budget() -> None:
    W, H = 2200, 1080
    img = diagram_canvas(W, H)
    diagram_header(img, "v1.0 体积预算：先定上限，再做内容", "传输按 gzip -9；缓存按实际存储字节；学习数据按逻辑字节")
    d = ImageDraw.Draw(img)

    # full package bar
    d.text((80, 160), "全量离线包  ≤ 24.0 MiB", font=font(38, "bold"), fill=rgba(INK), anchor="la")
    d.text((2120, 170), "v1.0 默认全部内容", font=font(27), fill=rgba(MUTED), anchor="ra")
    x0, y0, bar_w, bar_h = 80, 220, 2040, 140
    segs = [
        ("首屏", "4.0", 4.0, PINE, CREAM),
        ("语文", "4.5", 4.5, CORAL, CREAM),
        ("数学", "4.5", 4.5, GOLD, INK),
        ("英语", "4.5", 4.5, BLUE_DEEP, CREAM),
        ("科学", "4.5", 4.5, GREEN_DEEP, CREAM),
        ("余量", "2.0", 2.0, (221, 224, 212), INK),
    ]
    gap = 6
    usable = bar_w - gap * (len(segs) - 1)
    x = x0
    for name, val, size, fill, text_col in segs:
        w = usable * size / 24.0
        d.rounded_rectangle((x, y0, x + w, y0 + bar_h), radius=16, fill=rgba(fill))
        label = f"{name}  {val}" if name == "余量" else f"{name}\n{val}"
        if name == "余量":
            d.text((x + w / 2, y0 + bar_h / 2), label, font=font(29, "bold"), fill=rgba(text_col), anchor="mm")
        else:
            d.text((x + w / 2, y0 + bar_h / 2 - 24), name, font=font(33, "bold"), fill=rgba(text_col), anchor="mm")
            d.text((x + w / 2, y0 + bar_h / 2 + 26), val, font=font(38, "bold"), fill=rgba(text_col), anchor="mm")
        x += w + gap
    d.text((80, 378), "首屏 = 全部运行时代码（1.8）+ 共享场景与角色（1.7）+ 首屏杂项（0.5）", font=font(26), fill=rgba(MUTED), anchor="la")

    # per-subject bar
    d.text((80, 438), "单科内容包  ≤ 4.5 MiB 的内部构成", font=font(38, "bold"), fill=rgba(INK), anchor="la")
    d.text((2120, 448), "四个学科包同构、同预算", font=font(27), fill=rgba(MUTED), anchor="ra")
    x0, y0, bar_w, bar_h = 80, 498, 1800, 130
    segs2 = [
        ("场景与道具", "0.9", 0.9, PINE, CREAM),
        ("3 个玩法美术", "1.8", 1.8, (64, 113, 97), CREAM),
        ("音频", "1.3", 1.3, (117, 158, 137), CREAM),
        ("内容与配置", "0.5", 0.5, (200, 216, 198), INK),
    ]
    x = x0
    for name, val, size, fill, text_col in segs2:
        w = bar_w * size / 4.5
        d.rounded_rectangle((x, y0, x + w - 4, y0 + bar_h), radius=16, fill=rgba(fill))
        if w < 260:
            d.text((x + (w - 4) / 2, y0 + bar_h / 2 - 22), "内容与配置", font=font(25, "bold"), fill=rgba(text_col), anchor="mm")
            d.text((x + (w - 4) / 2, y0 + bar_h / 2 + 24), val, font=font(34, "bold"), fill=rgba(text_col), anchor="mm")
        else:
            d.text((x + (w - 4) / 2, y0 + bar_h / 2 - 22), name, font=font(31, "bold"), fill=rgba(text_col), anchor="mm")
            d.text((x + (w - 4) / 2, y0 + bar_h / 2 + 24), val, font=font(36, "bold"), fill=rgba(text_col), anchor="mm")
        x += w
    d.text((1904, 546), "4.5", font=font(48, "bold"), fill=rgba(INK), anchor="la")
    d.text((1904, 602), "MiB", font=font(26, "bold"), fill=rgba(MUTED), anchor="la")

    # three metric cards
    cards = [
        (80, 620, "首屏传输", "≤ 4.0 MiB", ["进入广场前必须下载", "全部运行时代码计入此上限"], PINE),
        (720, 680, "全量包 / 资源缓存", "≤ 24 / 32 MiB", ["全量离线包 24 MiB", "Cache Storage 上限 32 MiB"], GOLD_DEEP),
        (1420, 700, "学习数据（不计入 24 MiB）", "≤ 5 MiB / 档案", ["IndexedDB 逻辑字节；最多 4 个档案", "不按 gzip 计；导出备份不受此限"], GREEN_DEEP),
    ]
    for x, w, title, big, notes, col in cards:
        rounded_card(img, (x, 660, x + w, 920), 22, rgba(CARD), rgba(LINE), 2, shadow_alpha=28)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((x, 660, x + w, 672), radius=6, fill=rgba(col))
        d.text((x + 34, 694), title, font=font(28, "bold"), fill=rgba(MUTED), anchor="la")
        d.text((x + 34, 745), big, font=font(45, "bold"), fill=rgba(INK), anchor="la")
        lines_text(d, notes, x + 34, 828, font(27), rgba(MUTED), 40)
    d = ImageDraw.Draw(img)
    d.text((80, 974), "交付 ZIP ≤ 26 MiB  ·  解压后部署目录 ≤ 40 MiB  ·  后续扩展以可选包按需下载，资源缓存仍守 32 MiB 上限  ·  CI 超标即阻断发布", font=font(27), fill=rgba(MUTED), anchor="la")
    save_diagram(img, "fig_size_budget.png")


if __name__ == "__main__":
    import sys

    if len(sys.argv) > 1:
        wanted = set(sys.argv[1:])
    else:
        wanted = {"cover", "loop", "world", "arch", "storage", "size"}
    if "cover" in wanted:
        draw_cover()
    if "loop" in wanted:
        draw_learning_loop()
    if "world" in wanted:
        draw_world_map()
    if "arch" in wanted:
        draw_architecture()
    if "storage" in wanted:
        draw_storage_layers()
    if "size" in wanted:
        draw_size_budget()
