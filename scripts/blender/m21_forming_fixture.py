"""生成两件局部工程试样和 Blender 射线实测。所有工艺参数仅用于合成夹具。"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from corner_blank import Sheet, corner_pleat, join_registered_rows, paper_point  # noqa: E402


WIDTH, HEIGHT = 55., 15.
RADIUS, THICKNESS, BEND_RADIUS = 25., .12, .12


def print_image(out):
    # 左上角为毫米原点，每隔 5 mm 的网格、跨折色带和虚构 Piko 字样共用同一张图。
    pixels_per_mm = 32
    yy, xx = np.mgrid[:int(HEIGHT*pixels_per_mm), :int(WIDTH*pixels_per_mm)]
    x, y = (xx+.5)/pixels_per_mm, HEIGHT-(yy+.5)/pixels_per_mm
    rgb = np.empty((*x.shape, 3), dtype=np.uint8)
    rgb[:] = (249, 245, 231)
    for pitch, width, color in [(5, .08, (124, 158, 154)), (10, .12, (76, 128, 129))]:
        line = (np.abs((x+pitch/2) % pitch-pitch/2) < width) | (np.abs((y+pitch/2) % pitch-pitch/2) < width)
        rgb[line] = color
    rgb[np.abs(y-10) < .48] = (187, 75, 38)

    def stroke(points):
        for (ax, ay), (bx, by) in zip(points, points[1:]):
            u, v = bx-ax, by-ay
            t = np.clip(((x-ax)*u+(y-ay)*v)/(u*u+v*v), 0, 1)
            rgb[(x-ax-t*u)**2+(y-ay-t*v)**2 < .39**2] = (28, 54, 72)
    # 矢量笔画自身以毫米定位，没有字体或操作系统排字依赖。
    stroke([(10, 9.1), (10, 3), (14, 3), (15.4, 3.7), (15.4, 5), (14, 5.8), (10, 5.8)])
    stroke([(19, 5), (19, 9.1)])
    rgb[(x-19)**2 + (y-3.5)**2 < .48**2] = (28, 54, 72)
    stroke([(24, 2.8), (24, 9.1)])
    stroke([(28.5, 4.6), (24.4, 6.7), (29, 9.1)])
    stroke([(33, 5), (36, 5), (37, 5.9), (37, 8), (36, 9), (33, 9), (32, 8), (32, 5.9), (33, 5)])

    image = bpy.data.images.new("5 mm · Piko", width=x.shape[1], height=x.shape[0], alpha=False)
    rgba = np.empty((*x.shape, 4), dtype=np.float32)
    srgb = rgb.astype(np.float32)/255
    rgba[:, :, :3] = np.where(srgb <= .04045, srgb/12.92, ((srgb+.055)/1.055)**2.4)
    rgba[:, :, 3] = 1
    image.pixels.foreach_set(rgba.ravel())
    image.filepath_raw = str(out/"grid-piko.png")
    image.file_format = "PNG"
    image.save()
    return bpy.data.images.load(image.filepath_raw, check_existing=False)


def materials(out):
    image = print_image(out)
    result = []
    for name in ("FixturePrint", "UnprintedStock"):
        mat = bpy.data.materials.new(name)
        if not mat.node_tree:
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        shader = nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = (.85, .82, .75, 1)
        shader.inputs["Roughness"].default_value = .43
        if name == "FixturePrint":
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = image
            mat.node_tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
        mat.use_backface_culling = True
        result.append(mat)
    return result


def mesh_object(name, rows, mats):
    sheet = join_registered_rows(rows)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(c*.001 for c in p) for p in sheet.vertices_mm], [], sheet.faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for mat in mats:
        mesh.materials.append(mat)
    n_print = 2*(len(rows)-1)*(len(rows[0])-1)
    uv = mesh.uv_layers.new(name="Print")
    for face in mesh.polygons:
        face.material_index = 0 if face.index < n_print else 1
        for loop in face.loop_indices:
            uv.data[loop].uv = sheet.uv[mesh.loops[loop].vertex_index]
        if face.index < n_print:
            a, b, c = (sheet.uv[i] for i in face.vertices)
            if (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]) <= 0:
                raise ValueError("正面 UV 镜像或退化，请核对原纸进料方向")
    obj["sample"] = "engineering-only"
    obj["sourceSheetMm"] = [WIDTH, HEIGHT]
    return obj, sheet, n_print


def inspect_overlap(sheet, n_print, count, start, sweep, texture):
    # BVH 使用实际导出的闭合壳和同一组面索引。沿色带从外向内取所有命中，再复原 UV0。
    vertices = [Vector(p) for p in sheet.vertices_mm]
    tree = BVHTree.FromPolygons(vertices, sheet.faces)
    w, h = texture.size
    rgba = np.empty(w*h*4, dtype=np.float32)
    texture.pixels.foreach_get(rgba)

    def logo(xy):
        i = min(w-1, max(0, int(xy[0]/WIDTH*w)))
        j = min(h-1, max(0, int((1-xy[1]/HEIGHT)*h)))
        r, g, b = rgba[4*(j*w+i):4*(j*w+i)+3]
        return b > 1.12*g and b > 1.2*r

    def cast(angle, paper_y):
        outward = Vector((math.cos(angle), math.sin(angle), 0))
        origin = outward*(RADIUS+5)+Vector((0, 0, HEIGHT-paper_y))
        hits = []
        for step in range(12):
            p, normal, face, _ = tree.ray_cast(origin, -outward, 12)
            if face is None:
                break
            # 第一次实际命中必须是朝向观察者的印刷面，随后命中的纸面才属于被遮挡区域。
            if step == 0 and (face >= n_print or normal.dot(outward) <= 0):
                return []
            origin = p-outward*.0002
            if face < n_print:
                indices = sheet.faces[face]
                uv = barycentric_transform(p, *(vertices[i] for i in indices),
                                           *(Vector((*sheet.uv[i], 0)) for i in indices))
                hits.append([round(uv.x*WIDTH, 4), round((1-uv.y)*HEIGHT, 4)])
        return hits
    report = []
    hidden_logo = None
    for fold in range(count):
        best = None
        for j in range(1, 120):
            angle = start+sweep*(fold+j/120)/count
            hits = cast(angle, 9.87)
            if len(hits) == 3:
                distance = min(abs(hits[0][0]-p[0]) for p in hits[1:])
                if best is None or best[0] < distance:
                    best = distance, angle, hits
                if hidden_logo is None:
                    for paper_y in (3.1, 4.6, 5.7, 6.7, 8.8):
                        glyph = cast(angle, paper_y)
                        if len(glyph) == 3 and not logo(glyph[0]) and any(logo(p) for p in glyph[1:]):
                            hidden_logo = {"fold": fold+1, "rayAngleDeg": math.degrees(angle),
                                           "visiblePaperXYMm": glyph[0], "hiddenInkPaperXYMm": next(p for p in glyph[1:] if logo(p))}
                            break
        if best is None or best[0] < .1:
            raise ValueError(f"第 {fold+1} 折未取得相互遮挡的三个独立纸面位置")
        _, angle, hits = best
        report.append({"fold": fold+1, "rayAngleDeg": math.degrees(angle),
                       "visiblePaperXYMm": hits[0], "occludedPaperXYMm": hits[1:]})
    if hidden_logo is None:
        raise ValueError("未在实际贴图找到被上层纸遮挡的 Logo 笔画")
    return report, hidden_logo


def build(count, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sheet = Sheet([["M", 0, 0], ["L", WIDTH, 0], ["L", WIDTH, HEIGHT], ["L", 0, HEIGHT], ["Z"]])
    mats = materials(out)
    start, sweep = (-math.pi/2, math.pi/2) if count == 5 else (0., -math.pi/2)
    flat, formed = [], []
    for z in (0., 5., 10., 15.):
        row = []
        for n in range(count):
            trace = [(WIDTH*n/count, HEIGHT-z), (WIDTH*(n+1)/count, HEIGHT-z)]
            # 顺时针模具从同一张纸的另一端喂入，保持印刷面朝外及字形正向。
            if sweep < 0:
                trace = [(WIDTH-x, y) for x, y in trace]
            part = corner_pleat(trace, sheet, (0, 0), RADIUS, start+n*sweep/count, sweep/count, z,
                                THICKNESS, BEND_RADIUS, .65)
            row.extend(part[1:] if row else part)
        formed.append(row)
        # 两物体有同一组材料站点、同一面顺序及 UV；平片单独摆在左边便于单独打光。
        flat.append([paper_point(p.flat_mm, sheet, (p.flat_mm[0]-WIDTH-8, 0, z),
                    (0, -1, 0), THICKNESS) for p in row])
    mesh_object("FlatPaper", flat, mats)
    obj, mesh, print_faces = mesh_object("FormedPaper", formed, mats)
    obj["pleatCount"] = count
    obj["engineeringThicknessMm"] = THICKNESS
    filename = "five-fold" if count == 5 else "four-fold"
    bpy.ops.export_scene.gltf(filepath=str(out/(filename+".glb")), export_format="GLB",
                              export_yup=True, export_extras=True, export_animations=False)
    texture = next(node.image for node in mats[0].node_tree.nodes if node.type == "TEX_IMAGE")
    rays, hidden_logo = inspect_overlap(mesh, print_faces, count, start, sweep, texture)
    return {"filename": filename+".glb", "folds": count, "signedSweepDeg": math.degrees(sweep),
            "rayChecks": rays, "logoInkOcclusion": hidden_logo}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    records = [build(n, out) for n in (5, 4)]
    summary = {"fixtureOnly": True, "sheetMm": [WIDTH, HEIGHT], "cornerRadiusMm": RADIUS,
               "sheetThicknessMm": THICKNESS, "neutralTurnRadiusMm": BEND_RADIUS,
               "crestFraction": .65, "gridPitchMm": 5, "models": records}
    (out/"ray-checks.json").write_text(json.dumps(summary, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
