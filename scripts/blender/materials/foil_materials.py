"""按工厂确认的里外搭配使用同一份金属材质。照片中的颜色仅供屏幕显示。"""
from functools import lru_cache
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent


@lru_cache(maxsize=1)
def library():
    return json.loads((HERE / "foil-materials.json").read_text(encoding="utf-8"))


def swatches():
    return library()["materials"]


def linear(channel):
    value = channel / 255.0
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def settings(swatch):
    # 白纸作为灯光中的白点，避免把照片阴影当作灰纸底色。
    if swatch.get("displayNeutralWhite"):
        return [linear(245)] * 3 + [1.0], 0.0, swatch["roughness"]
    if "renderSrgb" in swatch:
        return [*(linear(v) for v in swatch["renderSrgb"]), 1.0], swatch["metallic"], swatch["roughness"]
    mix = .42
    colour = [linear((1 - mix) * a + mix * b)
              for a, b in zip(swatch["midtoneRgb"], swatch["highlightRgb"])]
    return [*colour, 1.0], swatch["metallic"], swatch["roughness"]


def product_swatch(slug, side):
    key = library()["defaultSurfaces"].get(slug, {}).get(side)
    return swatches()[key] if key else None


def product_surface(slug, side):
    swatch = product_swatch(slug, side)
    return settings(swatch) if swatch else None


def apply_swatch(material, swatch):
    node = material.node_tree.nodes.get("Principled BSDF")
    colour, metallic, roughness = settings(swatch)
    node.inputs["Base Color"].default_value = colour
    node.inputs["Metallic"].default_value = metallic
    node.inputs["Roughness"].default_value = roughness
    material.diffuse_color = colour
    coat = swatch.get("clearcoat")
    if coat:
        node.inputs["Coat Weight"].default_value = coat["weight"]
        node.inputs["Coat Roughness"].default_value = coat["roughness"]
        node.inputs["Coat IOR"].default_value = coat["ior"]
    if "normalStrength" in swatch:
        for texture in material.node_tree.nodes:
            if texture.type == "NORMAL_MAP":
                texture.inputs["Strength"].default_value = swatch["normalStrength"]
    if "approval" in swatch:
        material["factory_sample"] = swatch["approval"]["sample"]
        material["sample_date"] = swatch["approval"]["date"]


def foil(name):
    import bpy
    spec = swatches()[name]
    key = "Junbeili / " + spec["name"]
    existing = bpy.data.materials.get(key)
    if existing:
        return existing
    material = bpy.data.materials.new(key)
    material.use_nodes = True
    apply_swatch(material, spec)
    material["factory_photo"] = spec["reference"]
    material["source_date"] = library()["date"]
    material.use_fake_user = True
    material.asset_mark()
    material.asset_data.description = spec["name"] + " · " + spec["reference"]
    material.asset_data.tags.new("Junbeili")
    return material


def finish(name, exterior_paper=None):
    """返回外壁和内壁材质。单面金的纸面须传入本款实际使用的颜色或印花。"""
    spec = library()["finishes"][name]
    if spec["outside"] == "paper-exterior" and exterior_paper is None:
        raise ValueError("请先按本款工厂资料选定外壁纸面")
    outside = exterior_paper if spec["outside"] == "paper-exterior" else foil(spec["outside"])
    return outside, foil(spec["inside"])


def build_library(path):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = {foil(k) for k in swatches()}
    bpy.data.libraries.write(str(path.resolve()), materials, fake_user=True, compress=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(str(path.resolve())) as (source, target):
        target.materials = list(source.materials)
    if len([m for m in bpy.data.materials if m.asset_data and m.get("factory_photo")]) != len(materials):
        raise RuntimeError("重开材质库后数目不符")
    print("Verified", len(materials), "reusable materials")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    build_library(Path(args[0]) if args else HERE / "factory-foils.blend")
