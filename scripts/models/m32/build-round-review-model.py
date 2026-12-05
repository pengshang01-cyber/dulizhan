"""Make the unpublished row-95 candidate for the photo check, without changing the site.

blender --background --python scripts/models/m32/build-round-review-model.py
python scripts/models/m32/check-round-triangle.py 95 --model data-import/local/M32/recheck/95-candidate.glb
"""

import json
from pathlib import Path
import sys

import bpy


ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/blender"))
from catalog_models import Mesh, boundary, material
from folded_catalog_mesh import add_grain_uv, pleated_mesh


def build():
    catalog = ROOT / "data/product-specs/catalog/pet-coated-round-cups.json"
    record = json.loads(catalog.read_text(encoding="utf-8"))
    variant = next(v for v in record["variants"] if v["row"] == 95)
    # The factory table confirms the 30-mm base and 20-mm height only.
    # This estimated opening was tested against the left cup in photo 02-09.
    variant["modelMm"].update(topX=38, topY=38)
    variant["pleatPlan"]["count"] = 30
    surface = pleated_mesh(variant, Mesh, boundary)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new("ReviewCup")
    mesh.from_pydata(surface.verts, [], surface.faces)
    mesh.update()
    obj = bpy.data.objects.new("ReviewCup", mesh)
    bpy.context.collection.objects.link(obj)
    for side in ("outside", "inside"):
        mesh.materials.append(material(record, side))
    for index, (polygon, side) in enumerate(zip(mesh.polygons, surface.materials)):
        polygon.material_index = side
        polygon.use_smooth = index in surface.smooth
    add_grain_uv(mesh, variant["modelMm"]["height"] / 1000)
    path = ROOT / "data-import/local/M32/recheck/95-candidate.glb"
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_yup=True,
                              export_texcoords=True, export_cameras=False, export_animations=False)
    print(path)


if __name__ == "__main__":
    build()
