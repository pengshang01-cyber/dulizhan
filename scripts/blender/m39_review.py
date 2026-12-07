"""Render the selected round-cup sizes using the same inspection lights as the 5039."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
from review import studio, render_camera_views

parser = argparse.ArgumentParser()
parser.add_argument("--only", choices=("3830", "4435", "6040", "8928"))
parser.add_argument("--out", type=Path, required=True)


def render(args):
    slug = "pet-coated-round-rolled-rim-baking-cups"
    catalog = json.loads((ROOT / "data/product-specs/catalog" / (slug + ".json")).read_text(encoding="utf-8"))
    elevations = {"3830": 34.5, "4435": 28, "6040": 28, "8928": 29}
    for variant in catalog["variants"]:
        code = variant["id"]
        if code not in elevations or (args.only and args.only != code):
            continue
        path = ROOT / "data-import/local/series/raw-models" / slug / (code + ".glb")
        scene, camera = studio(path)
        diameter = variant["listedMm"]["topDiameter"] / 1000
        height = variant["listedMm"]["height"] / 1000
        scene.cycles.samples = 14
        scene.render.resolution_x, scene.render.resolution_y = 540, 460
        out = (ROOT / args.out / code).resolve()
        out.mkdir(parents=True, exist_ok=True)
        views = [
            ("video", (8, elevations[code]), (0, 0, .49), diameter * 1.23),
            ("bottom", (12, -63), (0, 0, .39), diameter * 1.22),
            ("paper-edge", (-14, 16), (.11, -.38, .89), diameter * .52),
        ]
        # F40 shows the near rim enlarged by the close phone camera. Its two
        # rim axes and the apparent foot width give a distance of about 115 mm.
        distances = {"video": .115} if code == "3830" else {}
        render_camera_views(scene, camera, "round-rolled-rim", (diameter, diameter, height),
                            views, out, camera_distances=distances)


if __name__ == "__main__":
    render(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
