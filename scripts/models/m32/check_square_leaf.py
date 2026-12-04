"""从工厂原照副本和本次模型重画方杯、树叶杯的审核图。需要 Pillow、NumPy。"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

from square_leaf import photo_mesh

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / "data-import/local/M32"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


class ReviewMesh:
    """按 photo_mesh 构造的相同面顺序记录模型；审核图按毫米作图。"""

    def __init__(self):
        self.verts = []
        self.faces = []

    def vertex(self, x, y, z):
        self.verts.append((x, y, z))
        return len(self.verts) - 1

    def bridge(self, lower, upper, material):
        for i in range(len(lower)):
            self.faces.append((lower[i-1], lower[i], upper[i], upper[i-1]))

    def cap(self, ring, material, reverse=False):
        self.faces.append(tuple(reversed(ring)) if reverse else tuple(ring))


def compare(entry, spec, source, output):
    row = entry["row"]
    with Image.open(source) as original:
        photo = ImageOps.exif_transpose(original).convert("RGB").crop(entry["crop"])
    photo.thumbnail((500, 500))
    observed = Image.new("1", photo.size)
    path = [tuple(map(float, point.split())) for point in entry["outline"].split(",")]
    ImageDraw.Draw(observed).polygon(path, fill=1)

    mesh = photo_mesh({"row": row, "modelMm": spec["modelMm"]}, ReviewMesh)
    points = np.asarray(mesh.verts)
    x, y, z = points.T
    angle, tilt = np.deg2rad([entry["angle"], entry["tilt"]])
    depth = np.sin(tilt) * y + np.cos(tilt) * z
    vertical = np.cos(tilt) * y - np.sin(tilt) * z
    projected = np.column_stack((
        np.cos(angle) * x + np.sin(angle) * vertical,
        np.sin(angle) * x - np.cos(angle) * vertical,
    ))
    pixels = projected * entry["pixelsPerMm"] + np.asarray(entry["originPx"])
    surface = Image.new("RGB", photo.size, "#f1efea")
    silhouette = Image.new("1", photo.size)
    shade, mask = ImageDraw.Draw(surface), ImageDraw.Draw(silhouette)
    light = np.array([-.32, .48, .816])
    light /= np.linalg.norm(light)
    for face in sorted(mesh.faces, key=lambda f: depth[list(f)].mean()):
        nodes = list(face)
        vertices = points[nodes]
        normal = np.cross(vertices[1] - vertices[0], vertices[-1] - vertices[0])
        normal /= max(np.linalg.norm(normal), 1e-8)
        color = int(135 + 99 * abs(light @ normal)) if len(face) == 4 else 229
        polygon = [tuple(p) for p in pixels[nodes]]
        shade.polygon(polygon, fill=(color, min(255, color+1), max(0, color-4)))
        mask.polygon(polygon, fill=1)

    def border(image, width):
        gray = image.convert("L")
        return np.asarray(gray.filter(ImageFilter.MaxFilter(width))) != np.asarray(
            gray.filter(ImageFilter.MinFilter(width)))

    marked = np.asarray(photo).copy()
    marked[border(observed, 5)] = [18, 114, 203]
    marked[border(silhouette, 3)] = [208, 59, 36]
    photo.save(output / f"{row}-photo.png")
    surface.save(output / f"{row}-model.png")
    Image.fromarray(marked).save(output / f"{row}-overlay.png")
    real, model = np.asarray(observed), np.asarray(silhouette)
    return np.sum(real & model) / np.sum(real | model)


if __name__ == "__main__":
    source_by_id = {f["id"]: ROOT / f["file"] for f in read(WORK / "index.json")}
    reviews = read(ROOT / "data-import/m32-photo-review.json")
    specs = {s["row"]: s for group in reviews for s in group["specs"]}
    entries = read(Path(__file__).with_name("square_leaf_contours.json"))
    output = WORK / "compare"
    output.mkdir(parents=True, exist_ok=True)
    for entry in entries:
        score = compare(entry, specs[entry["row"]], source_by_id[entry["photo"]], output)
        print(f"{entry['row']}: {score:.4f}")
