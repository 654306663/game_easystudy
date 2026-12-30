"""Render square face thumbnails for the profile chips from the model sources.

Run after the four build scripts have produced `source/<id>.blend` files:
  "D:\\Program Files\\Blender\\blender.exe" -b --python app/tools/blender/render_faces.py

The full-body preview images (public/characters/<id>.png) come from the
character builders themselves; these tighter crops are only for the HUD and
profile lists.
"""

from pathlib import Path
import sys

import bpy

HERE = Path(__file__).resolve().parent
APP_DIR = HERE.parents[1]
SOURCE_DIR = HERE / "source"
OUT_DIR = APP_DIR / "public" / "characters"
IDS = ["fox", "explorer", "sprout", "story"]
# Tighter framing for the smaller human heads; the fox/sprout heads are larger.
CAMERA = {
    "fox": {"dist": 2.55, "lens": 68, "target_dz": 0.08, "cam_dz": 0.32},
    "explorer": {"dist": 2.04, "lens": 70, "target_dz": 0.11, "cam_dz": 0.28},
    "sprout": {"dist": 2.65, "lens": 66, "target_dz": 0.05, "cam_dz": 0.25},
    "story": {"dist": 2.12, "lens": 68, "target_dz": 0.10, "cam_dz": 0.27},
}


def render_face(character_id: str) -> None:
    blend = SOURCE_DIR / f"{character_id}.blend"
    if not blend.exists():
        print(f"SKIP {character_id}: missing {blend}")
        return
    bpy.ops.wm.open_mainfile(filepath=str(blend))
    scene = bpy.context.scene
    arm = bpy.data.objects.get(f"{character_id}-rig")
    if arm is None:
        # Fallback: first armature in the file.
        arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm is not None:
        action = bpy.data.actions.get("Idle")
        if action is not None:
            if arm.animation_data is None:
                arm.animation_data_create()
            arm.animation_data.action = action
    scene.frame_set(0)

    camera = scene.camera
    target = bpy.data.objects.get("PreviewTarget")
    if camera is None or target is None:
        print(f"SKIP {character_id}: preview camera/target missing")
        return

    # The head bone starts at the neck and ends near the hat. The face sits
    # roughly 55% along that bone, so target slightly above it to include the
    # hat/ears/crystal while keeping the eyes near the upper-middle of the icon.
    head_bone = arm.data.bones.get("head") if arm is not None else None
    face_z = 1.74
    if head_bone is not None:
        h0 = arm.matrix_world @ head_bone.head_local
        h1 = arm.matrix_world @ head_bone.tail_local
        face_z = h0.z + (h1.z - h0.z) * 0.58
    cfg = CAMERA.get(character_id, CAMERA["fox"])
    dist = cfg["dist"]
    target.location = (0.0, 0.0, face_z + cfg["target_dz"])
    camera.location = (dist * 0.283, -dist * 0.972, face_z + cfg["cam_dz"])
    camera.data.lens = cfg["lens"]
    scene.render.resolution_x = 320
    scene.render.resolution_y = 320
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{character_id}-face.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    print(f"FACE {character_id}: {out} ({out.stat().st_size} bytes)", flush=True)


if __name__ == "__main__":
    for cid in IDS:
        render_face(cid)
