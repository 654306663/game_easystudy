#!/usr/bin/env python3
"""Build `story` — 星芽岛的绘本小岛少年 (原画方案 D: 绘本小岛少年).

3.2-head-body, ~10-11-year-old quiet, warm island boy: slouchy warm-sand
canvas explorer hat with a loosely tied teal band, washed-coral short jacket
over a cream shirt with a pointed collar, long teal scarf wrapped once around
the neck whose two ends drape down the back (bound to `scarfL` / `scarfR`),
deep-teal rolled trousers, thick oatmeal long socks, old round brown leather
boots, and an old canvas backpack with a beige bedroll and a small gold
star-sprout badge.

Design space: character faces -Y, +X is the camera side of the 3/4 preview,
Z is up, boots rest on z=0 and the hat tops out near z=2.30.  The kit fits
everything to target_height=2.30.  Rigid 1.0 weights per part; 19 base bones +
`scarfL` / `scarfR` = 21 bones.

Run:
  "D:\\Program Files\\Blender\\blender.exe" -b --factory-startup --python app/tools/blender/build_story.py
"""
from __future__ import annotations

import math
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from character_kit import BLENDER_DIR, CharacterBuilder  # noqa: E402

NAME = "story"
DEBUG_VIEWS = os.environ.get("CHAR_DEBUG", "1") != "0"

# --------------------------------------------------------------------------
# Palette — a slightly softer, sun-washed take on the Xingya brand colours:
# cream, dusty coral, teal, amber, warm brown.
# --------------------------------------------------------------------------
SKIN = "#EFBF99"
SKIN_WARM = "#E8B289"
EAR_IN = "#D99C80"
NOSE = "#E9AD8B"
BLUSH = "#EA9A84"
FRECKLE = "#B47E55"
LIP = "#E29C85"
HAIR = "#4C3628"
HAIR_HI = "#5F4533"
HAIR_DEEP = "#3C2C21"
BROW = "#5C4030"
LASH = "#3A281D"
EYE_OUT = "#563621"
EYE_MID = "#875A38"
EYE_GLOW = "#B07B4B"
PUPIL = "#261812"
MOUTH = "#8B4C3E"
WHITE = "#FFFBF2"

CREAM = "#F5EBD6"
CREAM_DARK = "#E9DAB9"
CORAL = "#DE8067"
CORAL_LIGHT = "#E8917A"
CORAL_DARK = "#C26B55"
CORAL_DEEP = "#A85845"
TEAL = "#2E7A72"
TEAL_LIGHT = "#5DA9A0"
TEAL_SOFT = "#3F8C84"
TEAL_DEEP = "#25645F"
DEEP_TEAL = "#2F5C64"
DEEP_TEAL_DARK = "#284F57"
DEEP_TEAL_LIGHT = "#3C6A72"
AMBER = "#E6AE4E"
AMBER_LIGHT = "#F1C86C"
AMBER_BRIGHT = "#F7DA92"
AMBER_DARK = "#C18E3B"
STRAP = "#7A553A"
STRAP_DARK = "#5F4130"
BOOT = "#76523B"
BOOT_LIGHT = "#8A6248"
BOOT_DARK = "#573C2B"
BOOT_SOLE = "#47301F"
SOCK = "#EBDEC3"
SOCK_SHADE = "#D9C9A9"
CANVAS = "#A67C50"
CANVAS_LIGHT = "#B8905F"
CANVAS_DARK = "#8C6740"
PATCH = "#C6A473"
ROLL = "#D9C095"
ROLL_LIGHT = "#E3CEA6"
ROLL_DARK = "#A98B60"
HAT_CANVAS = "#BEA071"
HAT_LIGHT = "#C9AE7F"
HAT_DARK = "#9E8357"
HAT_EDGE = "#A78C64"
LEAF = "#82A55F"
LEAF_LIGHT = "#9DBB76"

# --------------------------------------------------------------------------
# Head / face geometry frame.
# --------------------------------------------------------------------------
HC = (0.0, 0.0, 1.71)
HEAD_PROFILE = [                # (radius, z relative to head centre), bottom -> top
    (0.020, -0.338), (0.085, -0.328), (0.155, -0.300), (0.215, -0.258),
    (0.262, -0.205), (0.295, -0.140), (0.314, -0.065), (0.324, 0.010),
    (0.322, 0.085), (0.305, 0.160), (0.272, 0.230), (0.218, 0.288),
    (0.140, 0.328), (0.020, 0.345),
]
HEAD_YSCALE = 0.95
HAIR_CAP_C = (0.0, 0.045, 1.735)
HAIR_CAP_R = (0.345, 0.325, 0.325)

EYE_X = 0.122
EYE_Z = -0.026
BROW_Z = 0.066
NOSE_Z = -0.108
MOUTH_Z = -0.185
BLUSH_X = 0.192
BLUSH_Z = -0.100

SCARF_ROOT_X = 0.172
SCARF_TIP_X = 0.342


# --------------------------------------------------------------------------
# Helpers (shared design language with build_explorer.py).
# --------------------------------------------------------------------------
def aim_rot(d):
    """Euler XYZ that maps local -Z (a hanging lock) onto direction d."""
    dx, dy, dz = d
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    rx = math.acos(max(-1.0, min(1.0, -dz / length)))
    s = math.sin(rx)
    rz = 0.0 if s < 1e-6 else math.atan2(-dx, dy)
    return (rx, 0.0, rz)


def basis_from_normal(normal):
    n = Vector(normal).normalized()
    up = Vector((0.0, 0.0, 1.0))
    x = up.cross(n)
    if x.length < 1e-6:
        x = Vector((1.0, 0.0, 0.0))
    x.normalize()
    y = n.cross(x).normalized()
    return Matrix((x, y, n)).transposed().to_4x4()


class HeadSurface:
    """Lathe head surface r(z) with an elliptical cross-section (y scaled)."""

    def __init__(self, centre, profile, yscale):
        self.c = Vector(centre)
        self.prof = sorted((z, r) for r, z in profile)
        self.ys = yscale

    def radius(self, z):
        pts = self.prof
        if z <= pts[0][0]:
            return pts[0][1]
        if z >= pts[-1][0]:
            return pts[-1][1]
        for i in range(len(pts) - 1):
            z0, r0 = pts[i]
            z1, r1 = pts[i + 1]
            if z0 <= z <= z1:
                return r0 + (r1 - r0) * ((z - z0) / (z1 - z0))
        return pts[-1][1]

    def frame(self, x, z, out=0.0):
        r = self.radius(z)
        xx = max(-0.994 * r, min(0.994 * r, x))
        y = -self.ys * math.sqrt(max(0.0, r * r - xx * xx))
        h = 0.004
        dr = (self.radius(z + h) - self.radius(z - h)) / (2.0 * h)
        n = Vector((xx, y / (self.ys * self.ys), -r * dr))
        if n.length < 1e-8:
            n = Vector((0.0, -1.0, 0.0))
        n.normalize()
        p = Vector((xx, y, z)) + n * out
        yaw = math.atan2(n.x, -n.y)
        pitch = -math.asin(max(-1.0, min(1.0, n.z)))
        t = Vector((math.cos(yaw), math.sin(yaw), 0.0))
        u = Vector((math.sin(pitch) * math.sin(yaw), -math.sin(pitch) * math.cos(yaw), math.cos(pitch)))
        world = Vector((self.c.x + p.x, self.c.y + p.y, self.c.z + p.z))
        return world, (pitch, 0.0, yaw), n, t, u

    def point(self, x, z, out=0.0):
        return self.frame(x, z, out)[0]


class FaceFrame:
    def __init__(self, surf, x, z):
        self.p, self.rot, self.n, self.t, self.u = surf.frame(x, z, 0.0)

    def at(self, lx=0.0, lz=0.0, out=0.0):
        return self.p + self.t * lx + self.u * lz + self.n * out


def add_star(b, color, bone, loc, normal=(0.0, -1.0, 0.0), radius=0.07, inner=0.44,
             depth=0.026, spin=0.0, name="star", smooth=False):
    """A small faceted 5-point star (closed 10-sided bipyramid) via the kit's part factory."""
    m = Matrix.Translation(Vector(loc)) @ basis_from_normal(normal) @ Matrix.Rotation(spin, 4, "Z")
    bm = bmesh.new()
    rim = []
    for i in range(10):
        ang = math.pi / 2 + i * math.pi / 5
        rr = radius if i % 2 == 0 else radius * inner
        rim.append(bm.verts.new((rr * math.cos(ang), rr * math.sin(ang), 0.0)))
    front = bm.verts.new((0.0, 0.0, depth * 0.62))
    back = bm.verts.new((0.0, 0.0, -depth * 0.38))
    for i in range(10):
        a, c = rim[i], rim[(i + 1) % 10]
        bm.faces.new((a, c, front))
        bm.faces.new((c, a, back))
    bmesh.ops.transform(bm, matrix=m, verts=list(bm.verts))
    return b._new_part(bm, color, bone, name, smooth=smooth)


LOCK_FRAC = [(0.30, 0.030), (0.82, 0.004), (1.00, -0.15), (0.99, -0.38),
             (0.92, -0.60), (0.80, -0.78), (0.58, -0.92), (0.00, -1.00)]
CLOTH_FRAC = [(0.35, 0.02), (0.85, 0.0), (1.00, -0.07), (1.00, -0.42),
              (0.99, -0.80), (0.93, -0.95), (0.55, -1.00), (0.00, -1.00)]


def add_lock(b, color, bone, root, tip, half_w, thick=0.55, segs=8, bend=0.0, name=None):
    root = Vector(root)
    tip = Vector(tip)
    d = tip - root
    length = d.length
    pts = [(r * half_w, z * length) for r, z in LOCK_FRAC]

    def deform(v, a):
        t = max(0.0, min(1.0, -v.z / length))
        v.y *= thick
        v.x += bend * t * t
        return v

    return b.lathe(pts, color, bone, loc=root, rot=aim_rot(d), deform=deform, segs=segs,
                   name=name, smooth=True)


def add_cloth(b, color, bone, root, tip, half_w, thick=0.34, segs=10, bend=0.0, name=None):
    root = Vector(root)
    tip = Vector(tip)
    d = tip - root
    length = d.length
    pts = [(r * half_w, z * length) for r, z in CLOTH_FRAC]

    def deform(v, a):
        t = max(0.0, min(1.0, -v.z / length))
        v.y *= thick
        v.x += bend * t * t
        return v

    return b.lathe(pts, color, bone, loc=root, rot=aim_rot(d), deform=deform, segs=segs,
                   name=name, smooth=True)


# --------------------------------------------------------------------------
# Face — quieter, more natural proportions than the explorer.
# --------------------------------------------------------------------------
def add_face(b, surf):
    for sign in (-1.0, 1.0):
        eye = FaceFrame(surf, sign * EYE_X, EYE_Z)
        rot = eye.rot

        def layer(color, rx, rz, thick, lx=0.0, lz=0.0, out=0.0, segs=12, rings=7, name="eye"):
            b.sphere(color, "head", eye.at(lx, lz, out), (rx, thick, rz), rot, segs=segs, rings=rings, name=name)

        # clear dark-brown iris with a small highlight (not a doll eye)
        layer(EYE_OUT, 0.047, 0.062, 0.034, out=-0.010, segs=16, rings=8)
        layer(EYE_MID, 0.036, 0.050, 0.020, lz=-0.003, out=0.005, segs=12, rings=7)
        layer(EYE_GLOW, 0.022, 0.013, 0.011, lz=-0.037, out=0.013, segs=8, rings=5)
        layer(PUPIL, 0.025, 0.036, 0.015, out=0.011, segs=10, rings=6)
        layer(WHITE, 0.013, 0.016, 0.010, lx=-0.015, lz=0.022, out=0.018, segs=8, rings=5)
        layer(WHITE, 0.006, 0.007, 0.007, lx=0.016, lz=-0.022, out=0.018, segs=6, rings=4)
        # very soft, thin upper lash
        p_up = eye.at(0.0, 0.022, 0.004)
        b.torus(LASH, "head", p_up, major=0.049, minor=0.0055, rot=(math.pi / 2 + rot[0], 0.0, rot[2]),
                scale=(0.98, 0.76, 1.0), arc=(0.16 * math.pi, 0.84 * math.pi), major_segs=14, minor_segs=4,
                name="lash")

        # soft brown brows, flatter and a little thicker at the inner end
        bp, brot, _n, _t, _u = surf.frame(sign * 0.126, BROW_Z, 0.004)
        b.torus(BROW, "head", bp, major=0.048, minor=0.0098,
                rot=(math.pi / 2 + brot[0], 0.0, brot[2]), scale=(1.0, 0.44, 1.0),
                arc=(0.20 * math.pi, 0.80 * math.pi), major_segs=12, minor_segs=5, name="brow")

        # light blush
        pt, rotb, _n, _t, _u = surf.frame(sign * BLUSH_X, BLUSH_Z, 0.002)
        b.sphere(BLUSH, "head", pt, (0.050, 0.010, 0.032), rotb, segs=10, rings=6, name="blush")

    # small button nose
    np_, nrot, _n, _t, _u = surf.frame(0.0, NOSE_Z, 0.013)
    b.sphere(NOSE, "head", np_, (0.032, 0.031, 0.026), nrot, segs=12, rings=7, name="nose")

    # gentle closed-mouth smile
    mp, mrot, _n, _t, _u = surf.frame(0.0, MOUTH_Z, 0.005)
    b.torus(MOUTH, "head", mp, major=0.046, minor=0.0085,
            rot=(math.pi / 2 + mrot[0], 0.0, mrot[2]), scale=(1.0, 0.84, 1.0),
            arc=(3.58, 5.86), major_segs=18, minor_segs=5, name="mouth")

    # small, flat freckles scattered over the upper cheeks and nose bridge
    # (kept outside the blush ovals so they read as pigment, not bumps)
    freckles = [
        (-0.140, -0.076), (-0.160, -0.065), (-0.180, -0.064),
        (0.140, -0.076), (0.160, -0.065), (0.180, -0.064),
        (-0.030, -0.078), (0.030, -0.078),
    ]
    for fx, fz in freckles:
        fp, fr, _n, _t, _u = surf.frame(fx, fz, 0.0015)
        b.sphere(FRECKLE, "head", fp, (0.0054, 0.0032, 0.0046), fr, segs=6, rings=4, name="freckle")


# --------------------------------------------------------------------------
# Hair — deep brown, slightly messy short hair with soft falling locks.
# --------------------------------------------------------------------------
def build_hair(b, surf):
    b.sphere(HAIR, "head", HAIR_CAP_C, HAIR_CAP_R, segs=20, rings=10, name="hair-cap")

    def fp(x, z, out=0.0):
        return surf.point(x, z - HC[2], out)

    def cap_pt(x, z, out=0.0):
        cx, cy, cz = HAIR_CAP_C
        rx, ry, rz = HAIR_CAP_R
        k = max(0.0, 1.0 - (x / rx) ** 2 - ((z - cz) / rz) ** 2)
        return Vector((x, cy + (ry + out) * math.sqrt(k), z))

    # back layer: wide locks that cover the hairline
    fringe_back = [
        (-0.200, 1.955, -0.252, 1.838, 0.060, 0.004, 0.016),
        (-0.075, 1.982, -0.118, 1.850, 0.064, 0.004, 0.016),
        (0.060, 1.988, 0.092, 1.862, 0.062, 0.004, 0.016),
        (0.180, 1.974, 0.232, 1.846, 0.064, 0.004, 0.016),
        (0.262, 1.940, 0.300, 1.826, 0.050, 0.004, 0.016),
    ]
    for rx, rz_, tx, tz, hw, ro, to in fringe_back:
        add_lock(b, HAIR_DEEP, "head", fp(rx, rz_, ro), fp(tx, tz, to), hw, thick=0.50, segs=8)

    # front layer: natural falling locks, one slightly lighter on the right
    fringe_front = [
        (-0.262, 1.938, -0.300, 1.806, 0.044, 0.010, 0.030),
        (-0.140, 1.972, -0.185, 1.842, 0.048, 0.010, 0.034),
        (-0.008, 1.986, -0.038, 1.858, 0.044, 0.010, 0.034),
        (0.115, 1.980, 0.168, 1.834, 0.048, 0.010, 0.034),
        (0.238, 1.952, 0.282, 1.804, 0.044, 0.010, 0.030),
    ]
    for i, (rx, rz_, tx, tz, hw, ro, to) in enumerate(fringe_front):
        col = HAIR_HI if i == 3 else HAIR
        add_lock(b, col, "head", fp(rx, rz_, ro), fp(tx, tz, to), hw, thick=0.50, segs=8)

    # sideburn locks in front of the ears
    for sign in (-1.0, 1.0):
        add_lock(b, HAIR, "head", fp(sign * 0.270, 1.925, 0.014), fp(sign * 0.310, 1.700, 0.026),
                 0.036, thick=0.62, segs=8)

    # messy back hair under the hat
    back = [
        (0.000, 1.938, 0.022, 1.548, 0.058, 0.004, 0.012),
        (-0.108, 1.938, -0.150, 1.566, 0.055, 0.004, 0.012),
        (0.112, 1.938, 0.146, 1.582, 0.055, 0.004, 0.012),
        (-0.214, 1.925, -0.272, 1.646, 0.048, 0.004, 0.012),
        (0.216, 1.925, 0.262, 1.660, 0.048, 0.004, 0.012),
    ]
    for rx, rz_, tx, tz, hw, ro, to in back:
        add_lock(b, HAIR, "head", cap_pt(rx, rz_, ro), cap_pt(tx, tz, to), hw, thick=0.62, segs=8)

    # flipped hair tips at the sides (略乱的发尾)
    add_lock(b, HAIR, "head", cap_pt(-0.312, 1.790, 0.006), Vector((-0.372, 0.150, 1.705)), 0.028, thick=0.62, segs=7)
    add_lock(b, HAIR, "head", cap_pt(0.312, 1.790, 0.006), Vector((0.374, 0.150, 1.690)), 0.028, thick=0.62, segs=7)
    # a couple of lighter accent locks at the back
    add_lock(b, HAIR_HI, "head", cap_pt(-0.060, 1.925, 0.016), cap_pt(-0.082, 1.680, 0.018), 0.030, thick=0.55, segs=7)


# --------------------------------------------------------------------------
# Slouchy canvas explorer hat (NOT straw).
# --------------------------------------------------------------------------
HAT_BASE = 1.998

BRIM_PROFILE = [
    (0.295, 0.040), (0.400, 0.028), (0.500, 0.014), (0.580, 0.002),
    (0.635, -0.004), (0.668, -0.016), (0.678, -0.034), (0.668, -0.050),
    (0.646, -0.058), (0.590, -0.044), (0.500, -0.028), (0.400, -0.016),
    (0.295, -0.004),
]
CROWN_PROFILE = [
    (0.342, 0.000), (0.363, 0.028), (0.372, 0.070), (0.370, 0.118),
    (0.354, 0.165), (0.320, 0.208), (0.266, 0.242), (0.188, 0.264),
    (0.094, 0.272), (0.038, 0.264), (0.000, 0.250),
]


def brim_deform(v, a):
    """Floppy canvas brim: drooping edge, lifted front, broad soft waves."""
    r = math.hypot(v.x, v.y)
    t = max(0.0, min(1.0, (r - 0.295) / 0.383))
    front = -math.sin(a)
    wave = math.sin(2.0 * a + 0.95)
    ripple = math.sin(4.0 * a + 0.3)
    v.z += -0.042 * (t ** 1.5) + (0.042 * front + 0.008) * t * t + 0.038 * wave * (t ** 2.2) + 0.011 * ripple * (t ** 3.0)
    return v


def build_hat(b):
    # floppy wavy canvas brim
    b.lathe(BRIM_PROFILE, HAT_CANVAS, "hat", loc=(0.0, 0.0, HAT_BASE), closed_profile=True,
            deform=brim_deform, segs=28, name="hat-brim")

    # bound / stitched brim edge (thin ring riding the same wave)
    edge = [(0.652, -0.024), (0.670, -0.022), (0.678, -0.036), (0.668, -0.052), (0.646, -0.058), (0.634, -0.048)]
    b.lathe(edge, HAT_EDGE, "hat", loc=(0.0, 0.0, HAT_BASE), closed_profile=True,
            deform=brim_deform, segs=26, name="hat-edge")

    # slouchy low crown: leans slightly to the side and dips on one side
    def crown_deform(v, a):
        t = max(0.0, min(1.0, v.z / 0.272))
        v.x += 0.046 * t * t
        v.y += 0.018 * t * t
        v.z -= 0.034 * t * t * (0.5 + 0.5 * math.cos(a - 0.35))
        return v

    b.lathe(CROWN_PROFILE, HAT_LIGHT, "hat", loc=(0.0, 0.0, HAT_BASE), deform=crown_deform,
            segs=20, name="hat-crown")

    # teal band tied loosely around the crown
    band_z = HAT_BASE + 0.072
    b.torus(TEAL, "hat", (0.0, 0.0, band_z), major=0.369, minor=0.021, scale=(1.0, 1.0, 1.42),
            major_segs=22, minor_segs=5, name="hat-band")
    # loose knot on the back-right + two short tails
    kdir = Vector((math.cos(1.04), math.sin(1.04), 0.0))
    knot = kdir * 0.392 + Vector((0.0, 0.0, band_z - 0.014))
    b.sphere(TEAL, "hat", knot, (0.046, 0.040, 0.044), (0.0, 0.0, 1.04 - math.pi / 2),
             segs=10, rings=6, name="band-knot")
    add_cloth(b, TEAL, "hat", knot + Vector((0.014, 0.006, -0.018)), Vector((0.300, 0.392, 1.858)),
              0.030, thick=0.40, segs=9)
    add_cloth(b, TEAL_SOFT, "hat", knot + Vector((-0.012, 0.014, -0.022)), Vector((0.222, 0.430, 1.872)),
              0.026, thick=0.40, segs=8)


# --------------------------------------------------------------------------
# Body
# --------------------------------------------------------------------------
def build_legs(b):
    for sign in (-1.0, 1.0):
        side = "R" if sign > 0 else "L"

        # ---- loose deep-teal trouser leg with a rolled cuff -------------------
        b.lathe([(0.098, 0.585), (0.108, 0.600), (0.113, 0.680), (0.119, 0.780), (0.126, 0.860), (0.128, 0.920)],
                DEEP_TEAL, f"leg{side}", loc=(sign * 0.120, 0.0, 0.0), scale=(1.0, 0.95, 1.0), segs=14, name="trouser-leg")
        b.torus(DEEP_TEAL_LIGHT, f"leg{side}", (sign * 0.120, 0.0, 0.600), major=0.112, minor=0.028,
                scale=(1.0, 0.95, 1.15), major_segs=14, minor_segs=5, name="trouser-cuff")

        # ---- thick oatmeal long sock ------------------------------------------
        b.lathe([(0.080, 0.120), (0.088, 0.180), (0.092, 0.300), (0.095, 0.420), (0.093, 0.520),
                 (0.088, 0.552), (0.060, 0.568)],
                SOCK, f"shin{side}", loc=(sign * 0.132, 0.0, 0.0), segs=12, name="sock")
        b.torus(SOCK_SHADE, f"shin{side}", (sign * 0.132, 0.0, 0.540), major=0.090, minor=0.023,
                scale=(1.0, 1.0, 1.10), major_segs=14, minor_segs=4, name="sock-cuff")

        # ---- old round-toe brown leather boot ---------------------------------
        yaw = sign * 0.09
        ax = sign * 0.134

        def P(lx, ly, lz):
            return (ax + lx * math.cos(yaw) - ly * math.sin(yaw),
                    lx * math.sin(yaw) + ly * math.cos(yaw), lz)

        fb = f"foot{side}"
        b.sphere(BOOT_SOLE, fb, P(0.0, -0.075, 0.035), (0.136, 0.236, 0.036), (0.0, 0.0, yaw), segs=12, rings=5, name="boot-sole")
        b.sphere(BOOT, fb, P(0.0, -0.072, 0.100), (0.128, 0.208, 0.092), (0.0, 0.0, yaw), segs=14, rings=8, name="boot-foot")
        b.sphere(BOOT_LIGHT, fb, P(0.0, -0.208, 0.100), (0.119, 0.113, 0.089), (0.0, 0.0, yaw), segs=12, rings=6, name="boot-toe")
        b.lathe([(0.096, 0.085), (0.107, 0.125), (0.108, 0.190), (0.103, 0.250), (0.094, 0.288)],
                BOOT, fb, loc=P(0.0, 0.010, 0.0), rot=(0.0, 0.0, yaw), segs=12, name="boot-shaft")
        b.torus(BOOT_LIGHT, fb, P(0.0, 0.010, 0.286), major=0.098, minor=0.025, rot=(0.0, 0.0, yaw),
                scale=(1.0, 1.0, 0.92), major_segs=14, minor_segs=4, name="boot-cuff")

    # ---- trouser hip block ------------------------------------------------------
    b.lathe([(0.212, 0.860), (0.245, 0.885), (0.262, 0.930), (0.264, 0.970), (0.250, 1.000), (0.226, 1.020)],
            DEEP_TEAL, "hips", scale=(1.0, 0.78, 1.0), segs=20, name="trouser-hip")


def build_torso(b):
    # ---- washed coral short jacket ----------------------------------------------
    b.lathe([(0.250, 0.915), (0.268, 0.940), (0.280, 0.985), (0.284, 1.040), (0.276, 1.100),
             (0.264, 1.160), (0.250, 1.220), (0.230, 1.280), (0.196, 1.330), (0.140, 1.375),
             (0.088, 1.395)],
            CORAL, "chest", scale=(1.0, 0.76, 1.0), segs=26, name="jacket")
    b.torus(CORAL_DARK, "chest", (0.0, 0.0, 0.932), major=0.262, minor=0.025, scale=(1.0, 0.77, 1.2),
            major_segs=20, minor_segs=4, name="jacket-hem")

    # ---- cream shirt front: vertical strip + a soft folded panel up the chest ---
    b.rounded_box(CREAM, "chest", (0.0, -0.200, 1.072), (0.086, 0.046, 0.285), rot=(-0.04, 0.0, 0.0),
                  bevel=0.022, segments=2, name="shirt-strip")
    add_cloth(b, CREAM, "chest", Vector((0.0, -0.146, 1.362)), Vector((0.0, -0.207, 1.192)),
              0.051, thick=0.56, segs=12)
    # three amber buttons down the shirt
    for zz, yy in ((1.158, -0.2245), (1.075, -0.2235), (0.990, -0.2235)):
        b.sphere(AMBER, "chest", (0.0, yy, zz), (0.015, 0.009, 0.015), (0.0, 0.0, 0.0), segs=8, rings=5, name="button")

    # ---- long washed-coral lapels framing the open shirt ------------------------
    for sign in (-1.0, 1.0):
        b.rounded_box(CORAL_LIGHT, "chest", (sign * 0.0715, -0.178, 1.158), (0.072, 0.036, 0.430),
                      rot=(-0.235, sign * 0.07, sign * 0.28), bevel=0.019, segments=2, name="lapel")

    # ---- patch pockets on the lower front ---------------------------------------
    for sign in (-1.0, 1.0):
        b.rounded_box(CORAL_LIGHT, "chest", (sign * 0.160, -0.184, 0.992), (0.096, 0.028, 0.082),
                      rot=(-0.04, 0.0, sign * 0.56), bevel=0.016, segments=2, name="pocket")
        b.rounded_box(CORAL_DARK, "chest", (sign * 0.163, -0.187, 1.030), (0.100, 0.026, 0.026),
                      rot=(-0.04, 0.0, sign * 0.56), bevel=0.010, segments=1, name="pocket-flap")

    # ---- cream shirt collar peeking above the scarf ------------------------------
    b.torus(CREAM, "chest", (0.0, 0.004, 1.414), major=0.108, minor=0.029, scale=(1.0, 0.95, 0.95),
            major_segs=18, minor_segs=4, name="shirt-collar")

    # ---- long teal scarf wrapped once around the neck ---------------------------
    b.torus(TEAL, "chest", (0.0, 0.0, 1.348), major=0.150, minor=0.052, rot=(0.10, 0.0, 0.0),
            scale=(1.0, 0.98, 1.15), major_segs=24, minor_segs=7, name="scarf-wrap")
    b.torus(TEAL_SOFT, "chest", (0.004, 0.008, 1.377), major=0.142, minor=0.040, rot=(0.03, 0.03, 0.0),
            scale=(1.0, 0.97, 1.10), major_segs=18, minor_segs=5, name="scarf-fold")
    # loose knot at the front-left + a short end tucked over the chest
    b.sphere(TEAL, "chest", (-0.105, -0.168, 1.318), (0.052, 0.048, 0.050), (0.0, 0.0, -0.40), segs=12, rings=7, name="scarf-knot")
    b.sphere(TEAL_LIGHT, "chest", (-0.128, -0.186, 1.326), (0.028, 0.028, 0.026), (0.0, 0.0, -0.40), segs=10, rings=6, name="scarf-knot-fold")
    add_cloth(b, TEAL, "chest", Vector((-0.112, -0.190, 1.300)), Vector((-0.166, -0.234, 1.168)),
              0.040, thick=0.34, segs=10)

    # ---- neck ---------------------------------------------------------------------
    b.cylinder(SKIN, "neck", (0.0, 0.010, 1.380), radius=0.076, height=0.180, segs=14, name="neck")


def build_arms(b):
    for sign in (-1.0, 1.0):
        side = "R" if sign > 0 else "L"
        # soft shoulder
        b.sphere(CORAL, f"arm{side}", (sign * 0.244, 0.0, 1.296), (0.098, 0.095, 0.092),
                 (0.0, -sign * 0.20, 0.0), segs=12, rings=8, name="shoulder")
        # loose upper sleeve
        b.lathe([(0.082, -0.175), (0.093, -0.130), (0.097, -0.030), (0.094, 0.050), (0.085, 0.110), (0.055, 0.155)],
                CORAL, f"arm{side}", loc=(sign * 0.292, 0.0, 1.160), rot=(0.0, -sign * 0.13, 0.0),
                scale=(1.0, 0.97, 1.0), segs=14, name="sleeve-upper")
        # forearm sleeve
        b.lathe([(0.073, -0.135), (0.083, -0.100), (0.088, -0.020), (0.086, 0.050), (0.076, 0.110), (0.048, 0.150)],
                CORAL, f"forearm{side}", loc=(sign * 0.325, 0.0, 0.940), rot=(0.0, -sign * 0.045, 0.0),
                scale=(1.0, 0.97, 1.0), segs=14, name="sleeve-fore")
        # rolled cuff showing the cream lining
        b.torus(CREAM_DARK, f"forearm{side}", (sign * 0.331, 0.0, 0.836), major=0.080, minor=0.027,
                rot=(0.0, -sign * 0.045, 0.0), scale=(1.0, 1.0, 1.16), major_segs=14, minor_segs=5, name="cuff")
        # hand + thumb
        b.sphere(SKIN, f"hand{side}", (sign * 0.335, -0.004, 0.735), (0.081, 0.076, 0.094),
                 (0.0, -sign * 0.05, 0.0), segs=12, rings=8, name="hand")
        b.sphere(SKIN, f"hand{side}", (sign * 0.287, -0.036, 0.752), (0.029, 0.032, 0.046),
                 (0.22, 0.0, sign * 0.30), segs=8, rings=5, name="thumb")


def build_head(b, surf):
    b.lathe(HEAD_PROFILE, SKIN, "head", loc=HC, scale=(1.0, HEAD_YSCALE, 1.0), segs=26, name="head")
    for sign in (-1.0, 1.0):
        b.sphere(SKIN, "head", (sign * 0.318, 0.014, 1.690), (0.046, 0.064, 0.076),
                 (0.0, 0.0, sign * 0.25), segs=10, rings=7, name="ear")
        b.sphere(EAR_IN, "head", (sign * 0.338, -0.004, 1.692), (0.022, 0.038, 0.048),
                 (0.0, 0.0, sign * 0.35), segs=8, rings=5, name="ear-inner")
    add_face(b, surf)


# --------------------------------------------------------------------------
# Long scarf ends bound to scarfL / scarfR (visible from the front and back).
# --------------------------------------------------------------------------
def build_scarf_tails(b):
    for sign, bone in ((-1.0, "scarfL"), (1.0, "scarfR")):
        root = Vector((sign * SCARF_ROOT_X, 0.072, 1.392))
        tip = Vector((sign * SCARF_TIP_X, 0.205, 0.922))
        # main ribbon draping down the back, outside the backpack silhouette
        add_cloth(b, TEAL, bone, root, tip, 0.060, thick=0.32, segs=12)
        # fringe tassels along the ribbon end
        d = tip - root
        rz = math.atan2(-d.x, d.y)
        wdir = Vector((math.cos(rz), math.sin(rz), 0.0))
        for k, len_ in zip((-0.042, -0.015, 0.014, 0.041), (0.066, 0.084, 0.076, 0.060)):
            base = tip + wdir * k + Vector((0.0, 0.0, 0.038))
            col = TEAL_LIGHT if k < 0 else TEAL_SOFT
            b.cone(col, bone, base + Vector((0.0, 0.0, -len_ * 0.5)), radius_bottom=0.0030, radius_top=0.0105,
                   height=len_, rot=(0.0, sign * 0.10 * (1 if k > 0 else -0.2), 0.0), segs=6, name="scarf-fringe")


# --------------------------------------------------------------------------
# Backpack
# --------------------------------------------------------------------------
def build_pack(b):
    # ---- old canvas rucksack ------------------------------------------------------
    b.rounded_box(CANVAS, "backpack", (0.0, 0.335, 1.055), (0.420, 0.260, 0.460), bevel=0.115, segments=4, name="pack-body")
    b.sphere(CANVAS_LIGHT, "backpack", (0.0, 0.385, 1.262), (0.226, 0.134, 0.100), segs=12, rings=8, name="pack-flap-top")
    b.rounded_box(CANVAS_LIGHT, "backpack", (0.0, 0.472, 1.195), (0.370, 0.055, 0.215), rot=(-0.06, 0.0, 0.0),
                  bevel=0.028, segments=3, name="pack-flap")
    # stitched-on canvas patch on the lower back (old, repaired look)
    b.rounded_box(PATCH, "backpack", (-0.090, 0.466, 0.930), (0.118, 0.020, 0.092), rot=(0.0, 0.0, 0.10),
                  bevel=0.018, segments=2, name="pack-patch")
    b.rounded_box(CANVAS_DARK, "backpack", (-0.090, 0.477, 0.930), (0.070, 0.010, 0.050), rot=(0.0, 0.0, 0.10),
                  bevel=0.012, segments=1, name="pack-patch-inner")
    # leather closure strap + amber buckle
    b.rounded_box(STRAP, "backpack", (0.0, 0.508, 1.128), (0.052, 0.026, 0.125), rot=(-0.06, 0.0, 0.0),
                  bevel=0.011, segments=1, name="pack-clasp")
    b.rounded_box(AMBER, "backpack", (0.0, 0.524, 1.098), (0.068, 0.020, 0.048), rot=(-0.06, 0.0, 0.0),
                  bevel=0.010, segments=1, name="pack-buckle")
    b.rounded_box(STRAP_DARK, "backpack", (0.0, 0.536, 1.098), (0.032, 0.018, 0.030), rot=(-0.06, 0.0, 0.0),
                  bevel=0.007, segments=1, name="pack-buckle-hole")

    # ---- small gold star-sprout badge on the flap ---------------------------------
    star_loc = Vector((0.0, 0.506, 1.238))
    sdir = Vector((0.0, 1.0, 0.0))
    sup = Vector((0.0, 0.0, 1.0))
    sright = sup.cross(sdir)
    add_star(b, AMBER_DARK, "backpack", star_loc, normal=sdir, radius=0.068, inner=0.46, depth=0.020)
    add_star(b, AMBER_LIGHT, "backpack", star_loc + sdir * 0.009, normal=sdir, radius=0.050, inner=0.46, depth=0.018)
    for lx, ang in ((-0.022, -0.60), (0.022, 0.60)):
        b.sphere(LEAF, "backpack", star_loc + sright * lx + sup * 0.062 + sdir * 0.005, (0.014, 0.009, 0.026),
                 (0.0, ang, 0.0), segs=8, rings=5, name="badge-leaf")
    b.sphere(LEAF_LIGHT, "backpack", star_loc + sup * 0.074 + sdir * 0.006, (0.010, 0.008, 0.019),
             (0.0, 0.0, 0.0), segs=8, rings=5, name="badge-leaf-mid")

    # ---- side pockets ---------------------------------------------------------------
    for sign in (-1.0, 1.0):
        b.sphere(CANVAS_DARK, "backpack", (sign * 0.210, 0.336, 0.975), (0.050, 0.086, 0.106),
                 (0.0, 0.0, sign * 0.07), segs=10, rings=6, name="pack-pocket")
        b.sphere(CANVAS_LIGHT, "backpack", (sign * 0.216, 0.336, 1.040), (0.050, 0.088, 0.040),
                 (0.0, 0.0, sign * 0.07), segs=10, rings=5, name="pack-pocket-flap")

    # ---- beige bedroll tied across the top ------------------------------------------
    roll_c = Vector((0.0, 0.352, 1.405))
    b.cylinder(ROLL, "backpack", roll_c, radius=0.098, height=0.520, rot=(0.0, math.pi / 2, 0.0), segs=20, name="bedroll")
    for sign in (-1.0, 1.0):
        b.sphere(ROLL, "backpack", (sign * 0.258, roll_c.y, roll_c.z), (0.044, 0.098, 0.098), segs=10, rings=6, name="bedroll-end")
        b.torus(ROLL_DARK, "backpack", (sign * 0.298, roll_c.y, roll_c.z), major=0.050, minor=0.014, rot=(0.0, math.pi / 2, 0.0),
                major_segs=12, minor_segs=4, name="bedroll-spiral")
        b.sphere(ROLL_DARK, "backpack", (sign * 0.296, roll_c.y, roll_c.z), (0.012, 0.025, 0.025), segs=8, rings=5, name="bedroll-spiral-core")
    for sign in (-1.0, 1.0):
        b.torus(STRAP, "backpack", (sign * 0.150, roll_c.y, roll_c.z), major=0.103, minor=0.014, rot=(0.0, math.pi / 2, 0.0),
                major_segs=12, minor_segs=4, name="roll-strap")
        b.rounded_box(STRAP, "backpack", (sign * 0.150, 0.462, 1.330), (0.036, 0.020, 0.150), rot=(-0.10, 0.0, 0.0),
                      bevel=0.009, segments=1, name="roll-strap-down")
        b.rounded_box(AMBER, "backpack", (sign * 0.150, 0.475, 1.282), (0.050, 0.018, 0.038), rot=(-0.10, 0.0, 0.0),
                      bevel=0.008, segments=1, name="roll-buckle")

    # ---- shoulder straps over the shoulders into chest and pack ----------------------
    for sign in (-1.0, 1.0):
        b.torus(STRAP, "backpack", (sign * 0.165, 0.050, 1.240), major=0.125, minor=0.024, rot=(0.0, math.pi / 2, 0.0),
                arc=(0.55 * math.pi, 1.60 * math.pi), major_segs=18, minor_segs=5, name="shoulder-strap")


# --------------------------------------------------------------------------
# Debug renders
# --------------------------------------------------------------------------
def render_debug_views(b, name):
    scene = b.scene
    cam = scene.camera
    target = bpy.data.objects.get("PreviewTarget")
    if cam is None or target is None:
        print("DEBUG: preview camera missing, skipping debug views")
        return
    out_dir = BLENDER_DIR / "preview_debug"
    out_dir.mkdir(parents=True, exist_ok=True)
    made = []

    def add_light(nm, loc, energy, size, color):
        data = bpy.data.lights.new(nm, "AREA")
        data.energy = energy
        data.shape = "DISK"
        data.size = size
        data.color = color
        obj = bpy.data.objects.new(nm, data)
        scene.collection.objects.link(obj)
        obj.location = loc
        c = obj.constraints.new("TRACK_TO")
        c.target = target
        c.track_axis = "TRACK_NEGATIVE_Z"
        c.up_axis = "UP_Y"
        made.append(obj)

    def shot(tag, cam_loc, tgt_loc, lens, back=False):
        if back:
            add_light("DbgKey", (-2.2, 3.8, 4.0), 430, 3.0, (1.0, 0.86, 0.72))
            add_light("DbgFill", (2.8, 2.5, 2.8), 180, 3.4, (0.72, 0.88, 1.0))
        cam.location = cam_loc
        target.location = tgt_loc
        cam.data.lens = lens
        scene.render.filepath = str(out_dir / f"{name}_{tag}.png")
        bpy.ops.render.render(write_still=True)
        print("DEBUG", tag, scene.render.filepath, flush=True)
        if back:
            for obj in made:
                bpy.data.objects.remove(obj, do_unlink=True)
            made.clear()

    shot("front", (0.0, -5.15, 1.62), (0.0, 0.0, 1.16), 58)
    shot("threequarter", (-1.55, -4.85, 1.95), (0.0, 0.0, 1.15), 58)
    shot("side", (5.10, 0.30, 1.55), (0.0, 0.0, 1.16), 58)
    shot("back", (1.20, 4.95, 1.95), (0.0, 0.0, 1.16), 58, back=True)
    shot("back_straight", (0.0, 5.15, 1.70), (0.0, 0.0, 1.16), 58, back=True)
    shot("back_left", (-1.35, 4.90, 1.95), (0.0, 0.0, 1.16), 58, back=True)
    shot("face", (0.62, -2.30, 1.76), (0.0, 0.0, 1.725), 70)

    cam.location = (1.55, -4.85, 1.95)
    target.location = (0.0, 0.0, b.target_height * 0.50)
    cam.data.lens = 58


# --------------------------------------------------------------------------
# Build
# --------------------------------------------------------------------------
def build_all(b):
    surf = HeadSurface(HC, HEAD_PROFILE, HEAD_YSCALE)
    build_legs(b)
    build_torso(b)
    build_arms(b)
    build_head(b, surf)
    build_hair(b, surf)
    build_hat(b)
    build_scarf_tails(b)
    build_pack(b)


def main():
    b = CharacterBuilder(NAME, target_height=2.30, seed=11)
    b.add_base_bones(
        hip_z=0.94, shoulder_z=1.30, shoulder_x=0.28, elbow_z=1.00, hand_z=0.72,
        head_z=1.40, hat_z=HAT_BASE, hip_x=0.118, knee_z=0.52, ankle_z=0.17,
        pack_y=0.30, pack_z=1.04, pack_top_z=1.38, arm_out=0.05,
    )
    # two extra scarf bones (total 21 bones): pivots at the scarf drop points
    b.add_bone("scarfL", "chest", (-0.160, 0.080, 1.390), (-0.330, 0.205, 0.930))
    b.add_bone("scarfR", "chest", (0.160, 0.080, 1.390), (0.330, 0.205, 0.930))
    b.set_style(scarf=1.0, idle_bob=0.85, walk_bob=0.9, walk_arm=0.9, walk_leg=0.92)
    build_all(b)

    info = b.finish(export=True, preview=True, source=True)
    print("STORY INFO", info, flush=True)
    if DEBUG_VIEWS:
        render_debug_views(b, NAME)


if __name__ == "__main__":
    main()
