"""把 M21 已核对的纸片分区提供给浏览器。坐标单位为 mm，原点移到纸片中心。"""
import json
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "scripts/blender"))
from corner_print_layout import PrintLayout


def compact(points, center):
    # 跳过共线点，保留转角；与 512 点原图的最大距离不超过 0.025 mm。
    def reduce_line(line):
        a, b = line[0], line[-1]
        dx, dy = b[0] - a[0], b[1] - a[1]
        denom = dx*dx + dy*dy
        distances = []
        for x, y in line:
            t = max(0, min(1, ((x-a[0])*dx+(y-a[1])*dy)/denom)) if denom else 0
            distances.append((x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2)
        split = distances.index(max(distances))
        if distances[split] <= .025**2:
            return [a, b]
        return reduce_line(line[:split+1])[:-1] + reduce_line(line[split:])
    closed = reduce_line([*points, points[0]])[:-1]
    return " ".join(",".join(f"{v-c:.3f}" for v,c in zip(point,center)) for point in closed)


for shape in ("square", "rectangular"):
    slug = f"pet-coated-{shape}-rolled-rim-cups"
    spec = json.loads((root / f"data/product-specs/{slug}.json").read_text(encoding="utf8"))
    variant = next(v for v in spec["variants"] if v["id"] == spec["blank"]["variant"])
    layout = PrintLayout(spec, variant).diagram(spec, variant)
    data = {key: [compact(poly, layout["center"]) for poly in layout[key]] for key in ("bands","folds")}
    folder = root / "src/data/customizer"
    folder.mkdir(exist_ok=True)
    (folder / f"{shape}.json").write_text(json.dumps(data, indent=2)+"\n", encoding="utf8")
    for lang in ("en","zh"):
        for ext in ("svg","pdf"):
            name = f"{shape}-blank-{lang}.{ext}"
            shutil.copyfile(root / "docs/reviews/M21/templates" / name, root / "public/product-media" / slug / name)
