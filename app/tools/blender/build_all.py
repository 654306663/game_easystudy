"""Build every explorer model, preview, GLB and .blend source in one run.

  "D:\\Program Files\\Blender\\blender.exe" -b --factory-startup --python app/tools/blender/build_all.py

Each script is also runnable on its own, which is faster while iterating.
"""

from pathlib import Path
import os
import runpy
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# The per-character scripts can optionally dump extra debug views. A full
# rebuild only needs the public previews; keep the batch lean and quiet.
os.environ.setdefault("CHAR_DEBUG", "0")
os.environ.setdefault("XINGYA_DEBUG_VIEWS", "0")

SCRIPTS = ["build_fox.py", "build_explorer.py", "build_sprout.py", "build_story.py"]

if __name__ == "__main__":
    for name in SCRIPTS:
        script = HERE / name
        if not script.exists():
            print(f"SKIP {name}: not found", flush=True)
            continue
        print(f"\n=== {name} ===", flush=True)
        runpy.run_path(str(script), run_name="__main__")
