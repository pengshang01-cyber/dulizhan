"""用原照片手描的杯口线，核对船型和长方形粗模；不把同款参考照当同规格的证明。

从仓库根目录运行 python scripts/models/m32/boat-rect/compare.py。先用 intake.py 复制原图。
依赖 Pillow、NumPy 及仓库内的 meshoptimizer。轮廓点存在 outlines.csv。
"""
import csv
import json
import math
from pathlib import Path
import subprocess
from collections import defaultdict

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / "data-import/local/M32"
BOAT = "pet-coated-boat-cups"
RECT = "pet-coated-rectangular-cups"
# Catalogue row, reference photo, small camera roll of a near-overhead shot (degrees).
CASES = (
    (BOAT, 108, "07-18", 0), (BOAT, 109, "07-12", 1),
    (BOAT, 110, "07-19", -2), (BOAT, 112, "07-18", 0), (RECT, 114, "08-05", -2)
)


def standardized_photo(path):
    # Fixed coordinates used when inspecting the factory originals and tracing the rim.
    with Image.open(path) as source:
        photo = ImageOps.exif_transpose(source).convert("RGB")
    width, height = photo.size
    photo = photo.crop((int(width * .02), int(height * .06),
                        int(width * .98), int(height * .93)))
    portrait = photo.height > photo.width
    photo = photo.resize((580, 701 if portrait else 394), Image.Resampling.LANCZOS)
    if portrait:
        photo = photo.transpose(Image.Transpose.ROTATE_90)
    return photo.resize((photo.width * 2, photo.height * 2), Image.Resampling.LANCZOS)


def model_projection(model_path, prefix, angle):
    subprocess.run(["node", str(HERE / "decode.mjs"), str(model_path), str(prefix)],
                   cwd=ROOT, check=True)
    vertices = np.fromfile(f"{prefix}-v.bin", "<f4").reshape(-1, 3)
    normals = np.fromfile(f"{prefix}-n.bin", "<f4").reshape(-1, 3)
    triangles = np.fromfile(f"{prefix}-i.bin", "<u2").reshape(-1, 3)
    x, height, z = vertices.T
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    projected = np.column_stack((x*c - z*s, x*s + z*c))
    pixels = (projected - projected.min(axis=0)) * 10000 + 3
    size = tuple(np.ceil(np.ptp(projected, axis=0) * 10000).astype(int) + 6)
    mask, drawing = Image.new("L", size), Image.new("RGB", size, (244, 242, 238))
    silhouette, shaded = ImageDraw.Draw(mask), ImageDraw.Draw(drawing)
    for triangle in triangles[np.argsort(height[triangles].mean(axis=1))]:
        points = [tuple(point) for point in pixels[triangle]]
        silhouette.polygon(points, fill=255)
        illumination = min(1, abs(normals[triangle].mean(axis=0) @ [-.42, .72, -.46]))
        tone = int(155 + 88 * illumination)
        shaded.polygon(points, fill=(tone, int(tone*.95), int(tone*.86)))
    return mask, drawing


def overlap(a, b):
    return float(np.logical_and(a, b).sum()) / np.logical_or(a, b).sum()


def fit(target, model, initial_scale):
    """One common scale and an XY translation. No aspect, contour or camera fitting."""
    width, height = target.size
    small_size = (width//4, height//4)
    actual = np.asarray(target.resize(small_size, Image.Resampling.NEAREST)) > 0
    best_score, transform = -1, None
    for scale in initial_scale * np.linspace(.83, 1.22, 61):
        size = tuple(max(1, round(side*scale/4)) for side in model.size)
        stamp = model.resize(size, Image.Resampling.NEAREST)
        for dx in range(-3, 4):
            for dy in range(-4, 5):
                position = ((small_size[0]-size[0])//2+dx, (small_size[1]-size[1])//2+dy)
                canvas = Image.new("L", small_size)
                canvas.paste(stamp, position)
                score = overlap(actual, np.asarray(canvas) > 0)
                if score > best_score:
                    best_score, transform = score, (scale, dx*4, dy*4)
    scale, dx, dy = transform
    size = tuple(round(side*scale) for side in model.size)
    position = (round((width-size[0])/2+dx), round((height-size[1])/2+dy))
    if min(position) < 0 or position[0]+size[0] > width or position[1]+size[1] > height:
        raise ValueError("Comparison canvas would clip the model")
    result = Image.new("L", target.size)
    result.paste(model.resize(size, Image.Resampling.NEAREST), position)
    iou = overlap(np.asarray(target) > 0, np.asarray(result) > 0)
    return size, position, result, iou


def compare(row, source, model_path, angle, points):
    photo = standardized_photo(source)
    xs, ys = zip(*points)
    padding = 200
    left, top = min(xs)-padding, min(ys)-padding
    photo = photo.crop((left, top, max(xs)+padding, max(ys)+padding))
    outline = Image.new("L", photo.size)
    ImageDraw.Draw(outline).polygon([(x-left, y-top) for x, y in points], fill=255)
    model, shaded = model_projection(model_path, WORK/"boats"/str(row), angle)
    size, position, fitted, iou = fit(outline, model, (max(xs)-min(xs))/model.width)

    render = Image.new("RGB", photo.size, (248, 247, 244))
    render.paste(shaded.resize(size, Image.Resampling.LANCZOS), position,
                 model.resize(size, Image.Resampling.LANCZOS))
    overlay = photo.copy()
    for mask, color in [(outline, (12,146,84)), (fitted, (202,37,91))]:
        outer = np.asarray(mask.filter(ImageFilter.MaxFilter(5))).astype(int)
        inner = np.asarray(mask.filter(ImageFilter.MinFilter(5))).astype(int)
        border = Image.fromarray(np.clip(outer-inner, 0, 255).astype("uint8"))
        overlay.paste(color, (0, 0, *photo.size), border)

    y, x = np.where(np.logical_or(np.asarray(outline), np.asarray(fitted)))
    bounds = (max(0, x.min()-14), max(0, y.min()-14),
              min(photo.width, x.max()+15), min(photo.height, y.max()+15))
    for name, image in [("photo", photo), ("model", render), ("overlay", overlay)]:
        image = image.crop(bounds)
        image.thumbnail((900, 680), Image.Resampling.LANCZOS)
        image.save(WORK / "compare" / f"{row}-{name}.png", optimize=True)
    return round(iou, 4)


def main():
    (WORK / "boats").mkdir(parents=True, exist_ok=True)
    (WORK / "compare").mkdir(exist_ok=True)
    index = {r["id"]:r for r in json.loads((WORK/"index.json").read_text(encoding="utf8"))}
    outlines = defaultdict(list)
    with (HERE / "outlines.csv").open(encoding="utf8") as file:
        for point in csv.DictReader(file):
            outlines[point["photo"]].append((int(point["x"]), int(point["y"])))
    rows = []
    for slug, row, photo_id, angle in CASES:
        catalog = json.loads((ROOT/"data/product-specs/catalog"/f"{slug}.json").read_text(encoding="utf8"))
        url = next(v["url"] for v in catalog["variants"] if v["row"] == row)
        source = ROOT / index[photo_id]["file"]
        iou = compare(row, source, ROOT/"public"/url.lstrip("/"), angle, outlines[photo_id])
        rows.append(dict(row=row, reference=photo_id, iou=iou))
        print(f"{row}  {photo_id}  {iou:.4f}")
    (WORK/"boats/registration.json").write_text(json.dumps(rows, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
