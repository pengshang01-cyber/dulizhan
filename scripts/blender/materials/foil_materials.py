"""Factory reference foil for product renderings. RGB values describe photographs."""
from pathlib import Path
import json
import os
import sys

HERE = Path(__file__).resolve().parent
LIBRARY = HERE / "foil-materials.json"

def swatches():
    return json.loads(LIBRARY.read_text(encoding="utf-8"))["materials"]

def linear(colour):
    value = colour / 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

def settings(swatch):
    # A reference photograph already has lighting. Use the lit face, preserving its hue.
    rgb = [round(0.58 * mid + 0.42 * highlight) for mid, highlight in
           zip(swatch["midtoneRgb"], swatch["highlightRgb"])]
    return [linear(channel) for channel in rgb] + [1.0], swatch["metallic"], swatch["roughness"]

def product_surface(slug, side):
    """Return a rendering preset only for explicitly registered physical surfaces."""
    record = json.loads(LIBRARY.read_text(encoding="utf-8"))
    preset = record.get("defaultSurfaces", {}).get(slug, {}).get(side)
    if preset == "white-paper":
        return [linear(246), linear(244), linear(240), 1.0], 0.0, 0.38
    if preset:
        return settings(record["materials"][preset])
    return None

def apply_foil(material, swatch):
    colour, metal, rough = settings(swatch)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = colour
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    material.diffuse_color = colour
    material["factory_photo"] = swatch["reference"]
    return material

def foil(name):
    import bpy
    swatch = swatches()[name]
    key = "Junbeili foil / " + name
    existing = bpy.data.materials.get(key)
    if existing is not None:
        return existing
    mat = apply_foil(bpy.data.materials.new(key), swatch)
    mat.use_fake_user = True
    mat.asset_mark()
    mat.asset_data.description = swatch["name"] + " · " + swatch["reference"] + " · 工厂照片显示色"
    mat.asset_data.tags.new("Junbeili")
    mat.asset_data.tags.new("metal foil")
    return mat

def build_library(path):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assets = {foil(name) for name in swatches()}
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.data.libraries.write(str(path.resolve()), assets, fake_user=True, compress=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(str(path.resolve())) as (source, target):
        target.materials = list(source.materials)
    checked = [m for m in bpy.data.materials if m.asset_data and m.get("factory_photo")]
    if len(checked) != len(swatches()):
        raise RuntimeError("Saved material library is incomplete")
    print("Verified", len(checked), "reopened foil materials")

if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    build_library(Path(args[0]) if args else HERE / "factory-foils.blend")
