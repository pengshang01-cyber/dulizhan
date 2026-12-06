"""Round rolled-rim samples. All paper measurements remain in the catalog records."""
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PET = "pet-coated-round-rolled-rim-baking-cups"


@lru_cache(maxsize=1)
def profiles():
    path = ROOT / "data/model-references/round-rolled-rim.json"
    return json.loads(path.read_text(encoding="utf-8"))["specs"]


def profile_for(variant):
    plan = variant.get("pleatPlan") or {}
    if plan.get("group") == "rolled" and plan.get("sourceKind") == "factory-spec":
        return profiles().get(plan.get("referenceSpec"))
    return None


@lru_cache(maxsize=1)
def paper_white():
    path = ROOT / "data/product-specs" / (PET + ".json")
    return json.loads(path.read_text(encoding="utf-8"))["basePaper"]["white"]["hex"]


def appearance_for(record, profile):
    if record["slug"] != PET or profile is None:
        return record["appearance"]
    return {**record["appearance"],
            "outside": profile.get("outer", paper_white()),
            "inside": profile.get("inner", paper_white())}
