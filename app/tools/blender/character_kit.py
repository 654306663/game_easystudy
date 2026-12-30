"""Shared builder for Xingya Island's Blender-authored explorer characters.

Design conventions
------------------
* Blender is Z-up; the character faces **-Y**.  After glTF's Y-up conversion
  this becomes the +Z forward direction used by the Three.js world.
* All character geometry is authored at roughly 2.3 units tall, then uniformly
  fitted to ``target_height`` with feet on z=0.  One Blender unit becomes one
  Three.js unit after export.
* Each primitive is rigidly weighted to one bone (weight 1.0).  The joined mesh
  becomes one vertex-coloured SkinnedMesh, exported as a GLB with two baked
  clips: ``Idle`` and ``Walk``.
* Vertex colours are written in linear-sRGB, matching Three.js vertex colours.
* The model uses one material (colors come from the "Col" attribute), so the
  GLB has one primitive and the web loader can map it to one toon material.

The scripts in this folder are the source of truth for the models in
``app/public/models/characters``.  Run them with:

  "D:\\Program Files\\Blender\\blender.exe" -b --factory-startup --python <script>
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Callable, Iterable

import bmesh
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector


TAU = math.tau
BLENDER_DIR = Path(__file__).resolve().parent
APP_DIR = BLENDER_DIR.parents[1]
MODELS_DIR = APP_DIR / "public" / "models" / "characters"
PREVIEW_DIR = APP_DIR / "public" / "characters"
SOURCE_DIR = BLENDER_DIR / "source"


# ---------------------------------------------------------------------------
# Colour helpers
# ---------------------------------------------------------------------------

def srgb_to_linear(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def hex_rgba(color: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    h = color.lstrip("#")
    if len(h) != 6:
        raise ValueError(f"Expected #RRGGBB, got {color!r}")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def tint(color: str, toward: str, amount: float) -> str:
    """Mix two sRGB hex colours (amount 0 -> color, 1 -> toward)."""
    a = [int(color.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4)]
    b = [int(toward.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4)]
    c = [round(x + (y - x) * amount) for x, y in zip(a, b)]
    return "#" + "".join(f"{max(0, min(255, v)):02x}" for v in c)


# ---------------------------------------------------------------------------
# Rig templates
# ---------------------------------------------------------------------------

def humanoid_bones(
    *,
    hip_z: float = 0.70,
    shoulder_z: float = 1.28,
    shoulder_x: float = 0.36,
    elbow_z: float = 1.04,
    hand_z: float = 0.74,
    head_z: float = 1.46,
    hat_z: float = 1.98,
    hip_x: float = 0.16,
    knee_z: float = 0.40,
    ankle_z: float = 0.13,
    pack_y: float = 0.27,
    pack_z: float = 1.08,
    pack_top_z: float = 1.48,
    arm_out: float = 0.04,
) -> dict[str, dict]:
    """Base 19-bone rig shared by every character.

    Extra character-specific bones (tail, ears, cape, scarf, sprout) are added
    on top of this dict.  Keep the base bone names exactly as listed here so
    the baked Idle/Walk clips work for every model.
    """

    b: dict[str, dict] = {
        "hips": {"parent": None, "head": (0, 0, hip_z), "tail": (0, 0, hip_z + 0.18)},
        "spine": {"parent": "hips", "head": (0, 0, hip_z + 0.12), "tail": (0, 0, hip_z + 0.36)},
        "chest": {"parent": "spine", "head": (0, 0, hip_z + 0.33), "tail": (0, 0, shoulder_z + 0.06)},
        "neck": {"parent": "chest", "head": (0, 0, shoulder_z + 0.02), "tail": (0, 0, head_z + 0.02)},
        "head": {"parent": "neck", "head": (0, 0, head_z), "tail": (0, 0, hat_z - 0.02)},
        "hat": {"parent": "head", "head": (0, 0, hat_z), "tail": (0, 0, hat_z + 0.22)},
        "backpack": {"parent": "chest", "head": (0, pack_y, pack_z), "tail": (0, pack_y, pack_top_z)},
    }
    for side, sign in (("L", -1), ("R", 1)):
        sx = sign * shoulder_x
        ex = sign * (shoulder_x + arm_out)
        b[f"arm{side}"] = {"parent": "chest", "head": (sx, 0, shoulder_z), "tail": (ex, 0, elbow_z)}
        b[f"forearm{side}"] = {"parent": f"arm{side}", "head": (ex, 0, elbow_z), "tail": (ex, 0, hand_z + 0.06)}
        b[f"hand{side}"] = {"parent": f"forearm{side}", "head": (ex, 0, hand_z + 0.06), "tail": (ex, 0, hand_z - 0.12)}
        b[f"leg{side}"] = {"parent": "hips", "head": (sign * hip_x, 0, hip_z), "tail": (sign * hip_x, 0, knee_z)}
        b[f"shin{side}"] = {"parent": f"leg{side}", "head": (sign * hip_x, 0, knee_z), "tail": (sign * hip_x, 0, ankle_z)}
        b[f"foot{side}"] = {"parent": f"shin{side}", "head": (sign * hip_x, 0, ankle_z), "tail": (sign * hip_x, -0.22, 0.06)}
    return b


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

class CharacterBuilder:
    def __init__(self, name: str, *, target_height: float = 2.30, seed: int = 1, preview_dir: Path | None = None):
        self.id = name
        self.name = name
        self.target_height = target_height
        self.preview_dir = preview_dir or PREVIEW_DIR
        self.parts: list[bpy.types.Object] = []
        self.bones: dict[str, dict] = {}
        self.arm: bpy.types.Object | None = None
        self.mesh_obj: bpy.types.Object | None = None
        self.material: bpy.types.Material | None = None
        self._part_index = 0
        self._fitted = False
        self.scale = 1.0
        self.min_z = 0.0
        self.triangles = 0
        self.vertices = 0
        self.style = {
            "tail": 0.0,
            "ears": 0.0,
            "cape": 0.0,
            "scarf": 0.0,
            "sprout": 0.0,
            "idle_bob": 1.0,
            "walk_bob": 1.0,
            "walk_arm": 1.0,
            "walk_leg": 1.0,
        }

        # Start from a clean scene.
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.scene = bpy.context.scene
        self.scene.render.fps = 30
        self.scene.frame_start = 0
        self.scene.frame_end = 120
        self._make_material()
        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        self.preview_dir.mkdir(parents=True, exist_ok=True)
        SOURCE_DIR.mkdir(parents=True, exist_ok=True)

    # -- setup -----------------------------------------------------------
    def _make_material(self) -> None:
        mat = bpy.data.materials.new("XingyaVertexColor")
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        bsdf = nodes.get("Principled BSDF")
        if bsdf is None:
            raise RuntimeError("Principled BSDF node missing in Blender defaults")
        attr = nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
        for key, value in (("Roughness", 0.88), ("Metallic", 0.0), ("Specular IOR Level", 0.28)):
            if key in bsdf.inputs:
                bsdf.inputs[key].default_value = value
        self.material = mat

    def add_base_bones(self, **kwargs) -> None:
        base = humanoid_bones(**kwargs)
        for name, spec in base.items():
            if name in self.bones:
                raise ValueError(f"Bone {name!r} already defined")
            self.bones[name] = spec

    def add_bone(self, name: str, parent: str, head: tuple[float, float, float], tail: tuple[float, float, float]) -> None:
        if name in self.bones:
            raise ValueError(f"Bone {name!r} already defined")
        self.bones[name] = {"parent": parent, "head": head, "tail": tail}

    def set_style(self, **kwargs) -> None:
        for key, value in kwargs.items():
            if key not in self.style:
                raise KeyError(f"Unknown animation style key {key!r}")
            self.style[key] = float(value)

    # -- low level mesh creation ----------------------------------------
    def _new_part(self, bm: bmesh.types.BMesh, color, bone: str, name: str, *, smooth: bool = True) -> bpy.types.Object:
        if bone not in self.bones:
            # Bones are usually declared after the mesh is built; store name
            # now and validate in finalize().
            pass
        bm.normal_update()
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        self.scene.collection.objects.link(obj)
        mesh.materials.append(self.material)
        rgba = color if isinstance(color, (tuple, list)) else hex_rgba(color)
        if len(rgba) == 3:
            rgba = (*rgba, 1.0)
        col = mesh.color_attributes.get("Col")
        if col is None:
            col = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        try:
            col.data.foreach_set("color", list(rgba) * len(col.data))
        except Exception:
            for datum in col.data:
                datum.color = rgba
        mesh.color_attributes.active_color = col
        if smooth:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        else:
            mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
        vg = obj.vertex_groups.new(name=bone)
        vg.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
        self.parts.append(obj)
        self._part_index += 1
        return obj

    @staticmethod
    def _apply(bm: bmesh.types.BMesh, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0)) -> None:
        m = (
            Matrix.Translation(Vector(loc))
            @ Euler(rot, "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((*scale, 1.0))
        )
        bmesh.ops.transform(bm, matrix=m, verts=list(bm.verts))

    # -- primitives ------------------------------------------------------
    def sphere(
        self,
        color,
        bone: str,
        loc=(0, 0, 0),
        scale=(1, 1, 1),
        rot=(0, 0, 0),
        *,
        segs: int = 20,
        rings: int = 12,
        name: str | None = None,
        smooth: bool = True,
    ) -> bpy.types.Object:
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=max(6, segs), v_segments=max(4, rings), radius=1.0)
        self._apply(bm, loc, scale, rot)
        return self._new_part(bm, color, bone, name or f"{bone}_sphere_{self._part_index}", smooth=smooth)

    def cone(
        self,
        color,
        bone: str,
        loc=(0, 0, 0),
        radius_bottom: float = 0.2,
        radius_top: float = 0.05,
        height: float = 0.4,
        rot=(0, 0, 0),
        scale=(1, 1, 1),
        *,
        segs: int = 20,
        name: str | None = None,
        smooth: bool = True,
    ) -> bpy.types.Object:
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=max(6, segs),
            radius1=radius_bottom,
            radius2=radius_top,
            depth=height,
        )
        self._apply(bm, loc, scale, rot)
        return self._new_part(bm, color, bone, name or f"{bone}_cone_{self._part_index}", smooth=smooth)

    def cylinder(
        self,
        color,
        bone: str,
        loc=(0, 0, 0),
        radius: float = 0.2,
        height: float = 0.4,
        rot=(0, 0, 0),
        scale=(1, 1, 1),
        *,
        segs: int = 22,
        name: str | None = None,
        smooth: bool = True,
    ) -> bpy.types.Object:
        return self.cone(
            color,
            bone,
            loc=loc,
            radius_bottom=radius,
            radius_top=radius,
            height=height,
            rot=rot,
            scale=scale,
            segs=segs,
            name=name,
            smooth=smooth,
        )

    def rounded_box(
        self,
        color,
        bone: str,
        loc=(0, 0, 0),
        size=(0.5, 0.3, 0.5),
        rot=(0, 0, 0),
        *,
        bevel: float = 0.08,
        segments: int = 3,
        name: str | None = None,
        smooth: bool = True,
    ) -> bpy.types.Object:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector(size), verts=list(bm.verts))
        if bevel > 0:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=min(bevel, min(size) * 0.45),
                offset_type="OFFSET",
                segments=segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        self._apply(bm, loc, (1, 1, 1), rot)
        return self._new_part(bm, color, bone, name or f"{bone}_box_{self._part_index}", smooth=smooth)

    def lathe(
        self,
        profile: Iterable[tuple[float, float]],
        color,
        bone: str,
        loc=(0, 0, 0),
        scale=(1, 1, 1),
        rot=(0, 0, 0),
        *,
        segs: int = 28,
        closed_profile: bool = False,
        deform: Callable[[Vector, float], Vector] | None = None,
        name: str | None = None,
        smooth: bool = True,
    ) -> bpy.types.Object:
        """Revolve a (radius, z) profile around local Z.

        Use non-uniform ``scale`` to make elliptical bodies; ``deform`` can
        bend or wave vertices (its second argument is the angle around Z).
        """

        pts = list(profile)
        if len(pts) < 2:
            raise ValueError("lathe needs at least two profile points")
        bm = bmesh.new()
        rings: list[list[bmesh.types.BMVert]] = []
        for r, z in pts:
            ring = []
            r = max(0.0008, r)
            for j in range(segs):
                a = TAU * j / segs
                v = Vector((r * math.cos(a), r * math.sin(a), z))
                if deform is not None:
                    v = deform(v, a)
                ring.append(bm.verts.new(v))
            rings.append(ring)
        count = len(rings)
        pairs = list(range(count - 1))
        if closed_profile:
            pairs.append(count - 1)
        for i in pairs:
            a = rings[i]
            b = rings[(i + 1) % count]
            for j in range(segs):
                j2 = (j + 1) % segs
                try:
                    bm.faces.new((a[j], a[j2], b[j2], b[j]))
                except ValueError:
                    pass
        self._apply(bm, loc, scale, rot)
        return self._new_part(bm, color, bone, name or f"{bone}_lathe_{self._part_index}", smooth=smooth)

    def torus(
        self,
        color,
        bone: str,
        loc=(0, 0, 0),
        major: float = 0.3,
        minor: float = 0.04,
        rot=(0, 0, 0),
        scale=(1, 1, 1),
        *,
        major_segs: int = 28,
        minor_segs: int = 10,
        arc: tuple[float, float] | None = None,
        name: str | None = None,
        smooth: bool = True,
    ) -> bpy.types.Object:
        """Torus (or capped arc of a torus) around the local Z axis."""

        bm = bmesh.new()
        partial = arc is not None
        if partial:
            a0, a1 = arc  # type: ignore[misc]
            n_major = max(2, int(round(major_segs * abs(a1 - a0) / TAU)) + 1)
            angs = [a0 + (a1 - a0) * i / (n_major - 1) for i in range(n_major)]
        else:
            n_major = major_segs
            angs = [TAU * i / n_major for i in range(n_major)]
        rings = []
        for ang in angs:
            ring = []
            for j in range(minor_segs):
                v = TAU * j / minor_segs
                rr = major + minor * math.cos(v)
                ring.append(bm.verts.new((rr * math.cos(ang), rr * math.sin(ang), minor * math.sin(v))))
            rings.append(ring)
        n_rings = len(rings)
        for i in range(n_rings if not partial else n_rings - 1):
            ra = rings[i]
            rb = rings[(i + 1) % n_rings]
            for j in range(minor_segs):
                j2 = (j + 1) % minor_segs
                try:
                    bm.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
                except ValueError:
                    pass
        if partial:
            for ring in (rings[0], rings[-1]):
                c = bm.verts.new(tuple(sum(v.co[i] for v in ring) / len(ring) for i in range(3)))
                for j in range(minor_segs):
                    try:
                        bm.faces.new((c, ring[j], ring[(j + 1) % minor_segs]))
                    except ValueError:
                        pass
        self._apply(bm, loc, scale, rot)
        return self._new_part(bm, color, bone, name or f"{bone}_torus_{self._part_index}", smooth=smooth)

    # -- finalize / rigs -------------------------------------------------
    def _join(self) -> bpy.types.Object:
        if not self.parts:
            raise RuntimeError("Nothing to join; build some geometry first")
        bpy.ops.object.select_all(action="DESELECT")
        for obj in self.parts:
            obj.select_set(True)
        active = self.parts[0]
        bpy.context.view_layer.objects.active = active
        bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = "Body"
        obj.data.name = f"{self.name}-body"
        return obj

    def finalize(self, *, height: float | None = None) -> bpy.types.Object:
        """Join parts, fit height, create armature and bind the skinned mesh."""

        if self._fitted:
            assert self.mesh_obj is not None
            return self.mesh_obj
        missing = [p.name for p in self.parts if not p.vertex_groups]
        if missing:
            raise RuntimeError(f"Parts without vertex groups: {missing[:3]}")
        obj = self._join()
        target = height or self.target_height
        zs = [v.co.z for v in obj.data.vertices]
        min_z, max_z = min(zs), max(zs)
        if max_z - min_z < 0.05:
            raise RuntimeError("Degenerate geometry bounds")
        scale = target / (max_z - min_z)
        for v in obj.data.vertices:
            v.co.x *= scale
            v.co.y *= scale
            v.co.z = (v.co.z - min_z) * scale
        obj.data.update()
        self.scale = scale
        self.min_z = min_z
        for spec in self.bones.values():
            spec["head"] = self._fit_point(spec["head"])
            spec["tail"] = self._fit_point(spec["tail"])
        self.mesh_obj = obj
        self._create_armature()
        self._fitted = True
        self.triangles = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        self.vertices = len(obj.data.vertices)
        return obj

    def _fit_point(self, p) -> tuple[float, float, float]:
        return (p[0] * self.scale, p[1] * self.scale, (p[2] - self.min_z) * self.scale)

    def _create_armature(self) -> None:
        arm_data = bpy.data.armatures.new(f"{self.name}-rig")
        arm = bpy.data.objects.new(f"{self.name}-rig", arm_data)
        self.scene.collection.objects.link(arm)
        bpy.context.view_layer.objects.active = arm
        arm.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        ebs = arm_data.edit_bones
        # Create in parent order so children can parent to existing bones.
        for name, spec in self.bones.items():
            eb = ebs.new(name)
            eb.head = Vector(spec["head"])
            eb.tail = Vector(spec["tail"])
        for name, spec in self.bones.items():
            parent = spec.get("parent")
            if parent:
                ebs[name].parent = ebs[parent]
                ebs[name].use_connect = False
        bpy.ops.object.mode_set(mode="OBJECT")
        arm.show_in_front = True
        arm_data.display_type = "OCTAHEDRAL"
        self.arm = arm
        # Bind joined mesh.
        assert self.mesh_obj is not None
        self.mesh_obj.parent = arm
        mod = self.mesh_obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm
        mod.use_vertex_groups = True
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
        # Validate that every vertex group maps to a bone.
        known = set(self.bones)
        for vg in self.mesh_obj.vertex_groups:
            if vg.name not in known:
                raise RuntimeError(f"Vertex group {vg.name!r} has no matching bone")

    # -- animation -------------------------------------------------------
    @staticmethod
    def _reset_pose(arm: bpy.types.Object) -> None:
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)

    def _pose_writer(self, arm: bpy.types.Object):
        rest = {b.name: b.matrix_local.to_quaternion() for b in arm.data.bones}
        inv = {k: q.inverted() for k, q in rest.items()}

        def apply(rotations: dict[str, tuple[float, float, float]], locations: dict[str, tuple[float, float, float]] | None = None):
            for name, (rx, ry, rz) in rotations.items():
                if name not in arm.pose.bones:
                    continue
                q_arm = (
                    Quaternion((0, 0, 1), rz)
                    @ Quaternion((1, 0, 0), rx)
                    @ Quaternion((0, 1, 0), ry)
                )
                pb = arm.pose.bones[name]
                pb.rotation_mode = "QUATERNION"
                pb.rotation_quaternion = inv[name] @ q_arm @ rest[name]
            for name, (dx, dy, dz) in (locations or {}).items():
                if name not in arm.pose.bones:
                    continue
                arm.pose.bones[name].location = inv[name] @ Vector((dx, dy, dz))

        return apply

    def _motion(self, kind: str, f: int) -> tuple[dict[str, tuple[float, float, float]], dict[str, tuple[float, float, float]]]:
        """Return armature-space rotations and locations for one frame."""

        st = self.style
        sgn = 1.0 if kind == "Walk" else 0.0
        w = TAU * f / 120.0
        p = TAU * f / 24.0
        idle = 1.0 - sgn
        r: dict[str, tuple[float, float, float]] = {}
        loc: dict[str, tuple[float, float, float]] = {}

        # ----- core body -------------------------------------------------
        bob_idle = 0.011 * math.sin(2 * w + 0.25) * st["idle_bob"]
        bob_walk = (0.020 + 0.024 * abs(math.sin(p))) * st["walk_bob"]
        loc["hips"] = (
            sgn * 0.016 * math.sin(p),
            sgn * 0.010 * math.sin(p + 0.4),
            idle * bob_idle + sgn * bob_walk,
        )
        r["hips"] = (
            idle * 0.006 * math.sin(w + 0.2) + sgn * 0.025,
            idle * 0.014 * math.sin(w) + sgn * 0.055 * math.sin(p),
            idle * 0.024 * math.sin(w + 0.35) + sgn * 0.085 * math.sin(p),
        )
        r["spine"] = (
            idle * (0.010 + 0.010 * math.sin(2 * w + 0.2)) + sgn * (0.060 + 0.016 * math.sin(2 * p + 0.3)),
            idle * 0.006 * math.sin(w + 0.4) + sgn * 0.018 * math.sin(p),
            idle * 0.020 * math.sin(w + 0.6) - sgn * 0.070 * math.sin(p),
        )
        r["chest"] = (
            idle * (0.012 * math.sin(2 * w + 0.1)) + sgn * (0.026 + 0.010 * math.sin(2 * p)),
            idle * 0.008 * math.sin(w + 0.8) + sgn * -0.014 * math.sin(p),
            idle * 0.016 * math.sin(w + 0.2) - sgn * 0.045 * math.sin(p),
        )
        r["neck"] = (
            idle * 0.010 * math.sin(w + 0.5) + sgn * -0.018,
            idle * 0.010 * math.sin(w + 0.2) + sgn * 0.018 * math.sin(p),
            idle * 0.026 * math.sin(w + 0.9) + sgn * 0.045 * math.sin(p + 0.2),
        )
        r["head"] = (
            idle * (0.012 + 0.018 * math.sin(w + 0.7)) + sgn * (-0.020 + 0.012 * math.sin(2 * p)),
            idle * 0.014 * math.sin(2 * w + 0.1) + sgn * 0.022 * math.sin(p + 0.4),
            idle * 0.090 * math.sin(w + 0.5) + sgn * 0.050 * math.sin(p + 0.5),
        )
        r["hat"] = (
            idle * 0.014 * math.sin(w + 0.1) + sgn * 0.028 * math.sin(2 * p - 0.4),
            idle * 0.018 * math.sin(w + 0.6) + sgn * 0.028 * math.sin(p - 0.3),
            idle * 0.026 * math.sin(w + 0.8) + sgn * 0.045 * math.sin(p - 0.5),
        )
        r["backpack"] = (
            idle * 0.010 * math.sin(w + 0.7) + sgn * 0.032 * math.sin(2 * p - 0.4),
            idle * 0.012 * math.sin(w + 0.3) + sgn * 0.024 * math.sin(p + 0.5),
            idle * 0.016 * math.sin(w + 0.9) + sgn * 0.040 * math.sin(p + 0.6),
        )

        # ----- arms ------------------------------------------------------
        arm_amp = 0.46 * st["walk_arm"]
        for side, sign in (("L", -1.0), ("R", 1.0)):
            phase = p if side == "L" else p + math.pi
            idle_swing = 0.035 * math.sin(w + (0.4 if side == "L" else 1.1))
            r[f"arm{side}"] = (
                idle * idle_swing + sgn * (-arm_amp * math.sin(phase)),
                idle * 0.000,
                idle * (0.020 * math.sin(w + 0.5) * sign) + sgn * (-0.035 * sign) + sign * 0.0,
            )
            bend = 0.14 + sgn * (0.24 + 0.30 * max(0.0, -math.sin(phase)))
            r[f"forearm{side}"] = (
                idle * (-0.10 + 0.035 * math.sin(w + (0.6 if side == "L" else 1.2))) - sgn * bend,
                idle * 0.0,
                idle * 0.0,
            )
            r[f"hand{side}"] = (
                idle * 0.020 * math.sin(w + 0.9) + sgn * 0.10 * math.sin(phase + 0.5),
                idle * 0.0,
                idle * 0.0,
            )

        # ----- legs ------------------------------------------------------
        leg_amp = 0.50 * st["walk_leg"]
        for side, sign in (("L", -1.0), ("R", 1.0)):
            phase = p if side == "L" else p + math.pi
            swing = math.sin(phase)
            r[f"leg{side}"] = (
                sgn * (-leg_amp * swing),
                idle * 0.0 + sgn * (-0.018 * sign),
                idle * (-0.012 * sign) + sgn * (0.012 * sign),
            )
            knee = 0.06 + sgn * (0.60 * max(0.0, -math.sin(phase - 0.35)))
            r[f"shin{side}"] = (
                idle * (0.020 + 0.012 * math.sin(w + 0.2)) + sgn * knee,
                idle * 0.0,
                idle * 0.0,
            )
            r[f"foot{side}"] = (
                idle * 0.0 - sgn * (0.48 * swing + 0.35 * max(0.0, -math.sin(phase - 0.35))),
                idle * 0.0,
                idle * 0.0,
            )

        # ----- character-specific secondary bones -----------------------
        if "tail1" in self.bones:
            tw = st["tail"]
            r["tail1"] = (
                idle * 0.06 * math.sin(w + 0.2) + sgn * 0.10 * math.sin(2 * p + 0.4),
                idle * 0.03 * math.sin(w + 0.4) + sgn * 0.05 * math.sin(p),
                idle * (0.17 + 0.15 * math.sin(w + 0.3)) * tw + sgn * (0.20 + 0.24 * math.sin(p + 0.3)) * tw,
            )
        if "tail2" in self.bones:
            tw = st["tail"]
            r["tail2"] = (
                idle * 0.08 * math.sin(w - 0.3) + sgn * 0.12 * math.sin(2 * p),
                idle * 0.04 * math.sin(w + 0.1) + sgn * 0.04 * math.sin(p + 0.4),
                idle * 0.20 * math.sin(w - 0.4) * tw + sgn * 0.30 * math.sin(p - 0.2) * tw,
            )
        if "earL" in self.bones:
            e = st["ears"]
            for side, sign in (("L", -1.0), ("R", 1.0)):
                r[f"ear{side}"] = (
                    idle * 0.035 * math.sin(w * 2 + 0.5) * e + sgn * 0.045 * math.sin(2 * p + 0.2) * e,
                    idle * 0.0,
                    idle * sign * 0.04 * e + sgn * sign * 0.035 * math.sin(2 * p) * e,
                )
        if "sprout" in self.bones:
            sp = st["sprout"] or 1.0
            r["sprout"] = (
                idle * 0.07 * math.sin(w + 0.4) * sp + sgn * 0.10 * math.sin(2 * p + 0.3) * sp,
                idle * 0.05 * math.sin(w + 0.9) * sp + sgn * 0.06 * math.sin(p + 0.5) * sp,
                idle * 0.10 * math.sin(w + 0.2) * sp + sgn * 0.15 * math.sin(p + 0.4) * sp,
            )
        if "capeL" in self.bones and "capeR" in self.bones:
            c = st["cape"]
            for side, sign in (("L", -1.0), ("R", 1.0)):
                r[f"cape{side}"] = (
                    idle * 0.04 * math.sin(w + (0.2 if side == "L" else 0.8)) * c + sgn * 0.10 * math.sin(2 * p + (0.4 if side == "L" else 1.1)) * c,
                    idle * 0.02 * math.sin(w + 0.6) * c + sgn * 0.05 * math.sin(p + 0.3) * c,
                    idle * sign * 0.05 * math.sin(w + 0.4) * c + sgn * (sign * 0.06 + 0.07 * math.sin(p + 0.6)) * c,
                )
        if "scarfL" in self.bones and "scarfR" in self.bones:
            sc = st["scarf"]
            for side, sign in (("L", -1.0), ("R", 1.0)):
                r[f"scarf{side}"] = (
                    idle * 0.06 * math.sin(w + (0.3 if side == "L" else 1.0)) * sc + sgn * 0.12 * math.sin(2 * p + (0.5 if side == "L" else 1.2)) * sc,
                    idle * 0.03 * math.sin(w + 0.8) * sc + sgn * 0.05 * math.sin(p + 0.4) * sc,
                    idle * sign * 0.05 * math.sin(w + 0.5) * sc + sgn * (sign * 0.05 + 0.10 * math.sin(p + 0.7)) * sc,
                )
        return r, loc

    def build_actions(self) -> tuple[bpy.types.Action, bpy.types.Action]:
        if not self.arm:
            raise RuntimeError("Call finalize() before build_actions()")
        arm = self.arm
        assert self.mesh_obj is not None
        # Ensure all pose bones reset properly and arm has animation data.
        if arm.animation_data is None:
            arm.animation_data_create()
        arm.animation_data.action = None
        self._reset_pose(arm)
        apply = self._pose_writer(arm)
        actions: list[bpy.types.Action] = []
        for kind, frames in (("Idle", 120), ("Walk", 24)):
            action = bpy.data.actions.new(kind)
            action.use_fake_user = True
            arm.animation_data.action = action
            # Animated channels: every bone gets rotation keys; hips gets
            # translation keys.  Sampling every frame keeps the loop exact.
            for f in range(frames + 1):
                self.scene.frame_set(f)
                self._reset_pose(arm)
                rotations, locations = self._motion(kind, f)
                apply(rotations, locations)
                for pb in arm.pose.bones:
                    pb.keyframe_insert("rotation_quaternion", frame=f)
                arm.pose.bones["hips"].keyframe_insert("location", frame=f)
            actions.append(action)
        idle, walk = actions
        arm.animation_data.action = idle
        self.scene.frame_start = 0
        self.scene.frame_end = 120
        self.scene.frame_set(0)
        return idle, walk

    # -- export / previews / source -------------------------------------
    def export_glb(self, out_path: Path | None = None) -> Path:
        if not self.arm or not self.mesh_obj:
            raise RuntimeError("finalize() first")
        out_path = out_path or (MODELS_DIR / f"{self.id}.glb")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.object.select_all(action="DESELECT")
        self.arm.select_set(True)
        self.mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = self.arm
        self.scene.frame_set(0)
        bpy.ops.export_scene.gltf(
            filepath=str(out_path),
            export_format="GLB",
            use_selection=True,
            export_apply=False,
            export_yup=True,
            export_animations=True,
            export_animation_mode="ACTIONS",
            export_anim_single_armature=True,
            export_skins=True,
            export_vertex_color="ACTIVE",
            export_all_vertex_colors=False,
            export_materials="EXPORT",
            export_cameras=False,
            export_lights=False,
            export_extras=False,
        )
        info = validate_glb(out_path)
        print("GLB", out_path.name, info, flush=True)
        if info["animations"] != ["Idle", "Walk"]:
            raise RuntimeError(f"{out_path.name}: expected Idle/Walk animations, got {info['animations']}")
        if info["skinned_meshes"] != 1:
            raise RuntimeError(f"{out_path.name}: expected one skinned mesh, got {info['skinned_meshes']}")
        return out_path

    def setup_preview_scene(self):
        """Add a soft studio camera/lights to the current scene for thumbnails."""

        self.scene.render.engine = "BLENDER_EEVEE"
        try:
            self.scene.eevee.taa_render_samples = 32
        except Exception:
            pass
        self.scene.render.film_transparent = True
        self.scene.render.resolution_x = 520
        self.scene.render.resolution_y = 660
        self.scene.render.resolution_percentage = 100
        self.scene.render.image_settings.file_format = "PNG"
        self.scene.render.image_settings.color_mode = "RGBA"
        self.scene.view_settings.view_transform = "Standard"
        self.scene.view_settings.look = "None"
        self.scene.view_settings.exposure = 0.0
        world = bpy.data.worlds.new(f"{self.name}-studio")
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs["Color"].default_value = (0.86, 0.80, 0.68, 1.0)
            bg.inputs["Strength"].default_value = 0.65
        self.scene.world = world

        target = bpy.data.objects.new("PreviewTarget", None)
        self.scene.collection.objects.link(target)
        target.location = (0.0, 0.0, self.target_height * 0.50)
        cam_data = bpy.data.cameras.new("PreviewCamera")
        cam = bpy.data.objects.new("PreviewCamera", cam_data)
        self.scene.collection.objects.link(cam)
        cam.location = (1.55, -4.85, 1.95)
        cam_data.lens = 58
        con = cam.constraints.new("TRACK_TO")
        con.target = target
        con.track_axis = "TRACK_NEGATIVE_Z"
        con.up_axis = "UP_Y"
        self.scene.camera = cam

        def add_area(name, loc, energy, size, color):
            data = bpy.data.lights.new(name, "AREA")
            data.energy = energy
            data.shape = "DISK"
            data.size = size
            data.color = color
            obj = bpy.data.objects.new(name, data)
            self.scene.collection.objects.link(obj)
            obj.location = loc
            c = obj.constraints.new("TRACK_TO")
            c.target = target
            c.track_axis = "TRACK_NEGATIVE_Z"
            c.up_axis = "UP_Y"

        add_area("Key", (-2.2, -3.6, 4.0), 430, 3.0, (1.0, 0.86, 0.72))
        add_area("Fill", (2.8, -2.6, 2.8), 180, 3.4, (0.72, 0.88, 1.0))
        add_area("Rim", (0.8, 2.6, 3.4), 420, 2.2, (1.0, 0.78, 0.55))

    def render_preview(self, out_path: Path | None = None, *, frame: int = 0) -> Path:
        if not self.scene.camera:
            self.setup_preview_scene()
        out_path = out_path or (self.preview_dir / f"{self.id}.png")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        self.scene.frame_set(frame)
        self.scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
        print("PREVIEW", out_path, out_path.stat().st_size if out_path.exists() else 0, flush=True)
        return out_path

    def save_source(self, out_path: Path | None = None) -> Path:
        out_path = out_path or (SOURCE_DIR / f"{self.id}.blend")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(out_path))
        print("SOURCE", out_path, flush=True)
        return out_path

    def finish(self, *, export: bool = True, preview: bool = True, source: bool = True) -> dict:
        self.finalize()
        self.build_actions()
        info = {
            "id": self.id,
            "name": self.name,
            "height": round(self.target_height, 3),
            "triangles": self.triangles,
            "vertices": self.vertices,
            "bones": len(self.bones),
            "animations": ["Idle", "Walk"],
        }
        if export:
            self.export_glb()
        if preview:
            self.setup_preview_scene()
            self.render_preview()
        if source:
            self.save_source()
        print("BUILT", json.dumps(info, ensure_ascii=False), flush=True)
        return info


# ---------------------------------------------------------------------------
# GLB validation (no external dependencies)
# ---------------------------------------------------------------------------

def validate_glb(path: Path) -> dict:
    raw = Path(path).read_bytes()
    if raw[:4] != b"glTF":
        raise RuntimeError(f"{path} is not a GLB")
    json_len = int.from_bytes(raw[12:16], "little")
    doc = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    animations = [a.get("name", "") for a in doc.get("animations", [])]
    skins = doc.get("skins", [])
    skin_mesh_nodes = [n for n in doc.get("nodes", []) if "skin" in n]
    primitives = sum(len(m.get("primitives", [])) for m in doc.get("meshes", []))
    color_attrs = [
        "COLOR_0" in p.get("attributes", {})
        for m in doc.get("meshes", [])
        for p in m.get("primitives", [])
    ]
    return {
        "bytes": len(raw),
        "animations": animations,
        "skinned_meshes": len(skin_mesh_nodes),
        "skins": len(skins),
        "primitives": primitives,
        "vertexColors": all(color_attrs) if color_attrs else False,
        "bones": len(skins[0].get("joints", [])) if skins else 0,
        "meshes": [m.get("name") for m in doc.get("meshes", [])],
    }


def finish_character(builder: CharacterBuilder, *, export: bool = True, preview: bool = True, source: bool = True) -> dict:
    """Convenience wrapper used by the per-character scripts."""

    return builder.finish(export=export, preview=preview, source=source)
