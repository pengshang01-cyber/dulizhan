"""只有能与该规格对应且已通过照片核对的模型，才修改目录资料。"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RECORD = ROOT / "data-import/m32-photo-review.json"


def photo_rows():
    return {s["row"]: s for g in json.loads(RECORD.read_text(encoding="utf-8"))
            for s in g["specs"]}


def apply_photo_review(variant, spec):
    if not spec or not spec["passed"]:
        return
    if not (spec["match"] and spec["photo"] and .92 <= spec["iou"] <= 1 and spec["foldCount"] > 0):
        raise ValueError(f'未通过照片复查：{spec["row"]}')
    v = variant
    v["modelLevel"] = "refined"
    v["modelMm"] = dict(spec["modelMm"])
    v["pleats"] = spec["foldCount"]
    v["photoModel"] = {"photo": spec["photo"], "count": spec["foldCount"], "iou": spec["iou"]}
    if "listedPlane" in spec:
        v["photoModel"]["listedPlane"] = spec["listedPlane"]
    v["estimated"] = spec["estimated"]
    v["missing"] = [spec["missing"]] if spec.get("missing") else []
    if v.get("pleatPlan"):
        v["pleatPlan"].update(count=v["pleats"], sourceKind="factory-photo",
                              factorySource="工厂拍摄，见 M32 照片核对记录",
                              basis=spec["folds"], hasSizeEvidence=True)
