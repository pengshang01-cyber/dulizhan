"""Recheck the two M32 round/triangle silhouettes against an actual GLB.

From the repository root, after placing the factory files in the local index:
    python scripts/models/m32/check-round-triangle.py 101
    python scripts/models/m32/check-round-triangle.py 95 --model path/to/candidate.glb

The 95 candidate has ambiguous size evidence and is never published by this tool.
Provide --photo path/to/original.jpg to use the photographer's copy directly.
Pillow, NumPy, Node and the repository's meshoptimizer package are required.
"""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LOCAL = ROOT / "data-import/local/M32"
TRACES = json.loads((HERE / "round-triangle-traces.json").read_text(encoding="utf-8"))
CONFIG = {
    95: {
        "photo": "02-09",
        "target": (1300, 975),
        "crop": (155, 311, 402, 469),
        "elevation": 7,
        "offset": (0, 0),
    },
    101: {
        "photo": "03-07",
        "source_crop": (790, 1370, 2620, 2470),
        "target": (1500, 902),
        "crop": (2, 2, 1490, 898),
        "elevation": 79,
        "offset": (-8, 0),
    },
}


def photograph(row, path):
    config = CONFIG[row]
    if path is None:
        index = json.loads((LOCAL / "index.json").read_text(encoding="utf-8"))
        path = ROOT / next(entry["file"] for entry in index if entry["id"] == config["photo"])
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
    expected_size = (4096, 3072) if row == 95 else (3072, 4096)
    if image.size != expected_size:
        raise ValueError(f"Use the original {config['photo']} photo: expected {expected_size}")
    if "source_crop" in config:
        image = image.crop(config["source_crop"])
    image = image.resize(config["target"], Image.Resampling.LANCZOS)
    mask = Image.new("1", image.size)
    # These points were marked on the photograph independently of the mesh.
    ImageDraw.Draw(mask).polygon([tuple(p) for p in TRACES[str(row)]], fill=1)
    image, mask = image.crop(config["crop"]), mask.crop(config["crop"])
    scale = 620 / max(image.size)
    size = tuple(round(n * scale) for n in image.size)
    return image.resize(size, Image.Resampling.LANCZOS), mask.resize(size, Image.Resampling.NEAREST)


def render_mesh(size, xy, depth, faces, colors):
    """Rasterize triangles at pixel centres. Nearest surfaces hide deeper ones."""
    z_buffer = np.full((size[1], size[0]), np.inf)
    result = np.full((size[1], size[0], 3), [250, 248, 245], dtype=np.uint8)
    for indices, color in zip(faces, colors):
        corners = xy[indices]
        left, top = np.maximum(0, np.floor(corners.min(axis=0)).astype(int))
        right, bottom = np.minimum(np.array(size) - 1, np.ceil(corners.max(axis=0)).astype(int))
        if left > right or top > bottom:
            continue
        (x1, y1), (x2, y2), (x3, y3) = corners
        denominator = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3)
        if abs(denominator) < 1e-12:
            continue
        yy, xx = np.ogrid[top:bottom+1, left:right+1]
        xx, yy = xx + 0.5, yy + 0.5
        a = ((y2 - y3) * (xx - x3) + (x3 - x2) * (yy - y3)) / denominator
        b = ((y3 - y1) * (xx - x3) + (x1 - x3) * (yy - y3)) / denominator
        c = 1 - a - b
        z1, z2, z3 = depth[indices]
        z = a * z1 + b * z2 + c * z3
        current = z_buffer[top:bottom+1, left:right+1]
        visible = (a >= -1e-8) & (b >= -1e-8) & (c >= -1e-8) & (z < current)
        current[visible] = z[visible]
        result[top:bottom+1, left:right+1][visible] = color
    return Image.fromarray(result), Image.fromarray(np.isfinite(z_buffer))


def projected(row, target, vertices, faces):
    config = CONFIG[row]
    elevation = np.deg2rad(config["elevation"])
    horizontal = np.array([1.0, 0, 0])
    vertical = np.array([0, -np.sin(elevation), -np.cos(elevation)])
    depth_axis = np.cross(horizontal, vertical)
    xy = np.column_stack((vertices @ horizontal, vertices @ vertical))
    left, top, right, bottom = target.getbbox()
    # One scale factor for both directions plus translation. No silhouette warp.
    scale = (right - left - 1) / np.ptp(xy[:, 0])
    centre = np.array([(right + left - 1) / 2, (bottom + top - 1) / 2])
    xy = (xy - (xy.min(axis=0) + xy.max(axis=0)) / 2) * scale + centre + config["offset"]
    normals = np.cross(vertices[faces[:, 1]] - vertices[faces[:, 0]],
                       vertices[faces[:, 2]] - vertices[faces[:, 0]])
    normals /= np.maximum(np.linalg.norm(normals, axis=1), 1e-9)[:, None]
    lighting = 0.73 + 0.25 * np.maximum(0, normals @ np.array([-0.48, -0.37, 0.80]))
    colors = np.uint8(np.array([240, 231, 204]) * lighting[:, None])
    return render_mesh(target.size, xy, vertices @ depth_axis, faces, colors)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("row", type=int, choices=CONFIG)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--photo", type=Path)
    parser.add_argument("--output", type=Path, default=LOCAL / "recheck")
    args = parser.parse_args()
    if not args.model and args.row == 95:
        parser.error("Row 95 is an unpublished candidate; provide its GLB via --model.")
    model = args.model or ROOT / "public/models/catalog/pet-coated-triangular-cups/125x75x30-mm.glb"
    photo, observed = photograph(args.row, args.photo)
    with tempfile.TemporaryDirectory() as temp:
        mesh_file = Path(temp) / "vertices.json"
        subprocess.run(["node", str(HERE / "read-review-mesh.mjs"), str(model), str(mesh_file)], check=True)
        mesh = json.loads(mesh_file.read_text(encoding="utf-8"))
    drawing, calculated = projected(args.row, observed, np.asarray(mesh["v"]), np.asarray(mesh["f"]))
    real, rendered = np.asarray(observed), np.asarray(calculated)
    iou = np.count_nonzero(real & rendered) / np.count_nonzero(real | rendered)
    overlay = photo.copy()
    for mask, color in ((observed, (20, 91, 211)), (calculated, (237, 97, 12))):
        gray = mask.convert("L")
        outside = np.asarray(gray.filter(ImageFilter.MaxFilter(5)))
        inside = np.asarray(gray.filter(ImageFilter.MinFilter(3)))
        overlay.paste(color, mask=Image.fromarray(np.uint8(outside > inside) * 255))
    args.output.mkdir(parents=True, exist_ok=True)
    for label, image in (("photo", photo), ("model", drawing), ("overlay", overlay),
                         ("photo-mask", observed), ("render-mask", calculated)):
        image.save(args.output / f"{args.row}-{label}.png")
    print(f"{args.row}  {CONFIG[args.row]['photo']}  IoU {iou:.5f}  {model.stat().st_size} bytes")


if __name__ == "__main__":
    main()
