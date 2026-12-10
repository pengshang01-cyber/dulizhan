"""给重跑的历史出图记录补上当前材料表的依据。"""
import csv
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


@lru_cache(maxsize=1)
def entries():
    with (ROOT / "docs/reviews/M52/逐行依据.csv").open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def material_basis(slug):
    matches = [item for item in entries() if item["网址名"] == slug]
    if not matches:
        raise ValueError("请先运行 npm run materials:check，再核对这个产品：" + slug)
    source = json.loads((ROOT / "data-import/materials-source.json").read_text("utf-8"))
    rows = "、".join(item["产品规格行号"] for item in matches)
    materials = "、".join(dict.fromkeys(item["材料库行号"] for item in matches))
    return f'{source["file"]} · 产品规格 {rows}；材料库 {materials}（产品层面，花色见逐行依据）'
