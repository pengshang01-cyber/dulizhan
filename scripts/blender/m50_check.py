"""Read back each exported GLB, measure the base, and project the square onto the M32 tracing."""
import json
import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "data-import/local/M50"
TRACES = ROOT / "scripts/models/m32/square_leaf_contours.json"
# Only measures supported by the factory sheet are used as acceptance targets.
TARGETS = {
    "round": {"baseX": 50, "baseY": 50, "width": 68, "depth": 68, "height": 39},
    "square": {"baseX": 45, "baseY": 45, "height": 25},
    "fire": {"baseX": 50, "baseY": 50},
}


def span(points, axis):
    vals = [p[axis] for p in points]
    return round(max(vals) - min(vals), 3)


def read_back(file, key, phase):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(file))
    objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    points, triangles = [], []
    for ob in objects:
        start = len(points)
        mesh = ob.data
        points.extend([tuple(1000*x for x in (ob.matrix_world @ v.co)) for v in mesh.vertices])
        mesh.calc_loop_triangles()
        triangles.extend([[start+i for i in tri.vertices] for tri in mesh.loop_triangles])
    bottom = min(p[2] for p in points)
    foot = [p for p in points if p[2]-bottom < .01]
    dimensions = dict(baseX=span(foot, 0), baseY=span(foot, 1), width=span(points,0),
                      depth=span(points,1), height=span(points,2))
    if key == "square":
        trace = next(x for x in json.loads(TRACES.read_text("utf-8-sig")) if x["row"] == 104)
        tilt = math.radians(trace["tilt"])
        # M32's actual camera calibration in the 500 px traced crop, unchanged.
        assert trace["angle"] == 0
        scale = trace["pixelsPerMm"]
        cx, cy = trace["originPx"]
        xy = [[round(cx+scale*x,3), round(cy-scale*(math.cos(tilt)*y-math.sin(tilt)*z),3)]
              for x,y,z in points]
        (WORK / "render" / f"square-{phase}-projection.json").write_text(
            json.dumps({"xy":xy,"triangles":triangles},separators=(",",":")),encoding="utf-8")
    errors = {k:round(abs(dimensions[k]-v),3) for k,v in TARGETS[key].items()}
    assert max(errors.values()) <= 1, (key,dimensions,errors)
    return {"sizeBytes":file.stat().st_size,"vertices":len(points),"triangles":len(triangles),
            "dimensionsMm":dimensions,"confirmedErrorsMm":errors}


if __name__ == "__main__":
    report = {}
    for key in TARGETS:
        report[key] = {}
        for phase in ("before","after"):
            source = WORK / "backups" / f"{key}-source.glb" if phase == "before" else (
                ROOT / "docs/reviews/M50/models" / f"{key}.glb")
            report[key][phase] = read_back(source,key,phase)
        cap = 400000 if key=="fire" else 1000000
        assert report[key]["after"]["sizeBytes"] <= cap
    (WORK / "render/measurements.json").write_text(json.dumps(report,indent=2),encoding="utf8")
    print(json.dumps(report))
