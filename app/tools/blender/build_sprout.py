"""Build "sprout" (星芽小岛灵) - the seed-spirit explorer of Xingya Island.

Art direction: docs/prompts/探索者角色原画_四方案.md, plan C.
Run with:

  "D:\\Program Files\\Blender\\blender.exe" -b --factory-startup --python app/tools/blender/build_sprout.py

Outputs (all through character_kit):
  app/public/models/characters/sprout.glb
  app/public/characters/sprout.png
  app/tools/blender/source/sprout.blend
  app/tools/blender/preview_debug/sprout_{front,back,side,back34}.png

Set XINGYA_DEBUG_VIEWS=0 to skip the extra turnaround renders.
Set XINGYA_TRI_STATS=1 to print per-part triangle counts before export.
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from character_kit import CharacterBuilder, TAU  # noqa: E402


# ---------------------------------------------------------------------------
# Small mesh helpers (local to this builder; no changes to character_kit)
# ---------------------------------------------------------------------------

def _bez(p0, p1, p2, t):
    u = 1.0 - t
    return Vector((u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
                   u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
                   u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2]))


def _bez_d(p0, p1, p2, t):
    return Vector((2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]),
                   2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]),
                   2 * (1 - t) * (p1[2] - p0[2]) + 2 * t * (p2[2] - p1[2])))


_BLADE_PROFILE = (
    (0.0, 1.0), (-0.62, 0.70), (-1.0, 0.0), (-0.62, -0.70),
    (0.0, -1.0), (0.62, -0.70), (1.0, 0.0), (0.62, 0.70),
)


def blade(b, color, bone, base, tip, side, width, thickness, bend=(0.0, 0.0, 0.0),
          *, segs=7, twist=0.0, name=None, profile=None):
    """Solid, plump leaf/petal blade along a quadratic Bezier.

    ``width`` is the full width, ``thickness`` the full thickness; both taper to
    a point at the tip so petals and leaves read as soft 3D shapes, never cards.
    """

    p0, p2 = Vector(base), Vector(tip)
    p1 = (p0 + p2) * 0.5 + Vector(bend)
    side_v = Vector(side).normalized()
    prof = profile or _BLADE_PROFILE
    rings = []
    for i in range(segs + 1):
        tt = 0.015 + 0.97 * i / segs
        c = _bez(p0, p1, p2, tt)
        tan = _bez_d(p0, p1, p2, tt).normalized()
        s = side_v - tan * side_v.dot(tan)
        if s.length < 1e-5:
            s = tan.orthogonal()
        s.normalize()
        if twist:
            n0 = tan.cross(s).normalized()
            ang = twist * tt
            s = (s * math.cos(ang) + n0 * math.sin(ang)).normalized()
        n = tan.cross(s).normalized()
        full_w = width * (math.sin(math.pi * (tt ** 0.80)) ** 0.82)
        full_w = max(full_w, 0.003)
        full_t = thickness * (0.55 + 0.45 * math.sin(math.pi * tt))
        ring = []
        for ux, un in prof:
            ring.append(c + s * (full_w * 0.5 * ux) + n * (full_t * 0.5 * un))
        rings.append(ring)
    bm = bmesh.new()
    vr = [[bm.verts.new(v) for v in ring] for ring in rings]
    m = len(prof)
    for i in range(segs):
        for j in range(m):
            j2 = (j + 1) % m
            bm.faces.new((vr[i][j], vr[i][j2], vr[i + 1][j2], vr[i + 1][j]))
    cb = bm.verts.new(p0)
    ct = bm.verts.new(p2)
    for j in range(m):
        j2 = (j + 1) % m
        bm.faces.new((cb, vr[0][j2], vr[0][j]))
        bm.faces.new((ct, vr[-1][j], vr[-1][j2]))
    return b._new_part(bm, color, bone, name or f"{bone}_blade_{b._part_index}")


def star(b, color, bone, loc, radius, *, inner=0.46, depth=0.03, rot=(0.0, 0.0, 0.0),
         points=5, name=None):
    """Star prism lying in the local XZ plane, front facing -Y."""

    bm = bmesh.new()
    n = points * 2
    front, back = [], []
    for i in range(n):
        ang = math.pi / 2 + i * math.pi / points
        r = radius if i % 2 == 0 else radius * inner
        x, z = r * math.cos(ang), r * math.sin(ang)
        front.append(bm.verts.new((x, -depth * 0.5, z)))
        back.append(bm.verts.new((x, depth * 0.5, z)))
    cf = bm.verts.new((0.0, -depth * 0.5 - radius * 0.14, 0.0))
    cb = bm.verts.new((0.0, depth * 0.5, 0.0))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((cf, front[i], front[j]))
        bm.faces.new((cb, back[j], back[i]))
        bm.faces.new((front[i], back[i], back[j], front[j]))
    b._apply(bm, loc, (1.0, 1.0, 1.0), rot)
    return b._new_part(bm, color, bone, name or f"{bone}_star_{b._part_index}", smooth=False)


def smile_arc(b, color, bone, cx, cz, y, radius, half_angle, minor, *, tilt=0.0, name=None):
    """Capped torus arc forming a gentle U smile in the XZ plane, facing -Y."""

    return b.torus(color, bone, (cx, y, cz), major=radius, minor=minor,
                   rot=(math.pi / 2 + tilt, 0.0, 0.0),
                   arc=(1.5 * math.pi - half_angle, 1.5 * math.pi + half_angle),
                   major_segs=14, minor_segs=5, name=name)


def gem_parts(b, bone, loc, rx, ry, top, bottom, *, rot=(0.0, 0.0, 0.0), segs=6,
              upper="#F4CE7C", lower="#E5A840", name="gem"):
    """Two-tone faceted crystal: upper crown (lighter) + lower pavilion (deeper)."""

    R = Euler(rot, "XYZ").to_matrix()
    L = Vector(loc)

    def ring(radius_x, radius_y, z):
        return [L + R @ Vector((radius_x * math.cos(TAU * j / segs), radius_y * math.sin(TAU * j / segs), z))
                for j in range(segs)]

    apex_t = L + R @ Vector((0.0, 0.0, top))
    apex_b = L + R @ Vector((0.0, 0.0, -bottom))
    r_hi = ring(rx * 0.76, ry * 0.76, top * 0.34)
    r_mid = ring(rx, ry, 0.0)
    r_lo = ring(rx * 0.60, ry * 0.60, -bottom * 0.34)

    bm = bmesh.new()
    vt = bm.verts.new(apex_t)
    vh = [bm.verts.new(p) for p in r_hi]
    vm = [bm.verts.new(p) for p in r_mid]
    for j in range(segs):
        j2 = (j + 1) % segs
        bm.faces.new((vt, vh[j], vh[j2]))
        bm.faces.new((vh[j], vm[j], vm[j2], vh[j2]))
    b._new_part(bm, upper, bone, f"{name}_crown", smooth=False)

    bm = bmesh.new()
    vb = bm.verts.new(apex_b)
    vm = [bm.verts.new(p) for p in r_mid]
    vl = [bm.verts.new(p) for p in r_lo]
    for j in range(segs):
        j2 = (j + 1) % segs
        bm.faces.new((vm[j], vl[j], vl[j2], vm[j2]))
        bm.faces.new((vl[j], vb, vl[j2]))
    b._new_part(bm, lower, bone, f"{name}_pavilion", smooth=False)

    # Tiny white glint on the upper-left facet.
    b.sphere("#FFF6DC", bone, tuple(L + R @ Vector((-0.036, -0.082, 0.092))),
             (0.018, 0.014, 0.036), rot=(0.0, 0.0, -0.25), segs=10, rings=7,
             name=f"{name}_glint")


def render_debug_views(b, out_dir: Path):
    """Turnaround renders for art review (not shipped in the app)."""

    out_dir.mkdir(parents=True, exist_ok=True)
    scene = b.scene
    cam = scene.camera
    if cam is None:
        return
    scene.render.resolution_x = 640
    scene.render.resolution_y = 800
    views = {
        "front": (0.0, -5.3, 1.62),
        "back": (0.0, 5.3, 1.62),
        "side": (5.3, 0.0, 1.62),
        "back34": (2.2, 4.85, 1.95),
    }
    for name, loc in views.items():
        cam.location = Vector(loc)
        scene.render.filepath = str(out_dir / f"{b.id}_{name}.png")
        bpy.ops.render.render(write_still=True)
        print("DEBUG", scene.render.filepath, flush=True)


# ---------------------------------------------------------------------------
# Palette (Xingya brand macarons)
# ---------------------------------------------------------------------------

SKIN = "#F3D7B4"
SKIN_GREEN = "#D9E3BD"
SKIN_SHADE = "#EBD0AC"
MUZZLE_LIGHT = "#F8EACF"
GLOVE = "#FAF2DF"
BLUSH = "#F4A68D"
FRECKLE = "#AAC48D"

GREEN = "#6BAE77"
GREEN_LIGHT = "#8CC58A"
GREEN_PALE = "#A7D49B"
TEAL_GREEN = "#57A69B"
DEEP_GREEN = "#3F8C7C"

CORAL = "#E8795A"
CORAL_LIGHT = "#ED8465"
CORAL_DARK = "#D2664B"

TEAL = "#2D746D"
TEAL_LIGHT = "#57A69B"
TEAL_MID = "#3E847C"

SHORTS = "#2F5D66"
SHORTS_LIGHT = "#3A6C74"
LEGGING = "#336069"
BOOT = "#7A5238"
BOOT_LIGHT = "#8F603F"
SOLE = "#5A3D2B"
BOOT_CUFF = "#B58552"
WRAP = "#EFE1BF"

POD = "#B57D50"
POD_LIGHT = "#C69064"
POD_DARK = "#94623E"
ROLL = "#F3E6C9"
ROLL_SHADE = "#DECBA4"

GOLD = "#E8B04B"
GOLD_LIGHT = "#F3CE7A"
GOLD_PALE = "#FFF2C2"

EYE_DARK = "#4A3222"
IRIS = "#EFA83E"
IRIS_LIGHT = "#F8C962"
PUPIL = "#35210F"
WHITE = "#FFFDF8"
MOUTH = "#8A4A3A"


# Head surface helper: the head is a lathe (radius profile around Z) scaled 0.93 in Y.
HEAD_Z0, HEAD_Z1, HEAD_R, HEAD_YS = 0.96, 1.99, 0.565, 0.93


def head_r(z):
    u = min(0.999, max(0.001, (z - HEAD_Z0) / (HEAD_Z1 - HEAD_Z0)))
    return HEAD_R * (math.sin(math.pi * u) ** 0.55)


def face_y(x, z, lift=0.0):
    r = head_r(z)
    k = max(0.0, 1.0 - (x / r) ** 2)
    return -HEAD_YS * r * math.sqrt(k) - lift


def build():
    b = CharacterBuilder("sprout", target_height=2.30)

    # ----- rig -----------------------------------------------------------
    # Joints follow the geometry below (design height ~2.60 incl. sprout leaves).
    b.add_base_bones(
        hip_z=0.52, shoulder_z=0.96, shoulder_x=0.28, elbow_z=0.80, hand_z=0.64,
        head_z=1.10, hat_z=1.98, hip_x=0.155, knee_z=0.31, ankle_z=0.13,
        pack_y=0.46, pack_z=0.80, pack_top_z=1.10, arm_out=0.075,
    )
    b.add_bone("sprout", "head", (0.0, 0.02, 1.95), (0.0, 0.02, 2.55))
    b.add_bone("capeL", "chest", (-0.20, 0.09, 0.99), (-0.46, 0.17, 0.72))
    b.add_bone("capeR", "chest", (0.20, 0.09, 0.99), (0.46, 0.17, 0.72))

    b.set_style(cape=0.8, sprout=0.85, idle_bob=0.85, walk_bob=0.9, walk_arm=0.9, walk_leg=0.9)

    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        _leg(b, sign, sfx)
    _torso(b)
    _arms(b)
    _scarf(b)
    _cape(b)
    _head(b)
    _ears(b)
    _crown(b)
    _pack(b)

    if os.environ.get("XINGYA_TRI_STATS", "") not in ("", "0"):
        stats = sorted(((sum(len(p.vertices) - 2 for p in o.data.polygons), o.name) for o in b.parts),
                       reverse=True)
        for tris, nm in stats:
            print("PART", tris, nm, flush=True)

    b.finish(export=True, preview=True, source=True)
    if os.environ.get("XINGYA_DEBUG_VIEWS", "1") not in ("0", ""):
        render_debug_views(b, HERE / "preview_debug")
    return b


# ---------------------------------------------------------------------------
# Legs / leaf-hem shorts / wrapped boots
# ---------------------------------------------------------------------------

def _leg(b, sign, sfx):
    a = 0.09 * sign  # slight toe-out
    cx, cy = 0.155 * sign, 0.0

    def yaw(x, y, z):
        dx, dy = x - cx, y - cy
        return (cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a), z)

    # Round little leather boots.
    b.sphere(BOOT, f"foot{sfx}", yaw(cx, -0.045, 0.108), (0.140, 0.196, 0.108),
             rot=(0, 0, a), segs=16, rings=10)
    b.sphere(BOOT_LIGHT, f"foot{sfx}", yaw(cx, -0.172, 0.100), (0.120, 0.096, 0.090),
             rot=(0, 0, a), segs=14, rings=8)
    b.sphere(SOLE, f"foot{sfx}", yaw(cx, -0.058, 0.035), (0.146, 0.204, 0.038),
             rot=(0, 0, a), segs=16, rings=7)
    b.torus(BOOT_CUFF, f"foot{sfx}", (cx, 0.0, 0.184), major=0.104, minor=0.030,
            major_segs=14, minor_segs=5)

    # Deep-teal leggings with cream explorer wraps.
    b.sphere(LEGGING, f"shin{sfx}", (cx, 0.0, 0.292), (0.100, 0.101, 0.135), segs=14, rings=9)
    b.torus(WRAP, f"shin{sfx}", (cx, 0.0, 0.318), major=0.100, minor=0.017, rot=(0.10, 0, 0),
            major_segs=12, minor_segs=4)
    b.torus(WRAP, f"shin{sfx}", (cx, 0.0, 0.262), major=0.096, minor=0.017, rot=(-0.10, 0, 0),
            major_segs=12, minor_segs=4)

    # Deep-teal shorts legs (leaf hem is added in _torso with the shorts).
    b.sphere(SHORTS_LIGHT, "hips", (0.142 * sign, -0.004, 0.452), (0.136, 0.142, 0.112),
             segs=14, rings=9)


def _torso(b):
    # Seed-shaped cream-apricot body under the short petal cape.
    torso_profile = [
        (0.130, 0.000), (0.230, 0.045), (0.285, 0.140), (0.295, 0.260),
        (0.265, 0.380), (0.200, 0.470), (0.130, 0.520), (0.070, 0.540),
    ]
    b.lathe(torso_profile, SKIN, "chest", loc=(0.0, 0.0, 0.500), scale=(1.0, 0.82, 1.0),
            segs=28, name="torso")
    # Pale green seed-belly patch.
    b.sphere(SKIN_GREEN, "chest", (0.0, -0.190, 0.742), (0.188, 0.076, 0.210), segs=16, rings=10)

    # Deep-teal shorts body + rolled legs.
    b.sphere(SHORTS, "hips", (0.0, 0.0, 0.528), (0.262, 0.203, 0.135), segs=18, rings=10)

    # Little leaf-shaped hem flaps on the shorts (two per side).
    for sign in (-1.0, 1.0):
        blade(b, TEAL_MID, "hips", (0.238 * sign, -0.050, 0.512), (0.322 * sign, -0.080, 0.380),
              side=(0.12, 1.0, 0.18), width=0.135, thickness=0.046, bend=(0.022 * sign, -0.012, 0.010),
              segs=5, name=f"short_leaf_front_{'L' if sign < 0 else 'R'}")
        blade(b, TEAL, "hips", (0.222 * sign, 0.095, 0.508), (0.302 * sign, 0.150, 0.392),
              side=(0.15, 1.0, 0.15), width=0.125, thickness=0.044, bend=(0.020 * sign, 0.012, 0.010),
              segs=5, name=f"short_leaf_back_{'L' if sign < 0 else 'R'}")


# ---------------------------------------------------------------------------
# Arms / light gloves
# ---------------------------------------------------------------------------

def _arms(b):
    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        b.sphere(SKIN, f"arm{sfx}", (0.302 * sign, 0.0, 0.928), (0.104, 0.106, 0.110),
                 segs=14, rings=9)
        b.sphere(SKIN, f"arm{sfx}", (0.322 * sign, 0.0, 0.868), (0.086, 0.090, 0.118),
                 rot=(0.0, -0.10 * sign, 0.0), segs=14, rings=9)
        b.sphere(SKIN_SHADE, f"forearm{sfx}", (0.350 * sign, -0.014, 0.748), (0.079, 0.083, 0.106),
                 rot=(0.08, -0.05 * sign, 0.0), segs=14, rings=9)
        # Teal leaf cuff + cream mitten glove with a thumb.
        b.torus(TEAL_LIGHT, f"forearm{sfx}", (0.356 * sign, -0.020, 0.686), major=0.074, minor=0.025,
                rot=(0.08, -0.05 * sign, 0.0), major_segs=12, minor_segs=5)
        b.sphere(GLOVE, f"hand{sfx}", (0.358 * sign, -0.028, 0.612), (0.088, 0.093, 0.096),
                 segs=16, rings=10)
        b.sphere(GLOVE, f"hand{sfx}", (0.300 * sign, -0.076, 0.630), (0.038, 0.046, 0.052),
                 rot=(0.0, 0.0, 0.4 * sign), segs=10, rings=7)


# ---------------------------------------------------------------------------
# Leaf scarf / collar
# ---------------------------------------------------------------------------

def _scarf(b):
    # Teal scarf winding tucked under the head.
    b.torus(TEAL, "chest", (0.0, -0.004, 0.993), major=0.204, minor=0.060,
            scale=(1.0, 0.93, 0.86), rot=(0.05, 0.0, 0.0), major_segs=22, minor_segs=6,
            name="scarf_wrap")
    b.torus(TEAL_LIGHT, "chest", (0.0, -0.010, 0.958), major=0.214, minor=0.044,
            scale=(1.0, 0.93, 0.82), rot=(0.07, 0.0, 0.0), major_segs=20, minor_segs=5,
            name="scarf_wrap_lower")

    # Three teal leaf tips hanging over the chest (a leaf cravat).
    blade(b, TEAL_MID, "chest", (-0.060, -0.170, 0.985), (-0.122, -0.292, 0.842),
          side=(1.0, 0.08, 0.0), width=0.104, thickness=0.044, bend=(-0.012, -0.042, 0.0),
          segs=6, name="cravat_L")
    blade(b, TEAL, "chest", (0.060, -0.170, 0.985), (0.112, -0.296, 0.826),
          side=(1.0, 0.08, 0.0), width=0.106, thickness=0.044, bend=(0.012, -0.042, 0.0),
          segs=6, name="cravat_R")
    blade(b, TEAL_LIGHT, "chest", (0.0, -0.186, 0.992), (0.012, -0.312, 0.800),
          side=(1.0, 0.05, 0.0), width=0.112, thickness=0.046, bend=(0.0, -0.048, 0.006),
          segs=6, name="cravat_C")

    # Small collar leaves resting on the shoulders over the petal cape.
    for sign in (-1.0, 1.0):
        blade(b, TEAL_MID, "chest", (0.150 * sign, -0.030, 1.002), (0.366 * sign, -0.082, 0.922),
              side=(0.12, 0.92, 0.36), width=0.132, thickness=0.050, bend=(0.022 * sign, -0.030, 0.034),
              segs=5, name=f"collar_leaf_{'L' if sign < 0 else 'R'}")


# ---------------------------------------------------------------------------
# Coral petal cape
# ---------------------------------------------------------------------------

def _cape(b):
    # Back skirt: a longer under-petal peeks below the pack, a shorter top petal
    # sits over it. Both ride the chest so they stay put while the side petals sway.
    blade(b, CORAL_DARK, "chest", (0.0, 0.140, 0.990), (0.0, 0.250, 0.512),
          side=(1.0, 0.0, 0.0), width=0.168, thickness=0.056, bend=(0.0, 0.088, -0.012),
          segs=8, name="cape_back_under")
    blade(b, CORAL, "chest", (0.0, 0.156, 1.004), (0.0, 0.288, 0.688),
          side=(1.0, 0.0, 0.0), width=0.228, thickness=0.062, bend=(0.0, 0.108, 0.024),
          segs=8, name="cape_back_top")

    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        bone = f"cape{sfx}"
        # Under-layer side petal (deeper coral), reaching lower and wider.
        blade(b, CORAL_DARK, bone, (0.200 * sign, 0.120, 0.990), (0.572 * sign, 0.192, 0.616),
              side=(0.60, 0.0, -0.80), width=0.168, thickness=0.056,
              bend=(0.020 * sign, 0.050, 0.020), segs=8, name=f"cape_side_under_{sfx}")
        # Top-layer side petal framing the pack.
        blade(b, CORAL_LIGHT, bone, (0.150 * sign, 0.145, 1.004), (0.532 * sign, 0.236, 0.746),
              side=(0.55, 0.0, -0.80), width=0.204, thickness=0.060,
              bend=(0.022 * sign, 0.052, 0.030), segs=8, name=f"cape_side_top_{sfx}")
        # Front shoulder petal framing the chest (the 3/4 camera sees the right one).
        blade(b, CORAL, bone, (0.150 * sign, -0.075, 0.995), (0.442 * sign, -0.150, 0.742),
              side=(0.68, 0.0, -0.73), width=0.174, thickness=0.058,
              bend=(0.026 * sign, -0.046, 0.022), segs=7, name=f"cape_front_{sfx}")


# ---------------------------------------------------------------------------
# Seed head & face
# ---------------------------------------------------------------------------

def _head(b):
    # Big seed-shaped head: widest at cheek height, narrowing softly to the crown.
    zs = (0.962, 0.995, 1.030, 1.090, 1.170, 1.270, 1.370, 1.470, 1.570, 1.670,
          1.760, 1.840, 1.910, 1.960, 1.988)
    profile = [(0.040 if z < 0.97 else head_r(z), z) for z in zs]
    b.lathe(profile, SKIN, "head", scale=(1.0, HEAD_YS, 1.0), segs=32, name="head")

    # Pale green "seed coat" on the back / crown of the head (hidden from the
    # front, gives the back view a soft green tint and blends into the leaves).
    b.sphere(SKIN_GREEN, "head", (0.0, 0.110, 1.460), (0.552, 0.500, 0.450), segs=20, rings=12,
             name="head_green_back")

    # Big round amber-gold eyes, outlined in warm brown, no whites or lashes.
    for sign in (-1.0, 1.0):
        c, s = math.cos(0.42 * sign), math.sin(0.42 * sign)
        cx, cy, cz = 0.224 * sign, -0.458, 1.452

        def place(color, lx, ly, lz, sx, sy, sz, segs, rings, tag):
            b.sphere(color, "head",
                     (cx + lx * c - ly * s, cy + lx * s + ly * c, cz + lz),
                     (sx, sy, sz), rot=(0.0, 0.0, 0.42 * sign), segs=segs, rings=rings,
                     name=f"eye_{tag}_{'L' if sign < 0 else 'R'}")

        place(EYE_DARK, 0.0, 0.0, 0.0, 0.138, 0.060, 0.166, 16, 10, "rim")
        place(IRIS, 0.0, -0.022, 0.0, 0.120, 0.052, 0.146, 14, 9, "iris")
        place(IRIS_LIGHT, 0.0, -0.034, -0.062, 0.084, 0.042, 0.070, 12, 7, "glow")
        place(PUPIL, 0.0, -0.044, 0.006, 0.072, 0.044, 0.100, 12, 8, "pupil")
        place(WHITE, 0.044, -0.072, 0.058, 0.036, 0.024, 0.042, 10, 7, "spark_big")
        place(WHITE, -0.042, -0.068, -0.056, 0.018, 0.015, 0.021, 8, 6, "spark_small")

        # Soft peach blush + three pale-green seed freckles per cheek.
        b.sphere(BLUSH, "head", (0.356 * sign, face_y(0.356, 1.283) - 0.012, 1.283),
                 (0.080, 0.030, 0.044), rot=(0.0, 0.0, 0.68 * sign), segs=12, rings=8)
        for k, (fx, fz, fs) in enumerate(((0.262, 1.374, 0.017), (0.316, 1.356, 0.019), (0.286, 1.318, 0.015))):
            rr = head_r(fz)
            b.sphere(FRECKLE, "head", (fx * sign, face_y(fx, fz) - 0.006, fz),
                     (fs, fs * 0.62, fs * 0.86), rot=(0.0, 0.0, 0.70 * sign), segs=8, rings=6,
                     name=f"freckle_{'L' if sign < 0 else 'R'}_{k}")

    # Small, gentle closed smile; no nose on the seed face.
    smile_arc(b, MOUTH, "head", 0.0, 1.300, -0.478, 0.072, 1.0, 0.011,
              tilt=0.20, name="smile")


# ---------------------------------------------------------------------------
# Leaf ears
# ---------------------------------------------------------------------------

def _ears(b):
    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        # Main leaf ear sweeping outwards, flat face turned front/back.
        blade(b, GREEN, "head", (0.490 * sign, 0.020, 1.420), (0.812 * sign, 0.058, 1.632),
              side=(0.02, 0.25, 1.0), width=0.212, thickness=0.078,
              bend=(0.020 * sign, -0.030, 0.092), segs=6, name=f"ear_leaf_{sfx}")
        # Smaller upper leaflet.
        blade(b, GREEN_LIGHT, "head", (0.500 * sign, 0.040, 1.500), (0.752 * sign, 0.090, 1.800),
              side=(0.02, 0.25, 1.0), width=0.150, thickness=0.064,
              bend=(0.020 * sign, 0.0, 0.060), segs=5, name=f"ear_leaflet_{sfx}")
        # Lighter inner leaf layer on the front face.
        blade(b, GREEN_PALE, "head", (0.526 * sign, -0.026, 1.438), (0.796 * sign, 0.028, 1.616),
              side=(0.02, 0.25, 1.0), width=0.122, thickness=0.040,
              bend=(0.014 * sign, -0.022, 0.078), segs=5, name=f"ear_leaf_inner_{sfx}")


# ---------------------------------------------------------------------------
# Star-sprout crown with gold diamond crystal
# ---------------------------------------------------------------------------

def _crown(b):
    bone = "sprout"
    # (color, base, tip, side, width, thickness, bend, segs, twist)
    leaves = [
        # Big outer pair opening like a calyx.
        (GREEN, (-0.055, 0.030, 1.962), (-0.640, 0.100, 2.190), (0.05, 0.95, 0.28), 0.176, 0.060,
         (-0.040, 0.020, 0.160), 8, 0.15),
        (GREEN_LIGHT, (0.055, 0.030, 1.962), (0.615, 0.110, 2.175), (0.05, 0.95, 0.28), 0.172, 0.060,
         (0.040, 0.020, 0.150), 8, -0.15),
        # Tall back-left leaf (deeper sea green for depth).
        (TEAL_GREEN, (-0.030, 0.100, 1.958), (-0.165, 0.250, 2.530), (0.95, -0.15, 0.15), 0.142, 0.058,
         (-0.100, 0.060, 0.060), 8, 0.20),
        # Tallest front-right leaf, curling right.
        (GREEN_LIGHT, (0.030, -0.010, 1.972), (0.245, -0.040, 2.595), (0.95, 0.25, 0.0), 0.130, 0.054,
         (0.110, 0.0, 0.030), 8, -0.12),
        # Tall front-left leaf.
        (GREEN, (-0.030, -0.020, 1.972), (-0.225, -0.060, 2.490), (0.95, -0.25, 0.0), 0.122, 0.052,
         (-0.090, 0.0, 0.030), 7, 0.10),
        # Low front-left leaf curling forwards.
        (GREEN_PALE, (-0.040, -0.050, 1.960), (-0.372, -0.150, 2.075), (0.25, 0.93, 0.26), 0.122, 0.050,
         (-0.020, -0.050, 0.070), 6, 0.12),
        # Low back-left leaf.
        (DEEP_GREEN, (-0.040, 0.120, 1.952), (-0.360, 0.360, 2.140), (0.30, 0.90, 0.30), 0.136, 0.054,
         (-0.040, 0.030, 0.100), 7, -0.10),
        # Small inner shoot behind the crystal.
        (GREEN_PALE, (0.000, 0.050, 2.030), (-0.080, 0.200, 2.360), (0.95, 0.0, 0.15), 0.096, 0.044,
         (-0.050, 0.050, 0.030), 6, 0.0),
    ]
    for i, (color, base, tip, side, width, thick, bend, segs, twist) in enumerate(leaves):
        blade(b, color, bone, base, tip, side, width, thick, bend=bend, segs=segs, twist=twist,
              name=f"sprout_leaf_{i}")

    # Warm gold diamond crystal nested in the heart of the leaves.
    gem_parts(b, bone, (0.0, 0.000, 2.282), 0.090, 0.078, 0.176, 0.160,
              rot=(0.04, 0.16, 0.12), segs=6, upper=GOLD_LIGHT, lower=GOLD, name="crystal")

    # Two tiny sparkle stars drifting beside the crystal.
    star(b, GOLD_PALE, bone, (-0.222, -0.070, 2.455), 0.046, inner=0.30, depth=0.014,
         rot=(0.0, 0.25, 0.1), points=4, name="sparkle_L")
    star(b, GOLD_LIGHT, bone, (0.258, -0.035, 2.372), 0.032, inner=0.30, depth=0.012,
         rot=(0.0, -0.2, -0.15), points=4, name="sparkle_R")


# ---------------------------------------------------------------------------
# Seed-pod backpack with bedroll + little sprout
# ---------------------------------------------------------------------------

def _pack(b):
    # Pod body.
    b.sphere(POD, "backpack", (0.0, 0.460, 0.800), (0.200, 0.155, 0.220), segs=20, rings=12,
             name="pod")
    # Teal band around the pod.
    b.torus(TEAL_MID, "backpack", (0.0, 0.460, 0.772), major=0.184, minor=0.026,
            scale=(1.0, 0.78, 1.0), major_segs=20, minor_segs=5, name="pod_band")
    # Teal calyx at the base of the pod + two little sepals.
    b.sphere(TEAL, "backpack", (0.0, 0.460, 0.612), (0.168, 0.132, 0.070), segs=16, rings=9,
             name="pod_calyx")
    for sign in (-1.0, 1.0):
        blade(b, TEAL_MID, "backpack", (0.085 * sign, 0.520, 0.632), (0.292 * sign, 0.560, 0.560),
              side=(-0.35, 0.25, 0.90), width=0.118, thickness=0.044,
              bend=(0.020 * sign, 0.020, 0.008), segs=5, name=f"pod_sepal_{'L' if sign < 0 else 'R'}")
    # Gold seed-clasp on the pod's back.
    b.sphere(GOLD, "backpack", (0.0, 0.610, 0.860), (0.038, 0.022, 0.038), segs=12, rings=8,
             name="pod_clasp")
    b.sphere(GOLD_PALE, "backpack", (-0.012, 0.630, 0.872), (0.014, 0.010, 0.014), segs=8, rings=6)

    # Rolled beige bedroll peeking out of the pod.
    b.cylinder(ROLL, "backpack", (0.0, 0.470, 1.072), radius=0.070, height=0.42,
               rot=(0.0, math.pi / 2, 0.0), segs=18, name="bedroll")
    for sign in (-1.0, 1.0):
        b.torus(ROLL_SHADE, "backpack", (0.212 * sign, 0.470, 1.072), major=0.068, minor=0.018,
                rot=(0.0, math.pi / 2, 0.0), major_segs=14, minor_segs=5)
        b.sphere("#C9B183", "backpack", (0.218 * sign, 0.470, 1.072), (0.010, 0.022, 0.022),
                 segs=8, rings=6)
        b.torus(TEAL_MID, "backpack", (0.115 * sign, 0.470, 1.072), major=0.074, minor=0.015,
                rot=(0.0, math.pi / 2, 0.0), major_segs=12, minor_segs=5)

    # A little star-sprout peeking out of the pack.
    blade(b, GREEN, "backpack", (0.060, 0.500, 1.070), (0.222, 0.565, 1.225),
          side=(0.70, 0.0, -0.70), width=0.112, thickness=0.040, bend=(0.030, 0.020, 0.030),
          segs=6, name="pack_sprout_R")
    blade(b, GREEN_LIGHT, "backpack", (-0.050, 0.500, 1.070), (-0.168, 0.552, 1.212),
          side=(0.70, 0.0, 0.70), width=0.094, thickness=0.038, bend=(-0.022, 0.020, 0.020),
          segs=5, name="pack_sprout_L")


if __name__ == "__main__":
    build()
