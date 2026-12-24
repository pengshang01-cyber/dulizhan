"""从工厂确认表整理每个规格，并把建模依据留在仓库。"""
from pathlib import Path
from collections import defaultdict, Counter
import json
import os
from catalog_shapes import FAMILIES, family, make_variant, appearance

ROOT=Path(__file__).resolve().parents[2]
WORK=ROOT/"data-import/local/series"
OUTPUT=ROOT/"data/product-specs/catalog"

def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def save(path,value):
    if path.exists() and read(path)==value:
        return
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+"\n",encoding="utf8")

def prepare():
    # 样板只更新指定行；单独核对全表时只在不入库的工作目录写出方案。
    plan_only=os.environ.get("M311_PLAN_ONLY")=="1"
    requested=os.environ.get("M311_PILOT_ROWS","")
    pilot_rows={int(value) for value in requested.split(",")} if requested and not plan_only else set()
    from m32.catalog_update import photo_rows, apply_photo_review
    from factory_photos_dec7 import apply_factory_observations
    reviewed=photo_rows()
    written=read(ROOT/"data-import/factory-answers-2026-12-07.json")
    revised_names={name for group in written["materials"] for name in group["products"]}
    rows=read(WORK/"catalog-rows.json")
    if pilot_rows.difference(row["row"] for row in rows):
        raise ValueError("样板行号不在工厂确认表内")
    groups=defaultdict(list)
    for row in rows:
        groups[row["name"]].append(row)
    records=[]
    for path in sorted((ROOT/"src/content/products").glob("*.json")):
        p=read(path)
        slug=p["slug"]
        # 停产的，和确认表里没有的，都不建模。
        if slug in {"window-cake-boxes", "mini-rectangular-paper-boxes", "paper-sushi-boxes",
                    "crown-baking-cups", "rectangular-paper-liners", "retail-packed-cupcake-liners"}:
            groups.pop(p["title"]["zh"], None)
            continue
        source=groups.pop(p["title"]["zh"])
        cat=p["category"].removesuffix(".json")
        f=family(cat,slug)
        variants=[]
        ids=set()
        out=OUTPUT/(slug+".json")
        existing={v["row"]:v for v in read(out)["variants"]} if pilot_rows and out.exists() else {}
        for row,size in zip(source,p["sizes"],strict=True):
            selected=not pilot_rows or row["row"] in pilot_rows
            if not selected and row["row"] in existing:
                v=existing[row["row"]]
                variants.append(v)
                ids.add(v["id"])
                continue
            v=make_variant(row,p,size,f,rebuild_pleats=selected)
            if v["id"] in ids:
                v["id"]+="-row-"+str(row["row"])
            ids.add(v["id"])
            stock=row["refined"]
            v["url"]=f"/models/{'' if stock else 'catalog/'}{slug}/{v['id']}.glb"
            apply_photo_review(v,reviewed.get(v["row"]))
            apply_factory_observations(v)
            variants.append(v)
        record={"slug":slug,"product":p["title"],"category":cat,"categoryName":source[0]["category"],
            "published":not p.get("draft",False),"family":f,"familyName":FAMILIES[f],
            "source":"data-import/confirmed-materials-2026-12.xlsx · 产品规格","material":source[0]["material"],
            "appearance":appearance(p,source[0]),"variants":variants}
        if p["title"]["zh"] in revised_names:
            record["materialSource"]=written["source"]
        if cat=="pet-coated-baking-cups":
            record["dimensionBasis"]={"source":"工厂确认，2026-12-06","lengthWidth":"base","round":"base diameter × height"}
        if not plan_only and (not pilot_rows or any(v["row"] in pilot_rows for v in variants)):
            save(out,record)
        records.append(record)
        tech=ROOT/"data/product-specs"/(slug+".json")
        if tech.exists() and not plan_only and not pilot_rows:
            detail=read(tech)
            for spec in detail["variants"]:
                at=next(r for r in source if spec["label"]["zh"]==r["size"])
                source_id="factory-dec-"+str(at["row"])
                detail["sources"]=[s for s in detail["sources"] if s["id"]!=source_id]
                detail["sources"].append({"id":source_id,"kind":"spec-sheet","reference":"产品材料尺寸确认表 / 产品规格，第 "+str(at["row"])+" 行"})
                spec["body"]["material"]={"status":"verified","value":at["material"],"source":source_id}
                if isinstance(at["grade"],(int,float)):
                    spec["body"]["grammageGsm"]={"status":"verified","value":at["grade"],"source":source_id}
                elif at["grade"] is None:
                    spec["body"]["grammageGsm"]={"status":"missing","value":None}
                else:
                    raise ValueError("精修款有多个克重，需要分别登记")
            save(tech,detail)
    if groups:
        raise ValueError(list(groups))
    result=Counter(v["modelLevel"] for r in records for v in r["variants"])
    if sum(result.values())!=len(rows):
        raise ValueError("规格没对齐")
    save(WORK/("m311-plan.json" if plan_only else "m31-index.json"),records)
    print(dict(result),len(records),len({r["family"] for r in records}))
if __name__=="__main__":
    prepare()
