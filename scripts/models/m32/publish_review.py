"""汇总照片的原始编号与逐规格审核。没有可靠的对应物、计数、轮廓三项证据时不能升档。"""
from pathlib import Path
from material_basis import material_basis
import csv
import io
import json
from review import ROOT, WORK, OUT, LEVEL, read, render

GROUPS = ("02","03","04","05","07","08")


def append_manifest(groups, sources):
    path=ROOT/"data-import/image-manifest.csv"
    raw=path.read_bytes()
    lines=raw.splitlines(keepends=True)
    prefix=b'"data-import/local/M32/source/'
    kept=b"".join(line for line in lines if not line.startswith(prefix))
    additions=io.StringIO()
    writer=csv.writer(additions,quoting=csv.QUOTE_ALL,lineterminator="\n")
    for group in groups:
        for item in group["files"]:
            src=sources[item["id"]]
            note=" ".join(str(item.get(key) or "") for key in ("view","pattern","observation","ruler","folds")).strip()
            writer.writerow([src["file"],group["slug"],src["source"],
                             "工厂拍摄审核 · "+item["view"],"",note.replace("\n"," "),0,
                             "只复制核对，原件未改。SHA-256 "+src["sha256"],
                             "M32 工厂资料 "+item["id"],material_basis(group["slug"])])
    payload=kept.rstrip(b"\r\n")+b"\n"+additions.getvalue().encode("utf8")
    if raw!=payload:
        path.write_bytes(payload)


def clean(value):
    if value is None:
        return "—"
    if isinstance(value,list):
        return "；".join(map(clean,value))
    if isinstance(value,dict):
        return "；".join(f"{k} {clean(v)}" for k,v in value.items())
    return str(value).replace("\n"," ").replace("|","／")


def write_evidence(groups):
    lines=["# 工厂拍摄记录","","照片编号与原文件逐个对应。横尺放在杯子前方时，只记录照片上可辨的刻度范围；只有量在同一部位的数字才与确认表作差。","","| 编号 | 角度 / 文件 | 花色 | 照片或视频里能核对什么 |","| --- | --- | --- | --- |"]
    rulers=["# 带尺照片逐张核对","","| 照片 | 所量部位、读数、对应规格与差值 |","| --- | --- |"]
    for group in groups:
        for item in group["files"]:
            evidence=" ".join(clean(item[k]) for k in ("observation","ruler","folds") if item.get(k))
            lines.append(f'| {item["id"]} | {clean(item["view"])} | {clean(item.get("pattern"))} | {evidence} |')
            if item.get("ruler"):
                rulers.append(f'| {item["id"]} | {clean(item["ruler"])} |')
    (OUT/"photos.md").write_text("\n".join(lines)+"\n",encoding="utf8")
    (OUT/"rulers.md").write_text("\n".join(rulers)+"\n",encoding="utf8")


def collect():
    sources={s["id"]:s for s in read(WORK/"index.json")}
    saved_path=ROOT/"data-import/m32-photo-review.json"
    saved={g["group"]:g for g in read(saved_path)} if saved_path.exists() else {}
    groups=[]
    passed=set()
    for code in GROUPS:
        working=WORK/("audit-"+code+".json")
        g=read(working) if working.is_file() else saved[code]
        rec=read(ROOT/"data/product-specs/catalog"/(g["slug"]+".json"))
        photos={f["id"] for f in g["files"]}
        if photos != {x for x in sources if sources[x]["group"]==code} or len(photos)!=len(g["files"]):
            raise ValueError(f"资料未逐个核对：{code}")
        variants={v["row"]:v for v in rec["variants"]}
        if sorted(s["row"] for s in g["specs"])!=sorted(variants):
            raise ValueError(f"规格未逐行核对：{code}")
        for f in g["files"]:
            f["originalName"]=Path(sources[f["id"]]["file"]).name
            f["sha256"]=sources[f["id"]]["sha256"]
        for s in g["specs"]:
            for key in ("comment","missing","folds","pattern"):
                s[key]=clean(s.get(key)) if s.get(key) else ""
            if s.get("photo") and s["photo"] not in photos or s.get("reference") and s["reference"] not in photos:
                raise ValueError(f"照片不属于本款：{s['row']}")
            s["passed"]=bool(s.get("passed",False))
            if s["passed"]:
                if not s.get("match") or not s.get("photo") or not s.get("folds") or not isinstance(s.get("iou"), (int,float)) or not .92 <= s["iou"] <= 1:
                    raise ValueError(f"升级依据不全：{s['row']}")
                for kind in ["photo","model","overlay"]:
                    if not (WORK/"compare"/f"{s['row']}-{kind}.png").is_file():
                        raise ValueError(f"对照图缺失：{s['row']} {kind}")
                if not isinstance(s.get("foldCount"),int) or s["foldCount"]<=0 or not isinstance(s.get("estimated"),list):
                    raise ValueError(f"杯褶或照片推算说明缺失：{s['row']}")
                if set(s.get("modelMm",{}))!={"baseX","baseY","topX","topY","height"} or min(s["modelMm"].values())<=0:
                    raise ValueError(f"模型尺寸不齐：{s['row']}")
                passed.add(s["row"])
            s.pop("candidate",None)
        groups.append(g)
    OUT.mkdir(parents=True,exist_ok=True)
    (ROOT/"data-import/m32-photo-review.json").write_text(json.dumps(groups,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    append_manifest(groups,sources)
    write_evidence(groups)
    render()
    print(f"逐项核对 {len(sources)} 个文件；通过的规格行 {sorted(passed)}")

if __name__=="__main__":
    collect()
