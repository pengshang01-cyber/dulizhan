"""M21 实测刀线与四/五道独立折角试样。先在 Blender 中执行 render，再用 Pillow 执行 board。"""
import argparse
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".astro/m21-forming-fixtures"
OUT = ROOT / "docs/reviews/M21/forming-test.jpg"
CASES = [("five-fold", "square", "方杯", 5), ("four-fold", "rectangular", "长方杯", 4)]
FONT = "C:/Windows/Fonts/msyh.ttc"


def render():
    import bpy
    from mathutils import Vector
    sys.path.insert(0, str(Path(__file__).parent))
    from review import area, studio

    for case, _, _, _ in CASES:
        scene, camera = studio(WORK / (case + ".glb"))
        scene.render.resolution_x = 840
        scene.render.resolution_y = 460
        scene.cycles.samples = 24
        scene.view_settings.view_transform = "Standard"
        scene.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
        scene.world.node_tree.nodes["Background"].inputs[1].default_value = .65
        meshes = {obj.name: obj for obj in scene.objects if obj.type == "MESH"}
        for name, eye in [("FlatPaper", (0, -1, 0)), ("FormedPaper", (1, -1, .40))]:
            obj = meshes[name]
            for other in meshes.values():
                other.hide_render = other != obj
            points = [obj.matrix_world @ v.co for v in obj.data.vertices]
            direction = Vector(eye).normalized()
            rotation = (-direction).to_track_quat("-Z", "Y")
            right, up = rotation @ Vector((1, 0, 0)), rotation @ Vector((0, 1, 0))
            axes = [right, up, direction]
            projected = [[v.dot(axis) for v in points] for axis in axes]
            extent = [max(v)-min(v) for v in projected]
            center = sum((a*((max(q)+min(q))/2) for a, q in zip(axes, projected)), Vector())
            width = max(extent[0], extent[1]*840/460) * 1.09
            camera.location = center + 3*width*direction
            camera.rotation_euler = rotation.to_euler()
            camera.data.ortho_scale = width
            light = area("Fixture softbox", center+width*(1.5*direction+up-right), center,
                         width*1.1, width*1.3, 9*width**2)
            scene.render.filepath = str(WORK/f"{case}-{name}.png")
            bpy.ops.render.render(write_still=True)
            bpy.data.objects.remove(light, do_unlink=True)


def blank_image(spec, font):
    from PIL import Image, ImageDraw, ImageFont
    from corner_blank import Sheet
    shape = Sheet(spec["blank"]["cutPathMm"])
    width, height = shape.right-shape.left, shape.bottom-shape.top
    scale = min(870/width, 485/height)
    w, h = round(width*scale)+12, round(height*scale)+12
    def xy(x, y):
        return (round((x-shape.left)*scale)+6, round((y-shape.top)*scale)+6)
    points = [xy(x,y) for x,y in shape.outline]
    mask = Image.new("L", (w,h))
    ImageDraw.Draw(mask).polygon(points, fill=255)
    ink = Image.new("RGB", (w,h), "#f5e9d0")
    g = ImageDraw.Draw(ink)
    for i in range(math.ceil(shape.left/5), math.floor(shape.right/5)+1):
        x,_ = xy(i*5,0)
        g.line((x,0,x,h), fill="#98abb1", width=1 if i%2 else 2)
    for i in range(math.ceil(shape.top/5), math.floor(shape.bottom/5)+1):
        _,y = xy(0,i*5)
        g.line((0,y,w,y), fill="#98abb1", width=1 if i%2 else 2)
    x, y = xy((shape.left+shape.right)/2, shape.top+height*.16)
    label = ImageFont.truetype(font, round(9*scale))
    g.text((x,y), "Piko", font=label, anchor="mm", fill="#243d47", stroke_width=1, stroke_fill="#243d47")
    result = Image.new("RGB", (w,h), "#faf9f5")
    result.paste(ink, mask=mask)
    ImageDraw.Draw(result).line(points, fill="#354a51", width=4, joint="curve")
    return result, width, height


def board(font):
    from PIL import Image, ImageDraw, ImageFont, ImageOps
    sys.path.insert(0, str(Path(__file__).parent))
    img = Image.new("RGB", (1770, 1190), "#f2f1eb")
    g = ImageDraw.Draw(img)
    text_color = "#263835"
    def txt(pos, value, size, color=text_color):
        g.text(pos,value,font=ImageFont.truetype(font,size),fill=color)
    def fit_picture(im, box):
        l,t,r,b = box
        im = ImageOps.contain(im,(r-l,b-t), Image.Resampling.LANCZOS)
        if im.mode == "RGBA":
            img.paste(im,(l+(r-l-im.width)//2,t+(b-t-im.height)//2),im.getchannel("A"))
        else:
            img.paste(im,(l+(r-l-im.width)//2,t+(b-t-im.height)//2))
    checks = json.loads((WORK/"ray-checks.json").read_text(encoding="utf8"))
    if not checks["fixtureOnly"] or checks["gridPitchMm"] != 5:
        raise ValueError("需提供额定 5 mm 网格的独立试片")
    txt((42,24),"成型测试  /  原纸网格与角折遮挡",47)
    txt((45,95),"左列按实物刀模的毫米坐标绘制。中、右列是同一张 55 × 15 mm 工程纸条展开、折成 90° 后的 Blender 正交渲染。",23)
    for x,head in [(43,"实物刀线 · 平边中央试印"),(602,"工程试片 · 平展印面"),(1160,"工程试片 · 折后印面")]:
        txt((x,166),head,27)
    for row,(case, slug, title, folds) in enumerate(CASES):
        top = 221+row*399
        xs = [42,600,1158]
        for x in xs:
            g.rounded_rectangle((x,top,x+544,top+379),radius=14,fill="#faf9f5",outline="#cccec5",width=2)
        spec = json.loads((ROOT/f"data/product-specs/pet-coated-{slug}-rolled-rim-cups.json").read_text(encoding="utf8"))
        flat,w,h = blank_image(spec,font)
        txt((xs[0]+15,top+12),f"{title}  /  {w:.0f} × {h:.0f} mm",25)
        fit_picture(flat,(xs[0]+10,top+51,xs[0]+536,top+291))
        txt((xs[0]+15,top+303),"每格 5 mm，Piko 为虚构试印。",20)
        txt((xs[0]+15,top+335),"位置按原片直边居中，成杯位置待核。",18)
        ray = next(m for m in checks["models"] if m["filename"]==case+".glb")
        hits = ray["rayChecks"]
        if len(hits)!=folds or any(len(v["occludedPaperXYMm"])!=2 for v in hits):
            raise ValueError("试片射线数据不齐")
        direction = "顺时针" if ray["signedSweepDeg"] < 0 else "逆时针"
        txt((xs[1]+15,top+12),f"55 × 15 mm   /   5 mm 网格",24)
        direction_label = f"试样取{direction}，实物待核" if slug == "square" else f"俯看{direction}"
        txt((xs[2]+15,top+12),f"{folds} 道折   /   {direction_label}",24)
        for i,name in [(1,"FlatPaper"),(2,"FormedPaper")]:
            with Image.open(WORK/f"{case}-{name}.png") as sample:
                alpha = sample.getchannel("A")
                bounds = alpha.getbbox()
                if not bounds:
                    raise ValueError(f"试片未渲染：{case} {name}")
                fit_picture(sample.crop(bounds),(xs[i]+16,top+50,xs[i]+527,top+289))
        txt((xs[1]+15,top+303),"橙色横线与 Piko 跨越折区。",20)
        txt((xs[1]+15,top+335),"试片平展时，全部网格连续可见。",18)
        hit = ray["logoInkOcclusion"]
        front, hidden = hit["visiblePaperXYMm"], hit["hiddenInkPaperXYMm"]
        txt((xs[2]+15,top+303),f"第 {hit['fold']} 折遮住 Piko 笔画。原纸 y = {front[1]:.1f} mm。",20)
        txt((xs[2]+15,top+335),f"外侧射线先到 x {front[0]:.2f}，遮住 x {hidden[0]:.2f} mm 的墨迹。",18)
    g.line((42,1027,1704,1027),fill="#a8afa6",width=2)
    txt((44,1044),"试样设定",25)
    txt((201,1045),"圆角 R25 mm，单层纸厚 0.12 mm，回弯中性半径 0.12 mm，每道折位取该段原纸长度的 65%。每折实测 1 层可见、2 层遮挡。",20)
    txt((44,1098),"核验范围",25)
    txt((201,1100),"左列核对真实裁切边界和 5 mm 间距；右两列仅验证假设折片的几何遮挡。整杯平边卷入与角区走纸仍待实物配准。",20)
    img.save(OUT,quality=94,subsampling=0,optimize=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=("render","board"))
    parser.add_argument("--font",default=FONT)
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else None)
    if args.action=="render":
        render()
    else:
        board(args.font)
