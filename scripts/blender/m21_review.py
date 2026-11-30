"""用 Blender 在最终杯身上拍六个角度，再用本地原视频帧生成工厂校核图。

在项目根目录分别执行 Blender -b --python scripts/blender/m21_review.py --
render，以及 python scripts/blender/m21_review.py
boards --catalog <四视图_072_长方形卷口杯_批量20260911.png> --font <中文字体>。
"""
import argparse
import hashlib
import json
import sys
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
                   (400, 383, 700, 590), (350, 325, 760, 500)),
    "rect-natural": ("长方形卷口杯本色", RECT, 24, 168, 168,
                     (567, 384, 867, 624), (523, 327, 920, 489)),
    "rect-pink": ("长方形卷口杯白底印粉色", RECT, 22, 153, 153,
                  (735, 355, 1050, 600), (696, 302, 1090, 465)),
}
VIEWS = [("front", "正面"), ("three-quarter", "45° 斜视"), ("top", "俯视"),
         ("bottom", "仰视"), ("fold", "转角压折"), ("rim", "卷边")]


def render(models, selected):
    import bpy
    sys.path.insert(0, str(Path(__file__).parent))
    from review import render_camera_views, studio

    for key in sorted({appearance(case) for case in selected}):
        slug = SAMPLES[key][1]
        spec = json.loads((ROOT / f"data/product-specs/{slug}.json").read_text(encoding="utf8"))
        variant_id = spec["photographedVariant"]["value"]
        variant = next(item for item in spec["variants"] if item["id"] == variant_id)
        g = variant["body"]["geometry"]
        w, d, h = (g[key]["value"] * .001 for key in ("topLengthMm", "topWidthMm", "heightMm"))
        scene, camera = studio((models / slug / (variant_id + ".glb")).resolve())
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
        # GLB 的底面位于 z=0，长向为 x；按实际外包尺寸布置正交镜头。
        angle = 43 if slug == SQUARE else (34 if key == "rect-pink" else 58)
        top_width = max(w * 1.16, d * 1.70)
        views = [
            ("front", (0, 0), (0, 0, .5), w * 1.15),
            ("three-quarter", (angle, 45), (0, 0, .53), w * (1.88 if slug == SQUARE else 1.72)),
            ("top", (0, 90), (0, 0, .5), top_width),
            ("bottom", (0, -90), (0, 0, .5), top_width),
            ("fold", (angle, 17), (.35, -.35, .49), w * (.60 if slug == SQUARE else .57)),
            ("rim", (angle, 26), (.36, -.36, .91), w * .47),
        ]
        out = WORK / key
        out.mkdir(parents=True, exist_ok=True)
        # 不让正对镜头的柔光箱倒影盖住正投影中的纸色、底面外界线。
        render_camera_views(scene, camera, spec["shape"], (w, d, h), views, out, direct_reflectors=False)


def appearance(case):
    return "square-natural" if case == "square-lid" else case


def reference(case, view, catalog):
    from PIL import Image
    name, slug, front, quarter, corner, fold_crop, rim_crop = SAMPLES[case]
    if view in ("top", "bottom"):
        if slug == SQUARE:
            file = "03-top" if view == "top" else "04-bottom"
            path = ROOT / f"src/assets/images/products/m18/{slug}/{file}.webp"
            with Image.open(path) as im:
                return im.convert("RGB"), f"同模样杯实拍  ·  M18 / {file}", "本段视频缺此视角。M18 同模样杯实拍供轮廓对照。"
        region = (642, 201, 1200, 578) if view == "top" else (48, 700, 614, 1077)
        with Image.open(catalog) as im:
            if im.size != (1254, 1254):
                raise ValueError("072 号目录稿尺寸应为 1254 × 1254")
            return im.convert("RGB").crop(region), "同规格目录图  ·  072 / 白色", "本段视频缺此视角。目录仅供轮廓参考，同模待核。"
    idx = {"front": front, "three-quarter": quarter, "fold": corner, "rim": corner}[view]
    frames = ROOT / "data-import/video-frames" / name
    path = next(p for p in frames.glob("*.jpg") if int(p.stem.split("-")[0][1:]) == idx)
    with Image.open(path) as im:
        if im.size != (1280, 720):
            raise ValueError(f"视频工作帧尺寸异常 {path}")
        crop = {"front": (90, 26, 1140, 692), "three-quarter": (70, 10, 1180, 713),
                "fold": fold_crop, "rim": rim_crop}[view]
        photo = im.convert("RGB").crop(crop)
    labels = {"front": "视频固定斜俯机位，取转至正面的近似角度。",
              "three-quarter": "视频拍摄俯角未标定，对照相邻两面与敞口轮廓。",
              "fold": "实拍为转角局部。折数依据工厂确认，折深为近似。",
              "rim": "对照外卷和转角连续性。视频未拍卷边截面。"}
    if case == "square-lid":
        labels.update({"three-quarter": "原片全程合盖。模型仅显示与敞口款同模的杯身。",
                       "fold": "盖裙遮住上缘，以下方可见的杯身折线作比较。",
                       "rim": "盖裙遮挡卷边。杯身模型的外卷以同模敞口款为依据。"})
    tag = "视频局部" if view in ("fold", "rim") else "视频原帧"
    return photo, f"{tag}  ·  F{idx} / {idx / 30:.2f} s", labels[view]


def board(case, catalog, font_path):
    from PIL import Image, ImageDraw, ImageFont, ImageOps
    page = Image.new("RGB", (1750, 1190), "#F4F1EC")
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
        photo, source, note = reference(case, view, catalog)
        path = WORK / appearance(case) / (view + ".png")
        with Image.open(path) as model:
            if model.size != (696, 460) or model.mode != "RGBA" or not model.getchannel("A").getbbox():
                raise ValueError(f"渲染为空或规格异常 {path}")
            render = Image.new("RGB", model.size, "#E4E0DB")
            render.paste(model, mask=model.getchannel("A"))
        for j, image in enumerate((photo, render)):
            # 原始纵横比不变；空余区域补底色，模型与照片独立取景。
            bx, by = x + 13 + j * 405, y + 45
            draw.rectangle((bx, by, bx + 399, by + 182), fill="#E4E0DB")
            tile = ImageOps.contain(image, (400, 183), Image.Resampling.LANCZOS)
            page.paste(tile, (bx + (400 - tile.width) // 2, by + (183 - tile.height) // 2))
        draw.text((x + 14, y + 233), source, font=font(18), fill=muted)
        draw.text((x + 420, y + 233), "Blender  ·  杯身", font=font(18), fill=muted)
        draw.text((x + 14, y + 270), note, font=font(18), fill=ink)
    footer = {"rect-pink": "外壁与内壁分别取 F44 的外侧粉印和内侧白纸作屏幕近似色。印花细节无法辨认。卷边沿用内纸浅色，外底沿用外壁色，均待实物核对。",
              "rect-natural": "棕色依据本色纸样杯视频。072 号白色长方杯目录稿标注同规格 PET 淋膜纸，无法核实与视频为同一只样杯。",
              "square-natural": "棕色依据本色样杯视频。俯视和仰视引用 M18 同模样杯实拍，核对外形与底面边界。",
              "square-lid": "视频全程合盖。仅比较可见杯身。俯视和仰视引用 M18 同模样杯实拍，供轮廓对照。"}
    draw.text((31, 1121), footer[case], font=font(20), fill=ink)
    draw.text((31, 1153), "杯口与杯底外圆角半径均未实测。各格为独立取景，尺度和照明不同。", font=font(17), fill=muted)
    page.save(REVIEWS / f"blender-check-{case}.jpg", quality=89, optimize=True, subsampling=0)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=("render", "boards"))
    ap.add_argument("--models", type=Path, default=ROOT / "public/models")
    ap.add_argument("--only", choices=tuple(SAMPLES))
    ap.add_argument("--catalog", type=Path)
    ap.add_argument("--font", type=Path)
    args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
    selected = [args.only] if args.only else list(SAMPLES)
    if args.action == "render":
        render(args.models, selected)
    else:
        needs_catalog = any(SAMPLES[c][1] == RECT for c in selected)
        if not args.font or (needs_catalog and not args.catalog):
            ap.error("审核图需要中文字体；长方杯另需 072 号原目录稿。")
        if needs_catalog and hashlib.sha256(args.catalog.read_bytes()).hexdigest() != (
            "ce23738d946250d338896fd9ff87c7df04a47354bbc85ad8d752d8e637d25512"
        ):
            ap.error("请使用 image-manifest.csv 对应 072 号记录的原始四视图，以复现裁切区域。")
        for case in selected:
            board(case, args.catalog, args.font)
