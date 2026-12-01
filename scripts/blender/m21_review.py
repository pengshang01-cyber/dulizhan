"""用 Blender 在最终杯身上拍六个角度，再用本地原视频帧生成工厂校核图。

在项目根目录分别执行 Blender -b --python scripts/blender/m21_review.py --
render，以及 python scripts/blender/m21_review.py
boards --catalog <四视图_072_长方形卷口杯_批量20260911.png> --font <中文字体>。
"""
import argparse
import hashlib
import json
import math
import sys
from functools import lru_cache
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".astro/m21-review"
REVIEWS = ROOT / "docs/reviews/M21"
SQUARE = "pet-coated-square-rolled-rim-cups"
RECT = "pet-coated-rectangular-rolled-rim-cups"
SAMPLES = {
    "square-natural": ("正方形卷口杯本色", SQUARE, 24, 49, 49,
                       (355, 430, 665, 660), (335, 405, 735, 580)),
    "square-lid": ("正方形卷口杯带盖", SQUARE, 0, 44, 153,
                   (360, 492, 755, 596), None),
    "rect-natural": ("长方形卷口杯本色", RECT, 24, 168, 168,
                     (567, 384, 867, 624), (523, 327, 920, 489)),
    "rect-pink": ("长方形卷口杯白底印粉色", RECT, 22, 153, 153,
                  (735, 355, 1050, 600), (696, 302, 1090, 465)),
}
VIEWS = [("front", "正面"), ("three-quarter", "45° 斜视"), ("top", "俯视"),
         ("bottom", "仰视"), ("fold", "转角压折"), ("rim", "卷边")]
SPECIAL = [
    ("square-natural",49,(303,405,752,675),"前角外壁与转向后的卷沿"),
    ("square-natural",122,(528,396,824,625),"相邻直边与右前角的过渡"),
    ("rect-natural",168,(487,352,923,651),"短边前角的四道浅折与口沿"),
    ("rect-pink",153,(661,326,1084,613),"白纸内沿、外粉直边和转角"),
    ("square-lid",153,SAMPLES["square-lid"][5],"盖裙下方露出的杯身；卷边被遮挡"),
]


def render_registered(scene, camera, obj_dims, rim_h, case, frame, out):
    from mathutils import Vector
    from m21_camera import fit
    w, d = obj_dims.top
    bw, bd = obj_dims.base
    h = obj_dims.height
    params, rms = fit(case, frame, (w,d,bw,bd,h,rim_h), tuple(reversed(obj_dims.corners)))
    az, el, scale, distance, cx, cy = params
    a, e = map(math.radians,(az,el))
    direction = Vector((math.sin(a)*math.cos(e),-math.cos(a)*math.cos(e),math.sin(e)))
    right = Vector((math.cos(a),math.sin(a),0))
    up = direction.cross(right)
    center = Vector((0,0,h*.0005))
    camera.location = center + direction*distance*.001
    camera.rotation_euler = (-direction).to_track_quat("-Z","Y").to_euler()
    cam = camera.data
    cam.type, cam.sensor_fit, cam.sensor_width = "PERSP", "HORIZONTAL", 36
    cam.lens = scale*distance*cam.sensor_width/1280
    cam.shift_x, cam.shift_y = (640-cx)/1280, (cy-360)/1280
    scene.render.resolution_x, scene.render.resolution_y = 1280,720
    expose(scene, w*.001, center, direction, right, up, case, out/f"f{frame}.png")
    return {"azimuth": round(az,2),"elevation": round(el,2),"rmsPx": round(rms,2),
            "frame": frame,"projection": [round(float(v),4) for v in params]}


def expose(scene, w, center, direction, right, up, case, target):
    import bpy
    from mathutils import Vector
    from review import area
    # 同一中性柔光棚与曝光适用于全部纸色。按长度平方调整灯功率，使尺度变化不改照度。
    lights = [area("Upper softbox",center+w*(direction*.7-right*1.4+up*1.5),center,1.4*w,1.8*w,5.455*w*w),
              area("Side fill",center+w*(direction*.8+right*1.6+up*.3),center,w,1.8*w,1.25*w*w),
              area("Rim reflection",center+w*(-direction*.65+right*.65+up*1.6),center,1.7*w,.18*w,2.45*w*w),
              area("Overhead fill",center+Vector((0,0,1.8*w)),center,2.6*w,2.4*w,26.355*w*w)]
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True)
    for light in lights:
        bpy.data.objects.remove(light, do_unlink=True)


def canonical_views(scene, camera, case, w, d, h, out):
    from mathutils import Vector
    square = SAMPLES[case][1] == SQUARE
    top_width = max(w*1.16,d*1.70)
    views = [("front",0,0,w*1.15),("three-quarter",45,45,w*(1.88 if square else 1.72)),
             ("top",0,90,top_width),("bottom",0,-90,top_width)]
    center = Vector((0,0,.5*h))
    for name,az,el,width in views:
        a,e = map(math.radians,(az,el))
        direction = Vector((math.sin(a)*math.cos(e),-math.cos(a)*math.cos(e),math.sin(e)))
        right = Vector((math.cos(a),math.sin(a),0))
        camera.location = center + direction*w*3.2
        camera.rotation_euler = (-direction).to_track_quat("-Z","Y").to_euler()
        camera.data.ortho_scale = width
        expose(scene,w,center,direction,right,direction.cross(right),case,out/(name+".png"))


def render(models, selected, *, specs=None, out_root=WORK, colors_only=False, frames=None):
    import bpy
    sys.path.insert(0, str(Path(__file__).parent))
    from review import studio

    from forming import Dimensions
    from m21_camera import OBSERVATIONS
    out_root = out_root.resolve()
    if specs is None:
        specs = ROOT / "data/product-specs"
    calibrated_frames = {("square-natural",49),("square-natural",122),("rect-natural",168),("rect-pink",153)}
    for key in selected:
        if colors_only and not any(case == key for case,_ in calibrated_frames):
            continue
        slug = SAMPLES[key][1]
        spec = json.loads((specs / (slug+".json")).read_text(encoding="utf8"))
        variant_id = spec["photographedVariant"]["value"]
        variant = next(item for item in spec["variants"] if item["id"] == variant_id)
        g = variant["body"]["geometry"]
        w, d, h = (g[key]["value"] * .001 for key in ("topLengthMm", "topWidthMm", "heightMm"))
        model = (models / slug / (variant_id + ".glb")).resolve()
        scene, camera = studio(model)
        world = scene.world.node_tree.nodes.get("Background")
        world.inputs[0].default_value = (1,1,1,1)
        world.inputs[1].default_value = .3985
        scene.cycles.diffuse_bounces = 2
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.exposure = 0
        if key == "rect-pink":
            color = next(c for c in spec["colors"] if c["name"]["value"]["en"] == "Pink print on white paper")
            for name, field in [("PaperExterior", "display"), ("PaperLining", "liningDisplay"),
                                ("RolledEdge", "liningDisplay")]:
                mat = bpy.data.materials[name]
                hexcode = color[field]["hex"].lstrip("#")
                srgb = [int(hexcode[i:i + 2], 16) / 255 for i in (0, 2, 4)]
                rgba = tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in srgb) + (1,)
                bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
                bsdf.inputs["Base Color"].default_value = rgba
        out = out_root / key
        out.mkdir(parents=True, exist_ok=True)
        if not colors_only and not frames:
            canonical_views(scene,camera,key,w,d,h,out)
        dimensions = Dimensions.read(variant["body"],spec["modelAppearance"],spec["shape"])
        poses = [render_registered(scene,camera,dimensions,variant["body"]["rimThicknessMm"]["value"],key,frame,out)
                 for case,frame in OBSERVATIONS if case == key and (not frames or frame in frames)
                 and (not colors_only or (case,frame) in calibrated_frames)]
        (out/"poses.json").write_text(json.dumps(poses,indent=2),encoding="utf8")
        (out/"review-source.json").write_text(json.dumps({
            "model": f"{slug}/{variant_id}.glb", "sha256": hashlib.sha256(model.read_bytes()).hexdigest(),
            "colors": spec["colors"], "paperColorReview": 3, "colorsOnly": colors_only or bool(frames),
        },ensure_ascii=False,indent=2),encoding="utf8")


@lru_cache(maxsize=16)
def video_image(case, frame):
    from PIL import Image
    frames = ROOT / "data-import/video-frames" / SAMPLES[case][0]
    path = next(p for p in frames.glob("*.jpg") if int(p.stem.split("-")[0][1:]) == frame)
    with Image.open(path) as im:
        if im.size != (1280,720):
            raise ValueError(f"视频工作帧尺寸异常 {path}")
        return im.convert("RGB")


@lru_cache(maxsize=1)
def white_balance_lut():
    from m21_paper_samples import gains,linear,srgb
    return [srgb(linear(i)*gain) for gain in gains() for i in range(256)]


def video_selection(case, view):
    _, _, front, quarter, corner, fold, rim = SAMPLES[case]
    if case == "square-lid":
        if view == "rim":
            return None
        return {"front": (front,(363,512,842,597)), "three-quarter": (quarter,(346,539,753,620)),
                "fold": (corner,fold)}[view]
    full = {"square-natural":(143,106,906,694),"rect-natural":(191,88,1043,672),"rect-pink":(227,86,1144,632)}[case]
    return {"front": (front,full), "three-quarter": (quarter,full),
            "fold": (corner,fold), "rim": (corner,rim)}[view]


def model_image(case, file, crop=None):
    from PIL import Image
    path = WORK / case / (file+".png")
    with Image.open(path) as im:
        expected = (1280,720) if file[0] == "f" and file[1:].isdigit() else (696,460)
        if im.size != expected or im.mode != "RGBA" or not im.getchannel("A").getbbox():
            raise ValueError(f"渲染为空或规格异常 {path}")
        im = im.crop(crop) if crop else im.copy()
    rgb = Image.new("RGB",im.size,"#D8D7D3")
    rgb.paste(im,mask=im.getchannel("A"))
    return rgb


def paired_views(case, view, catalog):
    from PIL import Image
    slug = SAMPLES[case][1]
    if view in ("top", "bottom"):
        if slug == SQUARE:
            file = "03-top" if view == "top" else "04-bottom"
            path = ROOT / f"src/assets/images/products/m18/{slug}/{file}.webp"
            with Image.open(path) as im:
                return [(im.convert("RGB"), f"同模样杯实拍  ·  M18 / {file}"),
                        (model_image(case,view),"Blender  ·  正投影")], "本段视频缺此视角。M18 同模样杯实拍供轮廓对照。"
        region = (642, 201, 1200, 578) if view == "top" else (48, 700, 614, 1077)
        with Image.open(catalog) as im:
            if im.size != (1254, 1254):
                raise ValueError("072 号目录稿尺寸应为 1254 × 1254")
            return [(im.convert("RGB").crop(region),"同规格目录图  ·  072 / 白色"),
                    (model_image(case,view),"Blender  ·  正投影")], "本段视频缺此视角。目录仅供轮廓参考，同模待核。"
    source = case
    if case == "square-lid" and view == "rim":
        source = "square-natural"
    idx, crop = video_selection(source,view)
    photo = video_image(source,idx).crop(crop).point(white_balance_lut())
    pair = [(photo, f"{'同模敞口' if source != case else '视频校色'}  ·  F{idx}"),
            (model_image(source,"f"+str(idx),crop),"Blender  ·  对齐视频")]
    notes = {"front": "中格匹配视频机位。右格显示杯身正投影。",
             "three-quarter": "中格匹配视频机位。右格显示方位与俯角各 45° 的杯身。",
             "fold": "两格沿原帧同一像素框裁切。浅折深度为影像近似。",
             "rim": "对照外卷和转角连续性。视频未拍卷边截面。"}
    if case == "square-lid":
        notes.update({"front": "左、中格只比盖裙下露出的杯身。右格为同模杯身正投影。",
                      "three-quarter": "左、中格只比可见杯身。右格为同模杯身的标准斜视。",
                      "fold": "只比较盖裙以下可见的外壁。",
                      "rim": "本段卷边被盖裙遮挡。这里引用同模敞口实拍和相应机位。"})
    if view in ("front","three-quarter"):
        pair.append((model_image(case,view),"Blender  ·  标准"+("正面" if view == "front" else "45°")))
    return pair, notes[view]


def board(case, catalog, font_path, color_checks):
    from PIL import Image, ImageDraw, ImageFont, ImageOps
    page = Image.new("RGB", (1750, 1400 if case != "square-lid" else 1220), "#F4F1EC")
    draw = ImageDraw.Draw(page)
    paper, ink, muted = "#FBFAF7", "#2B2926", "#675D51"
    font = lambda size: ImageFont.truetype(str(font_path), size)
    name, slug, *_ = SAMPLES[case]
    dims = ("底 65 × 65　口 85 × 85　高 35 mm　|　每角 5 折　|　卷边 2 × 2 mm" if slug == SQUARE else
            "底 80 × 40　口 110 × 65　高 40 mm　|　俯看每角 4 折，顺时针叠压　|　卷边 3 × 3 mm")
    draw.text((30, 18), name + "  /  杯身六视角对照", fill=ink, font=font(35))
    draw.text((31, 75), dims, fill=muted, font=font(22))
    for i, (view, label) in enumerate(VIEWS):
        x, y = 30 + (i % 2) * 855, 134 + (i // 2) * 323
        draw.rectangle((x, y, x + 835, y + 306), fill=paper)
        draw.text((x + 13, y + 6), label, font=font(23), fill=ink)
        panels,note = paired_views(case,view,catalog)
        cell = 810//len(panels)
        for j, (picture,caption) in enumerate(panels):
            bx, by = x + 13 + j * cell, y + 45
            tw = cell-5
            draw.rectangle((bx, by, bx + tw-1, by + 182), fill="#D8D7D3")
            tile = ImageOps.contain(picture, (tw,183), Image.Resampling.LANCZOS)
            page.paste(tile, (bx + (tw-tile.width)//2, by + (183-tile.height)//2))
            draw.text((bx+1,y+233),caption,font=font(17),fill=muted)
        draw.text((x + 14, y + 270), note, font=font(18), fill=ink)
    footer = {"rect-pink": "外壁和内壁分别取 F153 的外侧粉印和内侧白纸，经白平衡校正。卷边沿用内纸浅色，外底沿用外壁色，均待实物核对。",
              "rect-natural": "棕色依据本色纸样杯视频。072 号白色长方杯目录稿标注同规格 PET 淋膜纸，无法核实与视频为同一只样杯。",
              "square-natural": "棕色依据本色样杯视频。俯视和仰视引用 M18 同模样杯实拍，核对外形与底面边界。",
              "square-lid": "视频全程合盖。仅比较可见杯身。俯视和仰视引用 M18 同模样杯实拍，供轮廓对照。"}
    draw.text((31, 1121), footer[case], font=font(20), fill=ink)
    radius_note = "方杯口、底圆角由同模实拍估测。" if slug == SQUARE else "杯口圆角由照片估测，杯底圆角沿用预览近似值。"
    draw.text((31, 1153), "实拍副本以 F153 未印内壁校正色偏，保留白纸原亮度。"+radius_note, font=font(17), fill=muted)
    if case == "square-lid":
        draw.text((31,1180),"透明盖遮光，定量校色采用同模敞口视频；本板只核对可见杯身。",font=font(17),fill=muted)
    else:
        draw.text((31,1192),"平边漫反射色差  ·  CIEDE2000",font=font(23),fill=ink)
        draw.text((420,1196),"每处取三个 22 × 22 px 窗口，按各通道中位数比较。左色块为校色实拍，右色块为同机位渲染。",font=font(17),fill=muted)
        for i,row in enumerate(r for r in color_checks if r["case"] == case):
            x,y=33+(i%2)*852,1243+(i//2)*68
            for j,col in enumerate(("video","model")):
                draw.rectangle((x+j*53,y,x+j*53+50,y+45),fill=tuple(int(v) for v in row[col]))
            draw.text((x+118,y-3),f'F{row["frame"]}  {row["side"]}    ΔE00  {row["deltaE00"]:.2f}',font=font(20),fill=ink)
            coord="、".join(f"({xx}, {yy})" for xx,yy in row["windows"])
            draw.text((x+118,y+24),"原帧窗口左上角  "+coord,font=font(16),fill=muted)
    page.save(REVIEWS / f"blender-check-{case}.jpg", quality=89, optimize=True, subsampling=0)


def corner_board(font_path, color_checks):
    from PIL import Image, ImageDraw, ImageFont, ImageOps
    fg, muted = "#292723", "#62594E"
    page = Image.new("RGB",(1560,1580),"#F4F1EC")
    draw = ImageDraw.Draw(page)
    font = lambda size: ImageFont.truetype(str(font_path),size)
    draw.text((32,19),"转角压折与卷边  /  同视角对照",font=font(35),fill=fg)
    draw.text((33,74),"保留原帧作为取景索引。后两栏使用同一像素框和缩放比例，原纸与印刷层分别着色。",font=font(21),fill=muted)
    for x,label in [(34,"原始视频帧  ·  红框为比较范围"),(544,"视频局部  ·  白平衡校正"),(1043,"Blender 杯身  ·  对齐视频机位")]:
        draw.text((x,124),label,font=font(20),fill=fg)
    for i,(case,frame,crop,detail) in enumerate(SPECIAL):
        y=160+i*271
        pic=video_image(case,frame)
        context=pic.copy()
        ImageDraw.Draw(context).rectangle(crop,outline="#F75F42",width=6)
        positions=json.loads((WORK/case/"poses.json").read_text(encoding="utf8"))
        pose=next(x for x in positions if x["frame"]==frame)
        draw.rectangle((30,y,1530,y+258),fill="#FBFAF7")
        draw.text((40,y+6),f'{SAMPLES[case][0]}   F{frame}  ·  {frame/30:.2f} s     {detail}',font=font(21),fill=fg)
        for col,picture in enumerate([context, pic.crop(crop).point(white_balance_lut()), model_image(case,"f"+str(frame),crop)]):
            x=39+col*498
            draw.rectangle((x,y+43,x+487,y+222),fill="#D8D7D3")
            tile=ImageOps.contain(picture,(488,180),Image.Resampling.LANCZOS)
            page.paste(tile,(x+(488-tile.width)//2,y+43+(180-tile.height)//2))
        meta=(f'估计机位  方位 {pose["azimuth"]:.1f}°，俯角 {pose["elevation"]:.1f}°'
              f'      原帧裁切  ({crop[0]}, {crop[1]}) – ({crop[2]}, {crop[3]}) px')
        checks = [r for r in color_checks if r["case"]==case and r["frame"]==frame]
        if checks:
            meta += "       同帧平边 ΔE00  " + "  /  ".join(f'{r["side"]} {r["deltaE00"]:.2f}' for r in checks)
        draw.text((40,y+229),meta,font=font(16),fill=muted)
    draw.text((33,1530),"口沿和可见底边用于拟合机位。压折深浅、圆角和反光仍需工厂对实物核对。",font=font(18),fill=muted)
    page.save(REVIEWS/"blender-check-corners.jpg",quality=91,optimize=True,subsampling=0)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=("render", "boards"))
    ap.add_argument("--models", type=Path, default=ROOT / "public/models")
    ap.add_argument("--specs", type=Path, default=ROOT / "data/product-specs",
                    help="渲染所用的技术 JSON 目录；复核历史版本时与同版 GLB 配套使用")
    ap.add_argument("--out", type=Path, default=WORK, help="渲染输出目录")
    ap.add_argument("--colors-only", action="store_true", help="仅渲染量色用的四个已注册视频机位")
    ap.add_argument("--frames", type=int, nargs="+", help="仅渲染指定的已注册机位，以原视频帧号选择")
    ap.add_argument("--only", choices=tuple(SAMPLES))
    ap.add_argument("--catalog", type=Path)
    ap.add_argument("--font", type=Path)
    args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
    selected = [args.only] if args.only else list(SAMPLES)
    if args.action == "render":
        # 带盖样杯未露出卷边，单独重建此板也要备好作为辅证的同模敞口视图。
        render(args.models, ["square-natural", "square-lid"] if args.only == "square-lid" else selected,
               specs=args.specs, out_root=args.out, colors_only=args.colors_only, frames=args.frames)
    else:
        needs_catalog = any(SAMPLES[c][1] == RECT for c in selected)
        if not args.font or (needs_catalog and not args.catalog):
            ap.error("审核图需要中文字体；长方杯另需 072 号原目录稿。")
        if needs_catalog and hashlib.sha256(args.catalog.read_bytes()).hexdigest() != (
            "ce23738d946250d338896fd9ff87c7df04a47354bbc85ad8d752d8e637d25512"
        ):
            ap.error("请使用 image-manifest.csv 对应 072 号记录的原始四视图，以复现裁切区域。")
        from m21_color_check import compare
        required = list(dict.fromkeys(selected + (["square-natural"] if "square-lid" in selected else [])))
        for case in required:
            meta = json.loads((WORK/case/"review-source.json").read_text(encoding="utf8"))
            model = args.models / meta["model"]
            spec = json.loads((ROOT/f"data/product-specs/{SAMPLES[case][1]}.json").read_text(encoding="utf8"))
            if (meta.get("paperColorReview") != 3 or meta.get("colorsOnly") or meta["sha256"] != hashlib.sha256(model.read_bytes()).hexdigest()
                or meta["colors"] != spec["colors"]):
                ap.error("审核渲染与当前 GLB / 显示色不一致，请先重新渲染。")
        checks = compare(WORK,required)
        for case in selected:
            board(case, args.catalog, args.font, checks)
        if not args.only:
            corner_board(args.font, checks)
