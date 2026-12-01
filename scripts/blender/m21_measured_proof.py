"""在网站使用的 GLB 上贴同一张方格纸，渲染整杯，并量出被转角纸层挡住的图案。"""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

sys.path.insert(0, str(Path(__file__).resolve().parent))
from corner_print_layout import PrintLayout
from review import render_camera_views, studio

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".astro/m21-measured-proof"


def ink_materials(image):
    for ob in bpy.context.scene.objects:
        if ob.get("surface") not in ("Rim", "Exterior", "Underside", "Foot"):
            continue
        if ob.get("uvLayout") != "measured-corner-blank":
            raise ValueError("读到的模型还没有使用本轮纸片")
        mat = ob.data.materials[0]
        if mat.node_tree.nodes.get("Review print"):
            continue
        tree = mat.node_tree
        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.name, tex.image = "Review print", image
        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = ob.data.uv_layers[0].name
        tree.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        base = tree.nodes.get("Principled BSDF").inputs["Base Color"]
        color = tex.outputs["Color"]
        if ob.get("surface") == "Rim":
            # 管由纸的正面卷入，再沿背面原路返回。两面同用纸片坐标，印墨只在正面。
            detail = ob.data.uv_layers[1]
            paper_v = [p.uv.y for p in detail.data]
            texcoords = tree.nodes.new("ShaderNodeUVMap")
            texcoords.uv_map = detail.name
            axis = tree.nodes.new("ShaderNodeSeparateXYZ")
            mask = tree.nodes.new("ShaderNodeMath")
            mask.operation = "LESS_THAN"
            mask.inputs[1].default_value = (min(paper_v) + max(paper_v)) / 2
            blend = tree.nodes.new("ShaderNodeMixRGB")
            blend.inputs[1].default_value = tuple(base.default_value)
            tree.links.new(texcoords.outputs["UV"], axis.inputs[0])
            tree.links.new(axis.outputs["Y"], mask.inputs[0])
            tree.links.new(mask.outputs[0], blend.inputs[0])
            tree.links.new(color, blend.inputs[2])
            color = blend.outputs[0]
        tree.links.new(color, base)


def inspect_layers(layout, image):
    ob = next(o for o in bpy.context.scene.objects if o.get("surface") == "Exterior")
    mesh = ob.data
    mesh.calc_loop_triangles()
    tris = list(mesh.loop_triangles)
    coords = [ob.matrix_world @ v.co for v in mesh.vertices]
    tree = BVHTree.FromPolygons(coords, [tuple(t.vertices) for t in tris], all_triangles=True)
    layer = mesh.uv_layers[0].data
    sheet = layout.sheet
    iw, ih = image.size
    pixels = np.empty(iw * ih * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(ih, iw, 4)
    def classify(uv):
        rgb = pixels[min(ih-1,int(uv.y*ih)), min(iw-1,int(uv.x*iw)), :3]
        if rgb.min() > .93 and np.ptp(rgb) < .025:
            return "white-letter"
        if rgb.max() < .38 and rgb[2] > rgb[0]:
            return "navy"
        return "paper-or-grid"
    def cast(center, direction):
        start = center + direction * .20
        stack = []
        for _ in range(12):
            hit, _, face, _ = tree.ray_cast(start, -direction, .3)
            if hit is None or (hit-center).dot(direction) < .0005:
                break
            tri = tris[face]
            uv = barycentric_transform(hit, *(coords[i] for i in tri.vertices),
                       *(Vector((*layer[i].uv, 0)) for i in tri.loops))
            point = [round(sheet.left + uv.x*(sheet.right-sheet.left),3),
                     round(sheet.bottom - uv.y*(sheet.bottom-sheet.top),3)]
            stack.append(dict(paperMm=point, ink=classify(uv)))
            start = hit - direction * .00000008
        return stack
    hits = 0
    example = hidden_letter = None
    d = layout.d
    for step in range(20, 86, 2):
        f = step / 100
        w, h = [(a + (b-a)*f)*.001 for a,b in zip(d.base, d.top)]
        radius = (d.corners[0]+(d.corners[1]-d.corners[0])*f)*.001
        center = Vector((w/2-radius, -h/2+radius, f*d.height*.001))
        for n in range(1, 361):
            angle = math.pi*n/722
            stack = cast(center, Vector((math.sin(angle), -math.cos(angle), 0)))
            if len(stack) < 3 or len(set(tuple(x["paperMm"]) for x in stack[:3])) < 3:
                continue
            hits += 1
            record = dict(heightMm=round(center.z*1000,3), angleDeg=round(math.degrees(angle),3),
                          outer=stack[0], covered=stack[1:3])
            if example is None:
                example = record
            if (hidden_letter is None and stack[0]["ink"] == "navy" and
                    any(s["ink"] == "white-letter" for s in stack[1:3])):
                hidden_letter = record
    if not example or not hidden_letter:
        raise ValueError(f"没有在这张真实杯面上测到被挡住的标志笔画。三层射线数 {hits}, {example}")
    return dict(raysTested=len(range(20, 86, 2))*360, raysWithThreeLayers=hits,
                example=example, hiddenLetter=hidden_letter)


for shape in ("square", "rectangular"):
    slug = f"pet-coated-{shape}-rolled-rim-cups"
    spec = json.loads((ROOT/"data/product-specs"/(slug+".json")).read_text(encoding="utf8"))
    variant = next(v for v in spec["variants"] if v["id"] == spec["blank"]["variant"])
    layout = PrintLayout(spec, variant)
    path = ROOT/"public/models"/slug/(variant["id"]+".glb")
    out = WORK/shape
    out.mkdir(exist_ok=True, parents=True)
    scene, camera = studio(path)
    scene.render.resolution_x, scene.render.resolution_y = 800, 580
    scene.cycles.samples = 16
    image = bpy.data.images.load(str(WORK/(shape+"-ink.png")))
    ink_materials(image)
    evidence = inspect_layers(layout, image)
    (out/"layers.json").write_text(json.dumps(evidence, indent=2), encoding="utf8")
    print("Paper layers", shape, evidence, flush=True)
    w,h = layout.d.top
    x, y = layout.d.xy(.55,.25)
    views = [
        ("whole", (26,26), (0,0,.48), 1.42*w*.001),
        ("corner", (42,9), (x/w,y/h,.57), .52*w*.001),
        ("base", (0,-90), (0,0,.12), max(w,1.42*h)*.001),
        ("roll", (28,55), (.19,-.35,.91), .54*w*.001)
    ]
    render_camera_views(scene,camera,spec["shape"],(w*.001,h*.001,layout.d.height*.001),views,out)
