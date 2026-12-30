"""Build "fox" (小狐狸) - the animal-explorer captain of Xingya Island.

Art direction: docs/prompts/探索者角色原画_四方案.md, plan B.
Run with:

  "D:\\Program Files\\Blender\\blender.exe" -b --factory-startup --python app/tools/blender/build_fox.py

Outputs (all through character_kit):
  app/public/models/characters/fox.glb
  app/public/characters/fox.png
  app/tools/blender/source/fox.blend
  app/tools/blender/preview_debug/fox_{front,back,side,back34}.png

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
    """Solid, slightly plump leaf/petal blade along a quadratic Bezier.

    ``width`` is the full width, ``thickness`` the full thickness; both taper to
    a point at the tip so leaves never read as paper planes.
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


def sweep(b, color, bone, p0, p1, p2, radius_fn, *, t0=0.0, t1=1.0, inflate=0.0,
          sides=14, steps=9, name=None):
    """Round tube swept along a Bezier (used for the big fox tail)."""

    rings = []
    for i in range(steps + 1):
        t = t0 + (t1 - t0) * i / steps
        c = _bez(p0, p1, p2, t)
        tan = _bez_d(p0, p1, p2, t).normalized()
        ref = Vector((0.0, 0.0, 1.0))
        if abs(tan.dot(ref)) > 0.92:
            ref = Vector((0.0, 1.0, 0.0))
        n1 = tan.cross(ref).normalized()
        n2 = tan.cross(n1).normalized()
        r = radius_fn(t) + inflate
        rings.append([c + n1 * (r * math.cos(TAU * j / sides)) + n2 * (r * math.sin(TAU * j / sides))
                      for j in range(sides)])
    bm = bmesh.new()
    vr = [[bm.verts.new(v) for v in ring] for ring in rings]
    for i in range(steps):
        for j in range(sides):
            j2 = (j + 1) % sides
            bm.faces.new((vr[i][j], vr[i][j2], vr[i + 1][j2], vr[i + 1][j]))
    cs = bm.verts.new(_bez(p0, p1, p2, t0))
    ce = bm.verts.new(_bez(p0, p1, p2, t1))
    for j in range(sides):
        j2 = (j + 1) % sides
        bm.faces.new((cs, vr[0][j2], vr[0][j]))
        bm.faces.new((ce, vr[-1][j], vr[-1][j2]))
    return b._new_part(bm, color, bone, name or f"{bone}_sweep_{b._part_index}")


def star(b, color, bone, loc, radius, *, inner=0.46, depth=0.03, rot=(0.0, 0.0, 0.0),
         points=5, name=None):
    """Five-point star prism lying in the local XZ plane, front facing -Y."""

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
    """Capped torus arc forming a little U smile in the XZ plane, facing -Y."""

    return b.torus(color, bone, (cx, y, cz), major=radius, minor=minor,
                   rot=(math.pi / 2 + tilt, 0.0, 0.0),
                   arc=(1.5 * math.pi - half_angle, 1.5 * math.pi + half_angle),
                   major_segs=12, minor_segs=5, name=name)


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

FUR = "#EE8A58"
FUR_LIGHT = "#F49B6C"
FUR_DARK = "#DB7850"
CREAM = "#F6E4C4"
CREAM_LIGHT = "#FAF2DF"
MUZZLE = "#F8EACF"
PINK = "#F1B29C"
JACKET = "#DE6C55"
JACKET_LIGHT = "#EC8768"
JACKET_DARK = "#C45743"
TEAL = "#2D746D"
TEAL_LIGHT = "#57A69B"
SHORTS = "#2F5D66"
SHORTS_LIGHT = "#396C74"
STRAW = "#CE9A49"
STRAW_LIGHT = "#D9AA59"
STRAW_DARK = "#AA7A34"
GOLD = "#EAB64F"
GOLD_DARK = "#AE782C"
BOOT = "#7A5238"
BOOT_LIGHT = "#8F603F"
SOLE = "#5A3D2B"
TAN = "#C99B66"
TAN_LIGHT = "#DDB47F"
TAN_DARK = "#A97A4C"
LEATHER = "#9A6A40"
BLANKET = "#EFE1BF"
BLANKET_SHADE = "#DDC89E"
EYE_DARK = "#33200F"
IRIS = "#E9A23F"
IRIS_LIGHT = "#F7C45F"
PUPIL = "#2B1A11"
WHITE = "#FFFDF8"
BLUSH = "#F2A188"
BROW = "#C4714C"
MOUTH = "#4A2A1E"
NOSE = "#3A2418"


def build():
    b = CharacterBuilder("fox", target_height=2.30)

    # ----- rig -----------------------------------------------------------
    # Joint positions follow the geometry authored below (design height ~2.45).
    b.add_base_bones(
        hip_z=0.66, shoulder_z=1.18, shoulder_x=0.31, elbow_z=0.98, hand_z=0.76,
        head_z=1.34, hat_z=2.04, hip_x=0.16, knee_z=0.40, ankle_z=0.17,
        pack_y=0.40, pack_z=1.01, pack_top_z=1.35, arm_out=0.07,
    )
    b.add_bone("earL", "head", (-0.36, 0.028, 1.985), (-0.525, 0.028, 2.42))
    b.add_bone("earR", "head", (0.36, 0.028, 1.985), (0.525, 0.028, 2.42))

    # Tail spine: a fat "comma" that tucks under the pack and sweeps up to the
    # character's right so both the 3/4 front and the straight back show the tip.
    TAIL_P0 = (0.02, 0.20, 0.64)
    TAIL_P1 = (0.30, 0.74, 0.38)
    TAIL_P2 = (0.62, 0.40, 1.03)
    TAIL_MID = _bez(TAIL_P0, TAIL_P1, TAIL_P2, 0.50)
    b.add_bone("tail1", "hips", TAIL_P0, tuple(TAIL_MID))
    b.add_bone("tail2", "tail1", tuple(TAIL_MID), TAIL_P2)

    b.set_style(tail=0.85, ears=0.9, idle_bob=0.9, walk_bob=0.9, walk_arm=0.95, walk_leg=0.95)

    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        _leg(b, sign, sfx)
    _torso(b)
    _arms(b)
    _scarf(b)
    _head(b)
    _ears(b)
    _hat(b)
    _backpack(b)
    _tail(b, TAIL_P0, TAIL_P1, TAIL_P2)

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
# Legs / boots
# ---------------------------------------------------------------------------

def _leg(b, sign, sfx):
    a = 0.11 * sign  # slight toe-out
    cx, cy = 0.16 * sign, 0.0

    def yaw(x, y, z):
        dx, dy = x - cx, y - cy
        return (cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a), z)

    # Round short boots.
    b.sphere(BOOT, f"foot{sfx}", yaw(cx, -0.055, 0.122), (0.152, 0.225, 0.122),
             rot=(0, 0, a), segs=16, rings=10)
    b.sphere(BOOT_LIGHT, f"foot{sfx}", yaw(cx, -0.205, 0.112), (0.132, 0.108, 0.100),
             rot=(0, 0, a), segs=14, rings=8)
    b.sphere(SOLE, f"foot{sfx}", yaw(cx, -0.072, 0.040), (0.158, 0.232, 0.044),
             rot=(0, 0, a), segs=16, rings=7)
    b.torus(BOOT_LIGHT, f"foot{sfx}", (cx, 0.0, 0.212), major=0.114, minor=0.034,
            major_segs=14, minor_segs=5)

    # Cream socks with an amber band, orange fox thighs above.
    b.sphere(CREAM, f"shin{sfx}", (cx, 0.0, 0.282), (0.101, 0.101, 0.118), segs=14, rings=9)
    b.torus("#EAB34F", f"shin{sfx}", (cx, 0.0, 0.318), major=0.098, minor=0.016,
            major_segs=12, minor_segs=5)
    b.sphere(FUR, f"leg{sfx}", (cx, 0.0, 0.405), (0.113, 0.114, 0.150), segs=14, rings=9)

    # Deep-teal shorts legs with a soft rolled hem.
    b.sphere(SHORTS_LIGHT, "hips", (0.150 * sign, -0.004, 0.528), (0.156, 0.162, 0.122),
             segs=16, rings=9)
    b.torus(SHORTS, "hips", (0.150 * sign, -0.004, 0.466), major=0.126, minor=0.030,
            major_segs=14, minor_segs=5)


# ---------------------------------------------------------------------------
# Torso / jacket
# ---------------------------------------------------------------------------

def _torso(b):
    # Deep-teal shorts body under the cropped jacket.
    b.sphere(SHORTS, "hips", (0.0, 0.0, 0.635), (0.296, 0.226, 0.158), segs=20, rings=12)

    # Cropped coral explorer jacket: a soft pear that narrows into the scarf.
    jacket_profile = [
        (0.200, 0.000), (0.262, 0.048), (0.300, 0.140), (0.311, 0.250),
        (0.300, 0.350), (0.266, 0.440), (0.212, 0.520), (0.150, 0.570), (0.090, 0.592),
    ]
    b.lathe(jacket_profile, JACKET, "chest", loc=(0.0, 0.0, 0.672), scale=(1.0, 0.79, 1.0),
            segs=30, name="jacket")
    # Ribbed hem.
    b.torus(JACKET_DARK, "spine", (0.0, 0.0, 0.700), major=0.252, minor=0.034,
            scale=(1.0, 0.79, 1.0), major_segs=22, minor_segs=5)

    # Cream inner shirt / bib visible through the open jacket.
    b.sphere(CREAM_LIGHT, "chest", (0.0, -0.186, 1.030), (0.150, 0.078, 0.250), segs=16, rings=10)

    # Coral lapels framing the cream V.
    for sign in (-1.0, 1.0):
        b.sphere(JACKET_LIGHT, "chest", (0.108 * sign, -0.212, 1.045),
                 (0.047, 0.040, 0.188), rot=(-0.30, 0.36 * sign, 0.0), segs=12, rings=8)

    # Cream chest fluff peeking above the bib, under the scarf knot.
    b.sphere(CREAM_LIGHT, "chest", (0.0, -0.248, 1.190), (0.082, 0.062, 0.078), segs=14, rings=9)
    b.sphere(CREAM_LIGHT, "chest", (-0.068, -0.238, 1.196), (0.056, 0.052, 0.070),
             rot=(0.0, 0.0, -0.25), segs=12, rings=8)
    b.sphere(CREAM_LIGHT, "chest", (0.068, -0.238, 1.196), (0.056, 0.052, 0.070),
             rot=(0.0, 0.0, 0.25), segs=12, rings=8)


def _arms(b):
    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        # Coral sleeves: shoulder cap, upper arm, forearm.
        b.sphere(JACKET, f"arm{sfx}", (0.326 * sign, 0.0, 1.128), (0.126, 0.126, 0.126),
                 segs=16, rings=9)
        b.sphere(JACKET, f"arm{sfx}", (0.352 * sign, 0.0, 1.070), (0.106, 0.111, 0.142),
                 rot=(0.0, -0.10 * sign, 0.0), segs=14, rings=9)
        b.sphere(JACKET, f"forearm{sfx}", (0.384 * sign, -0.014, 0.905), (0.096, 0.101, 0.126),
                 rot=(0.10, -0.06 * sign, 0.0), segs=14, rings=9)
        # Rolled cream cuff.
        b.torus(CREAM_LIGHT, f"forearm{sfx}", (0.388 * sign, -0.022, 0.838), major=0.083, minor=0.030,
                rot=(0.10, -0.06 * sign, 0.0), major_segs=14, minor_segs=5)
        # Rounded fox paw + thumb + cream toe beans.
        b.sphere(FUR, f"hand{sfx}", (0.392 * sign, -0.032, 0.762), (0.100, 0.104, 0.105),
                 segs=16, rings=10)
        b.sphere(FUR, f"hand{sfx}", (0.326 * sign, -0.086, 0.782), (0.044, 0.052, 0.058),
                 rot=(0.0, 0.0, 0.4 * sign), segs=12, rings=8)
        for k, dx in enumerate((-0.048, 0.0, 0.048)):
            b.sphere(CREAM_LIGHT, f"hand{sfx}", (0.392 * sign + dx, -0.100, 0.704),
                     (0.029, 0.030, 0.031), segs=8, rings=6, name=f"toe_{sfx}_{k}")


# ---------------------------------------------------------------------------
# Scarf
# ---------------------------------------------------------------------------

def _scarf(b):
    # Short orange neck hidden inside the scarf.
    b.cylinder(FUR, "neck", (0.0, 0.0, 1.300), radius=0.155, height=0.17, segs=16)

    # Two soft windings: deeper teal above, brighter teal below.
    b.torus(TEAL, "chest", (0.0, -0.004, 1.302), major=0.202, minor=0.062,
            scale=(1.0, 0.94, 0.92), rot=(0.06, 0.0, 0.0), major_segs=24, minor_segs=6)
    b.torus(TEAL_LIGHT, "chest", (0.0, -0.012, 1.255), major=0.216, minor=0.054,
            scale=(1.0, 0.94, 0.90), rot=(0.08, 0.0, 0.0), major_segs=22, minor_segs=6)

    # Knot slightly to the camera side so the 3/4 view reads it clearly.
    b.sphere(TEAL, "chest", (0.082, -0.238, 1.250), (0.078, 0.062, 0.068),
             rot=(0.0, 0.0, 0.3), segs=14, rings=9)
    b.sphere(TEAL_LIGHT, "chest", (0.070, -0.268, 1.268), (0.050, 0.036, 0.040),
             rot=(0.0, 0.0, 0.3), segs=12, rings=8)

    # Two short hanging scarf tails on the chest.
    blade(b, TEAL, "chest", (0.112, -0.258, 1.238), (0.168, -0.292, 1.052),
          side=(1.0, 0.0, 0.12), width=0.125, thickness=0.046, bend=(0.020, -0.030, 0.0),
          segs=6, name="scarf_tail_a")
    blade(b, TEAL_LIGHT, "chest", (0.060, -0.268, 1.232), (0.040, -0.300, 1.078),
          side=(1.0, 0.0, 0.10), width=0.108, thickness=0.042, bend=(0.0, -0.026, 0.0),
          segs=6, name="scarf_tail_b")


# ---------------------------------------------------------------------------
# Head & face
# ---------------------------------------------------------------------------

def _head(b):
    # Big, soft fox head.
    b.sphere(FUR, "head", (0.0, 0.0, 1.680), (0.470, 0.430, 0.410), segs=28, rings=18, name="head")

    # Cream lower cheeks flanking the muzzle.
    for sign in (-1.0, 1.0):
        b.sphere(CREAM, "head", (0.245 * sign, -0.272, 1.600), (0.178, 0.136, 0.132),
                 rot=(0.0, 0.0, 0.30 * sign), segs=14, rings=9)
        # Fluffy cheek tufts sweeping outwards (thick blades, not flat cards).
        blade(b, CREAM, "head", (0.380 * sign, -0.150, 1.575), (0.622 * sign, -0.040, 1.520),
              side=(0.0, 0.25, 1.0), width=0.172, thickness=0.112, bend=(0.0, -0.022, 0.026),
              segs=6, name=f"cheek_tuft_{'L' if sign < 0 else 'R'}")
        # Smaller upper tuft for a fluffier silhouette.
        blade(b, FUR_LIGHT, "head", (0.405 * sign, -0.105, 1.680), (0.585 * sign, 0.000, 1.712),
              side=(0.0, 0.30, 1.0), width=0.118, thickness=0.100, bend=(0.0, 0.0, 0.018),
              segs=5, name=f"cheek_fluff_{'L' if sign < 0 else 'R'}")

    # Cream muzzle.
    b.sphere(MUZZLE, "head", (0.0, -0.380, 1.566), (0.202, 0.150, 0.123), segs=18, rings=11,
             name="muzzle")

    # Button nose: a main bean plus a smaller lower lobe, with a glint.
    b.sphere(NOSE, "head", (0.0, -0.532, 1.616), (0.066, 0.048, 0.046), segs=14, rings=9, name="nose")
    b.sphere(NOSE, "head", (0.0, -0.524, 1.593), (0.036, 0.040, 0.030), segs=10, rings=7)
    b.sphere(WHITE, "head", (-0.021, -0.574, 1.633), (0.017, 0.012, 0.010), segs=8, rings=6)

    # Philtrum + two gentle cat-smile arcs (omega-shaped mouth).
    b.sphere(MOUTH, "head", (0.0, -0.516, 1.534), (0.0085, 0.013, 0.036), segs=8, rings=6)
    for sign in (-1.0, 1.0):
        smile_arc(b, MOUTH, "head", 0.046 * sign, 1.530, -0.506, 0.056, 0.95, 0.0105,
                  tilt=0.30, name=f"smile_{'L' if sign < 0 else 'R'}")

    # Big amber eyes.
    for sign in (-1.0, 1.0):
        c, s = math.cos(0.40 * sign), math.sin(0.40 * sign)
        cx, cy, cz = 0.190 * sign, -0.382, 1.695

        def place(color, lx, ly, lz, sx, sy, sz, segs, rings, tag):
            b.sphere(color, "head",
                     (cx + lx * c - ly * s, cy + lx * s + ly * c, cz + lz),
                     (sx, sy, sz), rot=(0.0, 0.0, 0.40 * sign), segs=segs, rings=rings,
                     name=f"eye_{tag}_{'L' if sign < 0 else 'R'}")

        place(EYE_DARK, 0.0, 0.0, 0.0, 0.112, 0.060, 0.135, 16, 10, "rim")
        place(IRIS, 0.0, -0.020, 0.0, 0.094, 0.050, 0.115, 14, 9, "iris")
        place(IRIS_LIGHT, 0.0, -0.030, -0.048, 0.072, 0.042, 0.064, 12, 7, "glow")
        place(PUPIL, 0.0, -0.040, 0.008, 0.058, 0.042, 0.080, 14, 8, "pupil")
        place(WHITE, 0.036, -0.066, 0.050, 0.030, 0.022, 0.036, 10, 7, "spark_big")
        place(WHITE, -0.034, -0.064, -0.046, 0.016, 0.014, 0.019, 8, 6, "spark_small")

        # Soft brow, outer end lifted a little for a friendly, curious look.
        b.sphere(BROW, "head", (0.196 * sign, -0.362, 1.862), (0.068, 0.030, 0.020),
                 rot=(0.0, -0.12 * sign, 0.42 * sign), segs=12, rings=8)
        # Warm blush on the cream cheek under the eye.
        b.sphere(BLUSH, "head", (0.318 * sign, -0.388, 1.578), (0.070, 0.027, 0.040),
                 rot=(0.0, 0.0, 0.34 * sign), segs=12, rings=8)

# ---------------------------------------------------------------------------
# Big fox ears poking through the straw hat
# ---------------------------------------------------------------------------

def _ears(b):
    for sign, sfx in ((-1.0, "L"), (1.0, "R")):
        bone = f"ear{sfx}"
        base = Vector((0.36 * sign, 0.028, 1.985))
        rot = (-0.06, 0.46 * sign, 0.0)
        R = Euler(rot, "XYZ").to_matrix()

        # Outer ear: plump rounded triangle, flattened front-to-back.
        b.lathe(
            [(0.165, 0.000), (0.170, 0.035), (0.155, 0.110), (0.130, 0.200),
             (0.095, 0.300), (0.058, 0.390), (0.025, 0.460), (0.003, 0.500)],
            FUR, bone, loc=tuple(base), rot=rot, scale=(1.0, 0.44, 1.0), segs=16,
            name=f"ear_outer_{sfx}",
        )
        # Darker tip.
        b.lathe(
            [(0.050, 0.395), (0.056, 0.420), (0.044, 0.455), (0.022, 0.482), (0.002, 0.506)],
            FUR_DARK, bone, loc=tuple(base), rot=rot, scale=(1.03, 0.455, 1.0),
            segs=12, name=f"ear_tip_{sfx}",
        )
        # Cream inner ear.
        b.lathe(
            [(0.012, 0.000), (0.085, 0.035), (0.105, 0.080), (0.090, 0.150),
             (0.062, 0.220), (0.030, 0.275), (0.003, 0.300)],
            MUZZLE, bone, loc=tuple(base + R @ Vector((0.0, -0.058, 0.075))), rot=rot,
            scale=(1.0, 0.40, 1.0), segs=14, name=f"ear_inner_{sfx}",
        )
        # Soft pink centre.
        b.lathe(
            [(0.008, 0.000), (0.052, 0.030), (0.065, 0.075), (0.050, 0.140),
             (0.022, 0.200), (0.002, 0.220)],
            PINK, bone, loc=tuple(base + R @ Vector((0.0, -0.086, 0.115))), rot=rot,
            scale=(1.0, 0.36, 1.0), segs=12, name=f"ear_pink_{sfx}",
        )


# ---------------------------------------------------------------------------
# Ear-hole straw hat with teal band and gold star
# ---------------------------------------------------------------------------

def _hat(b):
    hat_rot = (0.05, 0.0, 0.0)  # tipped back a hair so the eyes stay open
    hx, hy, hz = 0.0, 0.0, 2.02

    def H(p):
        return tuple(Vector((hx, hy, hz)) + Euler(hat_rot, "XYZ").to_matrix() @ Vector(p))

    # Crown.
    b.lathe(
        [(0.345, 0.000), (0.362, 0.050), (0.355, 0.120), (0.325, 0.200),
         (0.270, 0.265), (0.180, 0.305), (0.070, 0.322), (0.004, 0.324)],
        STRAW, "hat", loc=H((0.0, 0.015, 0.0)), rot=hat_rot, segs=28, name="hat_crown",
    )

    # Soft, slightly wavy brim.
    def wave(v, a):
        r = math.hypot(v.x, v.y)
        w = max(0.0, min(1.0, (r - 0.36) / 0.17))
        w = w * w * (3.0 - 2.0 * w)
        v.z += w * (0.028 * math.cos(3.0 * a + 0.6) + 0.008 * math.cos(5.0 * a + 1.0))
        k = 1.0 + w * 0.012 * math.cos(3.0 * a + 0.6)
        v.x *= k
        v.y *= k
        return v

    b.lathe(
        [(0.335, 0.075), (0.420, 0.050), (0.500, 0.022), (0.565, -0.020), (0.560, -0.050),
         (0.500, -0.030), (0.420, 0.000), (0.335, 0.038)],
        STRAW_LIGHT, "hat", loc=H((0.0, 0.015, -0.02)), rot=hat_rot, segs=32, deform=wave,
        name="hat_brim",
    )
    # Braided rope around the base of the crown.
    b.torus(STRAW_DARK, "hat", H((0.0, 0.015, 0.062)), major=0.360, minor=0.024,
            scale=(1.0, 1.0, 1.1), rot=hat_rot, major_segs=22, minor_segs=5, name="hat_rope")
    # Teal cloth band.
    b.torus(TEAL, "hat", H((0.0, 0.015, 0.112)), major=0.352, minor=0.038,
            scale=(1.0, 1.0, 1.12), rot=hat_rot, major_segs=24, minor_segs=6, name="hat_band")
    # Small gold star badge, front centre (double layer for a rim).
    star(b, GOLD_DARK, "hat", H((0.0, -0.398, 0.113)), 0.074, inner=0.47, depth=0.024,
         rot=hat_rot, name="hat_star_rim")
    star(b, GOLD, "hat", H((0.0, -0.410, 0.113)), 0.060, inner=0.47, depth=0.026,
         rot=hat_rot, name="hat_star")


# ---------------------------------------------------------------------------
# Round canvas backpack + bedroll
# ---------------------------------------------------------------------------

def _backpack(b):
    # Main round canvas pack.
    b.sphere(TAN, "backpack", (0.0, 0.400, 1.010), (0.260, 0.175, 0.255), segs=22, rings=12,
             name="pack_main")
    # Darker bottom band.
    b.sphere(TAN_DARK, "backpack", (0.0, 0.402, 0.852), (0.262, 0.179, 0.075), segs=16, rings=9)
    # Lighter top flap.
    b.sphere(TAN_LIGHT, "backpack", (0.0, 0.462, 1.100), (0.240, 0.120, 0.140), segs=18, rings=10)
    # Piping along the flap's lower edge (half-ring facing +Y).
    b.torus(TAN_DARK, "backpack", (0.0, 0.586, 1.098), major=0.232, minor=0.019,
            rot=(math.pi / 2, 0.0, 0.0), scale=(1.0, 0.62, 1.0),
            arc=(math.pi + 0.18, 2.0 * math.pi - 0.18), major_segs=22, minor_segs=5)
    # Leather closure strap + gold star clasp.
    b.rounded_box(LEATHER, "backpack", (0.0, 0.590, 1.062), (0.056, 0.032, 0.175),
                  rot=(-0.06, 0.0, 0.0), bevel=0.012, segments=2)
    star(b, GOLD_DARK, "backpack", (0.0, 0.612, 1.068), 0.050, inner=0.47, depth=0.020,
         rot=(0.0, 0.0, math.pi), name="pack_star_rim")
    star(b, GOLD, "backpack", (0.0, 0.620, 1.068), 0.040, inner=0.47, depth=0.022,
         rot=(0.0, 0.0, math.pi), name="pack_star")

    # Rolled beige bedroll across the top.
    b.cylinder(BLANKET, "backpack", (0.0, 0.455, 1.348), radius=0.084, height=0.53,
               rot=(0.0, math.pi / 2, 0.0), segs=18, name="bedroll")
    for sign in (-1.0, 1.0):
        # Rolled end: outer ring + inner spiral ring + centre dot.
        b.torus(BLANKET_SHADE, "backpack", (0.264 * sign, 0.455, 1.348), major=0.082, minor=0.021,
                rot=(0.0, math.pi / 2, 0.0), major_segs=14, minor_segs=5)
        b.torus("#E7D6B0", "backpack", (0.276 * sign, 0.455, 1.348), major=0.047, minor=0.013,
                rot=(0.0, math.pi / 2, 0.0), major_segs=12, minor_segs=5)
        b.sphere("#CBB486", "backpack", (0.282 * sign, 0.455, 1.348), (0.010, 0.022, 0.022),
                 segs=8, rings=6)
    # Leather straps around the bedroll.
    for sign in (-1.0, 1.0):
        b.torus(LEATHER, "backpack", (0.150 * sign, 0.455, 1.348), major=0.088, minor=0.018,
                rot=(0.0, math.pi / 2, 0.0), major_segs=14, minor_segs=5)

    # Shoulder straps hugging the torso.
    for sign in (-1.0, 1.0):
        b.torus(LEATHER, "backpack", (0.196 * sign, 0.090, 0.940), major=0.300, minor=0.027,
                rot=(0.0, math.pi / 2, 0.0), arc=(1.70, 4.45), major_segs=20, minor_segs=5,
                name=f"pack_strap_{'L' if sign < 0 else 'R'}")


# ---------------------------------------------------------------------------
# Big fluffy tail
# ---------------------------------------------------------------------------

def _tail(b, p0, p1, p2):
    def radius(t):
        return 0.070 * (1.0 - t) ** 0.55 + 0.176 * math.sin(math.pi * (t ** 0.72))

    # Root-to-middle on tail1; a small overlap keeps the joint gapless.
    sweep(b, FUR, "tail1", p0, p1, p2, radius, t0=0.0, t1=0.56, sides=14, steps=9,
          name="tail_base")
    sweep(b, FUR, "tail2", p0, p1, p2, radius, t0=0.49, t1=1.0, inflate=0.012, sides=14,
          steps=10, name="tail_upper")
    # Cream tip dipped over the end.
    sweep(b, MUZZLE, "tail2", p0, p1, p2, radius, t0=0.775, t1=1.0, inflate=0.024, sides=14,
          steps=7, name="tail_tip")


if __name__ == "__main__":
    build()
