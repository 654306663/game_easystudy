#!/usr/bin/env python3
"""Build `explorer` — 星芽岛的小探险家 (原画方案 A: 动画电影小探险家).

2.6-head-body, ~9-year-old gender-neutral little explorer: soft wavy straw hat
with a teal band and a gold star badge, coral cropped explorer jacket over a
cream V-neck, teal neckerchief, deep-teal shorts, cream mid socks, round brown
boots, a round canvas rucksack with a cream bedroll strapped across the top.

Design space: character faces -Y, +X is the camera side of the 3/4 preview,
Z is up, boots rest on z=0 and the straw hat tops out near z=2.30.  The kit
then fits everything to target_height=2.30.  Rigid 1.0 weights per part; the
base 19-bone rig only.

Run:
  "D:\\Program Files\\Blender\\blender.exe" -b --factory-startup --python app/tools/blender/build_explorer.py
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

NAME = "explorer"
DEBUG_VIEWS = os.environ.get("CHAR_DEBUG", "1") != "0"

# --------------------------------------------------------------------------
# Palette — Xingya brand colours (cream / coral / teal / amber / warm brown),
# nudged a touch deeper so the soft studio light still reads as macaron colour.
# --------------------------------------------------------------------------
SKIN = "#F1C19B"
SKIN_WARM = "#EBB58C"
EAR_IN = "#DE9E80"
NOSE = "#EBAE88"
BLUSH = "#EC967F"
LIP = "#E39C84"
HAIR = "#4B3327"
HAIR_HI = "#5C4030"
HAIR_DEEP = "#3D2A20"
BROW = "#5B3D2C"
LASH = "#38251A"
EYE_OUT = "#57351F"
EYE_MID = "#8A5A34"
EYE_GLOW = "#B67C47"
PUPIL = "#271710"
MOUTH = "#8C4A3A"
WHITE = "#FFFDF6"

CREAM = "#F6ECD6"
CREAM_DARK = "#EADAB8"
CREAM_WARM = "#F2E4C8"
CORAL = "#E67657"
CORAL_LIGHT = "#EE8869"
CORAL_DARK = "#CD6348"
CORAL_DEEP = "#B8553C"
TEAL = "#2C726B"
TEAL_LIGHT = "#55A297"
TEAL_DEEP = "#245C57"
DEEP_TEAL = "#2D5A63"
DEEP_TEAL_DARK = "#254E56"
AMBER = "#E8AE4A"
AMBER_LIGHT = "#F3C866"
AMBER_BRIGHT = "#F8DA8A"
AMBER_DARK = "#C58F36"
BROWN = "#6E4B35"
BROWN_LIGHT = "#8A5B38"
STRAP = "#7C5336"
STRAP_DARK = "#5E3F2A"
BOOT = "#77503A"
BOOT_LIGHT = "#8C6042"
BOOT_DARK = "#5A3C2A"
BOOT_SOLE = "#4A3122"
SOCK = "#EDE0C4"
SOCK_SHADE = "#DCCBAA"
CANVAS = "#AB7E50"
CANVAS_LIGHT = "#BF9664"
CANVAS_DARK = "#8F663C"
ROLL = "#E0CA9E"
ROLL_LIGHT = "#EAD7B2"
ROLL_DARK = "#AE8F60"
STRAW = "#CE9240"
STRAW_LIGHT = "#D69E4B"
STRAW_DARK = "#B07C33"
LEAF = "#7FA45E"
LEAF_LIGHT = "#9DBB74"

# --------------------------------------------------------------------------
# Head / face geometry frame (single source of truth for feature placement).
# --------------------------------------------------------------------------
HC = (0.0, 0.0, 1.69)          # head centre
HEAD_PROFILE = [               # (radius, z relative to head centre), bottom -> top
    (0.020, -0.412), (0.118, -0.402), (0.212, -0.372), (0.284, -0.332),
    (0.344, -0.272), (0.386, -0.202), (0.411, -0.122), (0.423, -0.042),
    (0.422, 0.042), (0.409, 0.128), (0.379, 0.218), (0.326, 0.298),
    (0.252, 0.360), (0.020, 0.414),
]
HEAD_YSCALE = 0.94
HAIR_CAP_C = (0.0, 0.06, 1.735)
HAIR_CAP_R = (0.447, 0.42, 0.40)

EYE_X = 0.163
EYE_Z = -0.028
BROW_Z = 0.082
NOSE_Z = -0.126
MOUTH_Z = -0.206
BLUSH_X = 0.258
BLUSH_Z = -0.124


# --------------------------------------------------------------------------
# Small geometry helpers built on the kit's public primitives.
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
    """Rotation whose local +Z is `normal` and local +Y is as close to up as possible."""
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
        """Return (world point, euler, normal, tangent_x, tangent_up) at face x / z."""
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
    """Convenience wrapper so eye layers / highlights share one tangent plane."""

    def __init__(self, surf, x, z):
        self.p, self.rot, self.n, self.t, self.u = surf.frame(x, z, 0.0)

    def at(self, lx=0.0, lz=0.0, out=0.0):
        return self.p + self.t * lx + self.u * lz + self.n * out


def add_star(b, color, bone, loc, normal=(0.0, -1.0, 0.0), radius=0.07, inner=0.44,
             depth=0.026, spin=0.0, name="star", smooth=False):
    """A small faceted 5-point star (a closed 10-sided bipyramid), via the kit's part factory."""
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


# Soft tapered lock with a full, rounded lower belly and a soft, blunt tip.
LOCK_FRAC = [(0.30, 0.030), (0.82, 0.004), (1.00, -0.15), (0.99, -0.38),
             (0.92, -0.60), (0.80, -0.78), (0.58, -0.92), (0.00, -1.00)]
# Cloth ribbon: broad, flat, rounded end.
CLOTH_FRAC = [(0.35, 0.02), (0.85, 0.0), (1.00, -0.07), (1.00, -0.42),
              (0.99, -0.80), (0.93, -0.95), (0.55, -1.00), (0.00, -1.00)]


def add_lock(b, color, bone, root, tip, half_w, thick=0.55, segs=9, bend=0.0, name=None):
    """Soft tapered lock (hair bang, cloth end) from `root` to a pointed `tip`."""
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
    """Soft rounded cloth ribbon (scarf end, band tail) from `root` to `tip`."""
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
# Face
# --------------------------------------------------------------------------
def add_face(b, surf):
    for sign in (-1.0, 1.0):
        eye = FaceFrame(surf, sign * EYE_X, EYE_Z)
        rot = eye.rot

        def layer(color, rx, rz, thick, lx=0.0, lz=0.0, out=0.0, segs=14, rings=8, name="eye"):
            b.sphere(color, "head", eye.at(lx, lz, out), (rx, thick, rz), rot, segs=segs, rings=rings, name=name)

        # layered chestnut iris: deep rim -> warm chestnut -> amber lower glow -> pupil -> highlights
        layer(EYE_OUT, 0.062, 0.086, 0.040, out=-0.012, segs=16, rings=9)
        layer(EYE_MID, 0.049, 0.071, 0.024, lz=-0.004, out=0.006, segs=14, rings=8)
        layer(EYE_GLOW, 0.031, 0.018, 0.014, lz=-0.052, out=0.017, segs=10, rings=6)
        layer(PUPIL, 0.033, 0.048, 0.018, out=0.013, segs=12, rings=7)
        layer(WHITE, 0.019, 0.024, 0.012, lx=-0.021, lz=0.031, out=0.022, segs=10, rings=6)
        layer(WHITE, 0.009, 0.011, 0.009, lx=0.022, lz=-0.030, out=0.021, segs=8, rings=4)
        # Soft upper lash line, thin and brown (never a thick black liner).
        p_up = eye.at(0.0, 0.034, 0.005)
        b.torus(LASH, "head", p_up, major=0.064, minor=0.0072, rot=(math.pi / 2 + rot[0], 0.0, rot[2]),
                scale=(0.98, 0.74, 1.0), arc=(0.14 * math.pi, 0.86 * math.pi), major_segs=16, minor_segs=4,
                name="lash")

        # soft brown arched eyebrows
        bp, brot, _n, _t, _u = surf.frame(sign * 0.168, BROW_Z, 0.004)
        b.torus(BROW, "head", bp, major=0.060, minor=0.0120,
                rot=(math.pi / 2 + brot[0], 0.0, brot[2]), scale=(1.0, 0.50, 1.0),
                arc=(0.20 * math.pi, 0.80 * math.pi), major_segs=14, minor_segs=5, name="brow")

        # one soft cheek blush, fading into the cheek
        pt, rotb, _n, _t, _u = surf.frame(sign * BLUSH_X, BLUSH_Z, 0.003)
        b.sphere(BLUSH, "head", pt, (0.064, 0.012, 0.041), rotb, segs=10, rings=6, name="blush")

    # button nose
    np_, nrot, _n, _t, _u = surf.frame(0.0, NOSE_Z, 0.016)
    b.sphere(NOSE, "head", np_, (0.042, 0.040, 0.035), nrot, segs=14, rings=8, name="nose")

    # gentle closed smile
    mp, mrot, _n, _t, _u = surf.frame(0.0, MOUTH_Z, 0.006)
    b.torus(MOUTH, "head", mp, major=0.063, minor=0.0105,
            rot=(math.pi / 2 + mrot[0], 0.0, mrot[2]), scale=(1.0, 0.88, 1.0),
            arc=(3.50, 5.92), major_segs=20, minor_segs=6, name="mouth")


# --------------------------------------------------------------------------
# Hair
# --------------------------------------------------------------------------
def build_hair(b, surf):
    b.sphere(HAIR, "head", HAIR_CAP_C, HAIR_CAP_R, segs=20, rings=10, name="hair-cap")

    def fp(x, z, out=0.0):
        """Face surface point from absolute z."""
        return surf.point(x, z - HC[2], out)

    def cap_pt(x, z, out=0.0):
        cx, cy, cz = HAIR_CAP_C
        rx, ry, rz = HAIR_CAP_R
        k = 0.0
        k = max(0.0, 1.0 - (x / rx) ** 2 - ((z - cz) / rz) ** 2)
        return Vector((x, cy + (ry + out) * math.sqrt(k), z))

    # ---- fringe: two overlapping layers of soft locks under the brim --------
    # back layer: wide, slightly darker, fills the hairline
    fringe_back = [
        # root_x, root_z, tip_x, tip_z, half_w, root_out, tip_out
        (-0.300, 1.948, -0.370, 1.774, 0.066, 0.004, 0.018),
        (-0.155, 1.956, -0.190, 1.812, 0.074, 0.004, 0.018),
        (0.005, 1.960, 0.030, 1.840, 0.074, 0.004, 0.018),
        (0.158, 1.956, 0.214, 1.812, 0.074, 0.004, 0.018),
        (0.302, 1.948, 0.370, 1.786, 0.066, 0.004, 0.018),
    ]
    for rx, rz_, tx, tz, hw, ro, to in fringe_back:
        add_lock(b, HAIR_DEEP, "head", fp(rx, rz_, ro), fp(tx, tz, to), hw, thick=0.50, segs=8)

    # front layer: narrower, lighter, softer tips sitting on top of the seams
    fringe_front = [
        (-0.238, 1.950, -0.292, 1.766, 0.054, 0.012, 0.032),
        (-0.070, 1.958, -0.128, 1.790, 0.056, 0.012, 0.036),
        (0.086, 1.960, 0.140, 1.815, 0.052, 0.012, 0.036),
        (0.240, 1.950, 0.300, 1.792, 0.054, 0.012, 0.032),
    ]
    for rx, rz_, tx, tz, hw, ro, to in fringe_front:
        add_lock(b, HAIR, "head", fp(rx, rz_, ro), fp(tx, tz, to), hw, thick=0.50, segs=8)

    # ---- sideburn locks in front of the ears -------------------------------
    for sign in (-1.0, 1.0):
        add_lock(b, HAIR, "head", fp(sign * 0.372, 1.905, 0.016), fp(sign * 0.416, 1.668, 0.026),
                 0.040, thick=0.62, segs=8)

    # ---- back hair hanging under the hat, with flipped ends -----------------
    back = [
        (0.000, 1.925, 0.020, 1.500, 0.070, 0.004, 0.012),
        (-0.135, 1.925, -0.180, 1.525, 0.070, 0.004, 0.012),
        (0.135, 1.925, 0.172, 1.545, 0.068, 0.004, 0.012),
        (-0.264, 1.912, -0.332, 1.600, 0.060, 0.004, 0.012),
        (0.264, 1.912, 0.314, 1.615, 0.060, 0.004, 0.012),
    ]
    for rx, rz_, tx, tz, hw, ro, to in back:
        add_lock(b, HAIR, "head", cap_pt(rx, rz_, ro), cap_pt(tx, tz, to), hw, thick=0.62, segs=8)

    # flipped hair tips at the sides (发尾略翘)
    add_lock(b, HAIR, "head", cap_pt(-0.404, 1.738, 0.006), Vector((-0.506, 0.212, 1.700)), 0.034, thick=0.62, segs=8)
    add_lock(b, HAIR, "head", cap_pt(0.404, 1.738, 0.006), Vector((0.504, 0.212, 1.664)), 0.034, thick=0.62, segs=8)


# --------------------------------------------------------------------------
# Straw hat
# --------------------------------------------------------------------------
HAT_BASE = 1.972

BRIM_PROFILE = [
    (0.295, 0.046), (0.400, 0.038), (0.500, 0.028), (0.590, 0.018),
    (0.660, 0.010), (0.700, 0.004), (0.722, -0.008), (0.716, -0.026),
    (0.696, -0.038), (0.645, -0.034), (0.550, -0.026), (0.430, -0.018),
    (0.295, -0.006),
]
CROWN_PROFILE = [
    (0.370, 0.000), (0.392, 0.030), (0.404, 0.080), (0.405, 0.140),
    (0.392, 0.205), (0.365, 0.260), (0.320, 0.305), (0.255, 0.338),
    (0.175, 0.356), (0.095, 0.356), (0.040, 0.344), (0.000, 0.330),
]


def brim_deform(v, a):
    r = math.hypot(v.x, v.y)
    t = max(0.0, min(1.0, (r - 0.295) / 0.427))
    front = -math.sin(a)          # a = -pi/2 -> character front
    wave = math.sin(3.0 * a + 0.72)
    v.z += (0.046 * front - 0.012) * t * t + 0.028 * wave * (t ** 2.2)
    return v


def build_hat(b):
    # soft wavy brim: thick rounded edge, front lifted, back drooping
    b.lathe(BRIM_PROFILE, STRAW, "hat", loc=(0.0, 0.0, HAT_BASE), closed_profile=True,
            deform=brim_deform, segs=30, name="hat-brim")

    # raised woven ring following the same wave as the brim
    radius, zc, half = 0.596, 0.020, 0.011
    ring = [(radius - half, zc - half * 0.9), (radius - half * 0.5, zc + half * 0.8),
            (radius + half * 0.5, zc + half * 0.8), (radius + half, zc - half * 0.9),
            (radius + half * 0.55, zc - half * 1.5), (radius - half * 0.55, zc - half * 1.5)]
    b.lathe(ring, STRAW_DARK, "hat", loc=(0.0, 0.0, HAT_BASE), closed_profile=True,
            deform=brim_deform, segs=28, name="hat-weave")

    # soft crown with a gentle dent and a jaunty lean
    def crown_deform(v, a):
        t = max(0.0, min(1.0, v.z / 0.356))
        v.x += 0.026 * t * t
        v.z -= 0.010 * t * t * math.cos(2.0 * a + 0.3)
        return v

    b.lathe(CROWN_PROFILE, STRAW_LIGHT, "hat", loc=(0.0, 0.0, HAT_BASE), deform=crown_deform,
            segs=22, name="hat-crown")

    # teal cloth band
    band_z = HAT_BASE + 0.088
    b.torus(TEAL, "hat", (0.0, 0.0, band_z), major=0.402, minor=0.026, scale=(1.0, 1.0, 1.55),
            major_segs=22, minor_segs=5, name="hat-band")

    # band knot + short tails at the back-right
    kdir = Vector((math.cos(1.07), math.sin(1.07), 0.0))
    knot = kdir * 0.428 + Vector((0.0, 0.0, band_z - 0.012))
    b.sphere(TEAL, "hat", knot, (0.050, 0.046, 0.052), (0.0, 0.0, 1.07 - math.pi / 2),
             segs=12, rings=7, name="band-knot")
    add_cloth(b, TEAL, "hat", knot + Vector((0.012, 0.004, -0.020)), Vector((0.305, 0.405, 1.885)),
              0.034, thick=0.42, segs=10)
    add_cloth(b, TEAL_LIGHT, "hat", knot + Vector((-0.012, 0.014, -0.024)), Vector((0.230, 0.452, 1.900)),
              0.030, thick=0.42, segs=9)

    # star badge on the band (front-right, camera side): cream medallion + gold star
    phi = -math.pi / 2 + 0.62
    n = Vector((math.cos(phi), math.sin(phi), 0.0))
    disc = n * 0.434 + Vector((0.0, 0.0, band_z))
    yaw = math.atan2(n.x, -n.y)
    b.sphere(CREAM_DARK, "hat", disc, (0.090, 0.017, 0.090), (0.0, 0.0, yaw), segs=14, rings=6, name="badge-disc")
    add_star(b, AMBER, "hat", disc + n * 0.010, normal=n, radius=0.079, inner=0.46, depth=0.022)
    add_star(b, AMBER_LIGHT, "hat", disc + n * 0.020, normal=n, radius=0.062, inner=0.46, depth=0.022)
    b.sphere(AMBER_BRIGHT, "hat", disc + n * 0.033, (0.013, 0.009, 0.013), (0.0, 0.0, yaw), segs=8, rings=5, name="badge-pip")


# --------------------------------------------------------------------------
# Body
# --------------------------------------------------------------------------
def build_legs(b):
    for sign in (-1.0, 1.0):
        side = "R" if sign > 0 else "L"

        # ---- shorts leg + neat hem ------------------------------------------
        b.lathe([(0.128, 0.584), (0.136, 0.600), (0.138, 0.660), (0.140, 0.740), (0.138, 0.800), (0.118, 0.840)],
                DEEP_TEAL, f"leg{side}", loc=(sign * 0.156, 0.0, 0.0), scale=(1.0, 0.94, 1.0), segs=14, name="shorts-leg")
        b.torus(DEEP_TEAL_DARK, f"leg{side}", (sign * 0.156, 0.0, 0.598), major=0.131, minor=0.022,
                scale=(1.0, 0.94, 1.25), major_segs=14, minor_segs=4, name="shorts-hem")

        # ---- bare knee peeking between shorts and sock ----------------------
        b.sphere(SKIN, f"shin{side}", (sign * 0.158, 0.0, 0.552), (0.096, 0.097, 0.076), segs=10, rings=6, name="knee")

        # ---- cream mid sock with a ribbed fold at the top --------------------
        b.lathe([(0.090, 0.140), (0.099, 0.200), (0.104, 0.300), (0.107, 0.400), (0.106, 0.470), (0.096, 0.512), (0.060, 0.524)],
                SOCK, f"shin{side}", loc=(sign * 0.160, 0.0, 0.0), segs=12, name="sock")
        b.torus(SOCK_SHADE, f"shin{side}", (sign * 0.160, 0.0, 0.494), major=0.103, minor=0.023,
                scale=(1.0, 1.0, 1.05), major_segs=14, minor_segs=4, name="sock-cuff")

        # ---- round-toe brown boot --------------------------------------------
        yaw = sign * 0.11
        ax = sign * 0.162

        def P(lx, ly, lz):
            return (ax + lx * math.cos(yaw) - ly * math.sin(yaw),
                    lx * math.sin(yaw) + ly * math.cos(yaw), lz)

        fb = f"foot{side}"
        b.sphere(BOOT_SOLE, fb, P(0.0, -0.090, 0.040), (0.157, 0.272, 0.042), (0.0, 0.0, yaw), segs=12, rings=5, name="boot-sole")
        b.sphere(BOOT, fb, P(0.0, -0.085, 0.112), (0.148, 0.238, 0.106), (0.0, 0.0, yaw), segs=14, rings=8, name="boot-foot")
        b.sphere(BOOT_LIGHT, fb, P(0.0, -0.240, 0.112), (0.137, 0.130, 0.101), (0.0, 0.0, yaw), segs=12, rings=6, name="boot-toe")
        b.lathe([(0.112, 0.095), (0.121, 0.135), (0.122, 0.195), (0.117, 0.250), (0.108, 0.288)],
                BOOT, fb, loc=P(0.0, 0.008, 0.0), rot=(0.0, 0.0, yaw), segs=12, name="boot-shaft")
        b.torus(BOOT_LIGHT, fb, P(0.0, 0.008, 0.286), major=0.111, minor=0.029, rot=(0.0, 0.0, yaw),
                scale=(1.0, 1.0, 0.95), major_segs=14, minor_segs=4, name="boot-cuff")
        # small amber rivet on the outer ankle
        b.sphere(AMBER, fb, P(sign * 0.128, -0.012, 0.214), (0.022, 0.022, 0.024), (0.0, 0.0, yaw),
                 segs=8, rings=5, name="boot-button")

    # ---- shorts hip block ------------------------------------------------------
    b.lathe([(0.238, 0.750), (0.283, 0.780), (0.300, 0.820), (0.303, 0.860), (0.292, 0.900), (0.262, 0.930)],
            DEEP_TEAL, "hips", scale=(1.0, 0.77, 1.0), segs=20, name="shorts-hip")


def build_torso(b):
    # ---- coral cropped jacket body ---------------------------------------------
    b.lathe([(0.270, 0.893), (0.287, 0.915), (0.303, 0.955), (0.315, 1.010), (0.318, 1.060),
             (0.310, 1.120), (0.297, 1.180), (0.278, 1.240), (0.252, 1.295), (0.212, 1.345),
             (0.155, 1.385), (0.100, 1.405)],
            CORAL, "chest", scale=(1.0, 0.745, 1.0), segs=24, name="jacket")
    b.torus(CORAL_DARK, "chest", (0.0, 0.0, 0.906), major=0.288, minor=0.028, scale=(1.0, 0.75, 1.15),
            major_segs=20, minor_segs=4, name="jacket-hem")

    # ---- cream V-neck insert (soft tapered panel under the lapels) -------------
    add_cloth(b, CREAM, "chest", Vector((0.0, -0.130, 1.372)), Vector((0.0, -0.247, 1.098)),
              0.108, thick=0.38, segs=14)

    # ---- deeper coral lapels framing the V, with a soft roll at the top --------
    for sign in (-1.0, 1.0):
        b.rounded_box(CORAL_DARK, "chest", (sign * 0.074, -0.196, 1.234), (0.074, 0.036, 0.300),
                      rot=(-0.40, sign * 0.40, sign * 0.29), bevel=0.019, segments=2, name="lapel")
        b.sphere(CORAL_LIGHT, "chest", (sign * 0.142, -0.140, 1.356), (0.042, 0.036, 0.050),
                 (0.0, sign * 0.35, sign * 0.40), segs=10, rings=6, name="lapel-fold")

    # ---- front placket + amber buttons below the V ------------------------------
    b.rounded_box(CORAL_DARK, "chest", (0.0, -0.238, 1.000), (0.026, 0.030, 0.190), rot=(-0.09, 0.0, 0.0),
                  bevel=0.010, segments=1, name="placket")
    for zz, yy in ((1.052, -0.260), (0.985, -0.256)):
        b.sphere(AMBER, "chest", (0.0, yy, zz), (0.022, 0.014, 0.022), (0.0, 0.0, 0.0), segs=8, rings=5, name="button")

    # ---- cream inner collar at the neck ------------------------------------------
    b.torus(CREAM, "chest", (0.0, 0.004, 1.392), major=0.150, minor=0.032, scale=(1.0, 0.95, 0.88),
            major_segs=18, minor_segs=4, name="shirt-collar")

    # ---- teal neckerchief: wrap, knot, two short tails ---------------------------
    b.torus(TEAL, "chest", (0.0, 0.0, 1.368), major=0.178, minor=0.052, rot=(0.10, 0.0, 0.0),
            scale=(1.0, 0.93, 1.12), major_segs=22, minor_segs=6, name="scarf-wrap")
    b.torus(TEAL_LIGHT, "chest", (-0.006, -0.010, 1.400), major=0.160, minor=0.026, rot=(0.06, 0.04, 0.0),
            scale=(1.0, 0.92, 1.0), major_segs=16, minor_segs=4, name="scarf-fold")
    b.sphere(TEAL, "chest", (-0.082, -0.176, 1.330), (0.058, 0.052, 0.054), (0.0, 0.0, -0.35), segs=12, rings=7, name="scarf-knot")
    b.sphere(TEAL_LIGHT, "chest", (-0.104, -0.190, 1.346), (0.030, 0.032, 0.028), (0.0, 0.0, -0.35), segs=10, rings=6, name="scarf-knot-fold")
    add_cloth(b, TEAL_LIGHT, "chest", Vector((-0.096, -0.192, 1.318)), Vector((-0.150, -0.252, 1.092)),
              0.054, thick=0.32, segs=11)
    add_cloth(b, TEAL, "chest", Vector((-0.052, -0.198, 1.318)), Vector((-0.028, -0.258, 1.128)),
              0.045, thick=0.32, segs=10)

    # ---- neck ---------------------------------------------------------------------
    b.cylinder(SKIN, "neck", (0.0, 0.012, 1.360), radius=0.094, height=0.180, segs=14, name="neck")


def build_arms(b):
    for sign in (-1.0, 1.0):
        side = "R" if sign > 0 else "L"
        # shoulder puff
        b.sphere(CORAL, f"arm{side}", (sign * 0.284, 0.0, 1.326), (0.118, 0.112, 0.106),
                 (0.0, -sign * 0.18, 0.0), segs=12, rings=8, name="shoulder")
        # upper sleeve
        b.lathe([(0.100, -0.200), (0.114, -0.150), (0.120, -0.040), (0.118, 0.060), (0.106, 0.140), (0.062, 0.200)],
                CORAL, f"arm{side}", loc=(sign * 0.352, 0.0, 1.188), rot=(0.0, -sign * 0.10, 0.0),
                scale=(1.0, 0.97, 1.0), segs=14, name="sleeve-upper")
        # forearm sleeve
        b.lathe([(0.088, -0.160), (0.098, -0.120), (0.103, -0.030), (0.101, 0.060), (0.088, 0.150), (0.052, 0.195)],
                CORAL, f"forearm{side}", loc=(sign * 0.398, 0.0, 0.945), rot=(0.0, -sign * 0.05, 0.0),
                scale=(1.0, 0.97, 1.0), segs=14, name="sleeve-fore")
        # cream turn-up cuff
        b.torus(CREAM_DARK, f"forearm{side}", (sign * 0.404, 0.0, 0.826), major=0.093, minor=0.030,
                rot=(0.0, -sign * 0.05, 0.0), scale=(1.0, 1.0, 1.22), major_segs=14, minor_segs=4, name="cuff")
        # mitten hand + thumb
        b.sphere(SKIN, f"hand{side}", (sign * 0.408, -0.004, 0.736), (0.098, 0.090, 0.108),
                 (0.0, -sign * 0.06, 0.0), segs=12, rings=8, name="hand")
        b.sphere(SKIN, f"hand{side}", (sign * 0.348, -0.046, 0.760), (0.034, 0.038, 0.054),
                 (0.22, 0.0, sign * 0.30), segs=8, rings=5, name="thumb")


def build_head(b, surf):
    b.lathe(HEAD_PROFILE, SKIN, "head", loc=HC, scale=(1.0, HEAD_YSCALE, 1.0), segs=28, name="head")
    for sign in (-1.0, 1.0):
        b.sphere(SKIN, "head", (sign * 0.424, 0.012, 1.648), (0.058, 0.078, 0.090),
                 (0.0, 0.0, sign * 0.25), segs=10, rings=7, name="ear")
        b.sphere(EAR_IN, "head", (sign * 0.449, -0.008, 1.650), (0.028, 0.046, 0.056),
                 (0.0, 0.0, sign * 0.35), segs=8, rings=5, name="ear-inner")
    add_face(b, surf)


def build_pack(b):
    # ---- round canvas rucksack ---------------------------------------------------
    b.rounded_box(CANVAS, "backpack", (0.0, 0.345, 1.135), (0.500, 0.320, 0.530), bevel=0.145, segments=4, name="pack-body")
    # padded top flap wrapping over the top / upper back
    b.sphere(CANVAS_LIGHT, "backpack", (0.0, 0.405, 1.330), (0.258, 0.162, 0.116), segs=12, rings=8, name="pack-flap-top")
    b.rounded_box(CANVAS_LIGHT, "backpack", (0.0, 0.510, 1.288), (0.430, 0.064, 0.255), rot=(-0.06, 0.0, 0.0),
                  bevel=0.032, segments=3, name="pack-flap")
    # leather closure strap + amber buckle
    b.rounded_box(STRAP, "backpack", (0.0, 0.548, 1.214), (0.058, 0.028, 0.150), rot=(-0.06, 0.0, 0.0),
                  bevel=0.012, segments=1, name="pack-clasp")
    b.rounded_box(AMBER, "backpack", (0.0, 0.566, 1.176), (0.078, 0.022, 0.056), rot=(-0.06, 0.0, 0.0),
                  bevel=0.011, segments=1, name="pack-buckle")
    b.rounded_box(STRAP_DARK, "backpack", (0.0, 0.579, 1.176), (0.036, 0.018, 0.034), rot=(-0.06, 0.0, 0.0),
                  bevel=0.008, segments=1, name="pack-buckle-hole")

    # ---- gold star-and-sprout emblem on the flap ----------------------------------
    star_loc = Vector((0.0, 0.553, 1.318))
    sdir = Vector((0.0, 1.0, 0.0))
    sup = Vector((0.0, 0.0, 1.0))
    sright = sup.cross(sdir)
    add_star(b, AMBER_DARK, "backpack", star_loc, normal=sdir, radius=0.078, inner=0.46, depth=0.022)
    add_star(b, AMBER_LIGHT, "backpack", star_loc + sdir * 0.010, normal=sdir, radius=0.060, inner=0.46, depth=0.020)
    for lx, ang in ((-0.026, -0.60), (0.026, 0.60)):
        b.sphere(LEAF, "backpack", star_loc + sright * lx + sup * 0.074 + sdir * 0.006, (0.016, 0.010, 0.030),
                 (0.0, ang, 0.0), segs=8, rings=5, name="badge-leaf")
    b.sphere(LEAF_LIGHT, "backpack", star_loc + sup * 0.088 + sdir * 0.008, (0.012, 0.009, 0.022),
             (0.0, 0.0, 0.0), segs=8, rings=5, name="badge-leaf-mid")

    # ---- side pockets -------------------------------------------------------------
    for sign in (-1.0, 1.0):
        b.sphere(CANVAS_DARK, "backpack", (sign * 0.252, 0.352, 1.012), (0.058, 0.106, 0.136),
                 (0.0, 0.0, sign * 0.07), segs=12, rings=6, name="pack-pocket")
        b.sphere(CANVAS_LIGHT, "backpack", (sign * 0.260, 0.352, 1.100), (0.058, 0.110, 0.046),
                 (0.0, 0.0, sign * 0.07), segs=12, rings=5, name="pack-pocket-flap")

    # ---- cream bedroll strapped across the top ------------------------------------
    roll_c = Vector((0.0, 0.366, 1.492))
    b.cylinder(ROLL, "backpack", roll_c, radius=0.112, height=0.600, rot=(0.0, math.pi / 2, 0.0), segs=20, name="bedroll")
    for sign in (-1.0, 1.0):
        b.sphere(ROLL, "backpack", (sign * 0.296, roll_c.y, roll_c.z), (0.048, 0.112, 0.112), segs=10, rings=6, name="bedroll-end")
        b.torus(ROLL_DARK, "backpack", (sign * 0.342, roll_c.y, roll_c.z), major=0.058, minor=0.016, rot=(0.0, math.pi / 2, 0.0),
                major_segs=12, minor_segs=4, name="bedroll-spiral")
        b.sphere(ROLL_DARK, "backpack", (sign * 0.340, roll_c.y, roll_c.z), (0.014, 0.029, 0.029), segs=8, rings=5, name="bedroll-spiral-core")
    # leather straps around the roll + down onto the flap
    for sign in (-1.0, 1.0):
        b.torus(STRAP, "backpack", (sign * 0.178, roll_c.y, roll_c.z), major=0.118, minor=0.016, rot=(0.0, math.pi / 2, 0.0),
                major_segs=12, minor_segs=4, name="roll-strap")
        b.rounded_box(STRAP, "backpack", (sign * 0.178, 0.486, 1.420), (0.040, 0.022, 0.170), rot=(-0.10, 0.0, 0.0),
                      bevel=0.010, segments=1, name="roll-strap-down")
        b.rounded_box(AMBER, "backpack", (sign * 0.178, 0.500, 1.366), (0.056, 0.020, 0.042), rot=(-0.10, 0.0, 0.0),
                      bevel=0.009, segments=1, name="roll-buckle")

    # ---- shoulder straps arcing over the shoulders into chest and pack ------------
    for sign in (-1.0, 1.0):
        b.torus(STRAP, "backpack", (sign * 0.195, 0.055, 1.268), major=0.137, minor=0.027, rot=(0.0, math.pi / 2, 0.0),
                arc=(0.55 * math.pi, 1.60 * math.pi), major_segs=18, minor_segs=5, name="shoulder-strap")


# --------------------------------------------------------------------------
# Debug renders (front / back / side / face) for visual iteration.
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
    shot("face", (0.72, -2.45, 1.78), (0.0, 0.0, 1.735), 70)

    # restore the kit's studio camera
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
    build_pack(b)


def main():
    b = CharacterBuilder(NAME, target_height=2.30, seed=7)
    b.add_base_bones(
        hip_z=0.86, shoulder_z=1.32, shoulder_x=0.335, elbow_z=1.02, hand_z=0.76,
        head_z=1.36, hat_z=HAT_BASE, hip_x=0.158, knee_z=0.50, ankle_z=0.20,
        pack_y=0.34, pack_z=1.10, pack_top_z=1.42, arm_out=0.07,
    )
    b.set_style(idle_bob=1.0, walk_bob=0.95, walk_arm=0.95, walk_leg=0.95)
    build_all(b)

    info = b.finish(export=True, preview=True, source=True)
    print("EXPLORER INFO", info, flush=True)
    if DEBUG_VIEWS:
        render_debug_views(b, NAME)


if __name__ == "__main__":
    main()
