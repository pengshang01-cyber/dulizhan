"""整理工厂要补的资料与拍摄顺序。只改原拍摄清单中相关格，保留勾选、下拉框和已填结果。"""
from pathlib import Path
from collections import defaultdict
from zipfile import ZipFile
from tempfile import NamedTemporaryFile
import re,json,os,argparse
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
ROOT=Path(__file__).resolve().parents[2]
WORK=ROOT/"data-import/local/series"
RETIRED={"白色花边蛋糕纸托","彩色花边蛋糕纸托","玛芬卷口杯"}
LEVEL={"standard":"标准","rough":"粗模","refined":"精修"}
def read(p):
    return json.loads(p.read_text(encoding="utf8"))
def shots(f):
    if f in ("rolled-square",):
        return "02 平视、05 卷边、06 纸褶、07 转角、08 带尺"
    if f in ("rolled-round","pleated","scalloped","petals","basque","air-fryer","coated"):
        return "02 平视、03 俯视、06 纸褶、08 带尺"
    if f in ("boxes","lids","boats","bowls","molded","pet-inserts"):
        return "02 平视、03 俯视、07 转角（有角时）、08 带尺"
    if f in ("sheets","boards","rolls"):
        return "03 俯视、06 表面或侧边、08 带尺"
    return "02 平视、03 俯视、08 带尺"

def category_priority(slug, category):
    order = {"cupcake-liners": 1, "cake-boxes": 2, "rolled-rim-baking-cups": 3}
    return order.get(category, 4 if "tulip" in slug else 5)

def summary():
    from m32.catalog_update import photo_rows
    reviewed=photo_rows()
    records=[read(p) for p in sorted((ROOT/"data/product-specs/catalog").glob("*.json"))]
    result=[]
    for p in records:
        for v in p["variants"]:
            level=v["modelLevel"]
            plan=v.get("pleatPlan") or {}
            stock=not v["url"].startswith("/models/catalog/")
            rank=7 if stock else 6 if not p["published"] else category_priority(p["slug"],p["category"])
            grade=v["grammageGsm"]
            grade=(str(grade)+" g/m²") if grade is not None else (v["thickness"] or {}).get("zh","")
            result.append({"priority":rank,"family":p["familyName"],"category":p["categoryName"],"name":p["product"]["zh"],"size":v["label"]["zh"],
                "level":LEVEL[level],"dims":v["dimensionsText"] or "表里没有尺寸","status":"在售" if p["published"] else "暂时隐藏","material":p["material"]["zh"],"grade":grade,
                "estimated":"；".join(v["estimated"]) or "无","request":"；".join(v["missing"]) or ("已有精修款，暂不补拍" if level=="refined" else "要做精修时，拍一张平视和一张带尺的照片"),
                "shots":shots(p["family"]) if level=="rough" or (plan and not stock) else "—" if stock else "02 平视、08 带尺",
                "pleats":plan.get("count"), "pleatSource":plan.get("basis",""), "row":v["row"]})
            spec=reviewed.get(v["row"])
            if spec:
                entry=result[-1]
                if spec["passed"]:
                    entry["pleats"]=v["photoModel"]["count"]
                    entry["pleatSource"]=f'工厂照片 {spec["photo"]}。'+spec["folds"]
                    entry["shots"]="—" if not spec.get("missing") else shots(p["family"])
                entry["request"]=spec.get("missing") or "本次照片已核过，暂不需要补拍"
                entry["photoReview"]=spec["comment"]
                if not spec["passed"]:
                    entry["photoReview"]+=" 规格或外形未核实，保留原档。"
    return sorted(result,key=lambda x:(x["priority"],x["row"]))

def update_shooting(rows):
    path=ROOT/"data-import/shooting-list.xlsx"
    products={p["title"]["zh"]: p for p in (read(path) for path in (ROOT/"src/content/products").glob("*.json"))}
    by=defaultdict(list)
    for x in rows:
        by[x["name"]].append(x)
    with ZipFile(path) as source:
        items=[(i,source.read(i)) for i in source.infolist()]
    changed=False
    seen=set()
    for n,(info,raw) in enumerate(items):
        if not re.fullmatch(r"xl/worksheets/sheet\d+\.xml",info.filename):
            continue
        xml=raw.decode()
        root=ET.fromstring(raw)
        ns={"m":root.tag.split("}")[0][1:]}
        edits={}
        data=root.find("m:sheetData",ns)
        def setcell(address,value):
            nonlocal xml
            regex=r'(<(?:x:)?c\b[^>]*\br="'+address+r'"[^>]*>)(.*?)(</(?:x:)?c>)'
            def replace(m):
                start=re.sub(r' t="[^"]*"','',m[1])[:-1]+' t="str">'
                prefix="x:" if start.startswith("<x:") else ""
                return start+"<"+prefix+"v>"+escape(value)+"</"+prefix+"v>"+m[3]
            xml,count=re.subn(regex,replace,xml,count=1,flags=re.S)
            if count!=1:
                raise ValueError(address)
        active=0
        removed=0
        for row in data:
            rn=int(row.get("r"))
            cells={re.sub(r"\d","",c.get("r")):c for c in row if c.get("r")}
            def get(col):
                cell=cells.get(col)
                return "" if cell is None else "".join(cell.itertext())
            if info.filename.endswith("/sheet1.xml"):
                for col in cells:
                    old=get(col)
                    new=old.replace("127 款","124 款").replace("124 款","122 款").replace("25 款","22 款")
                    if col=="D" and rn==6:
                        new="工厂 2026-12-07 确认：先拍纸托，再拍纸盒、卷口杯、郁金香杯。其他在售款随后安排，已有花色补拍说明保留。"
                    if new!=old:
                        setcell(col+str(rn),new)
                continue
            if rn<6:
                continue
            name=get("C")
            if name in RETIRED:
                pattern=r'<(?:x:)?row\b[^>]*\br="'+str(rn)+r'"[^>]*>.*?</(?:x:)?row>'
                xml=re.sub(pattern,"",xml,count=1,flags=re.S)
                removed+=1
                continue
            if not name:
                continue
            active+=1
            product=products.get(name)
            if product is None:
                continue
            rank=6 if product.get("draft") else category_priority(product["slug"],product["category"].removesuffix(".json"))
            remark=get("F").split(" ｜ 模型")[0].partition(" · ")[2] or "排拍"
            oldpri=f"{rank} · {remark}"
            if name not in by:
                setcell("F"+str(rn),oldpri)
                continue
            seen.add(name)
            variants=[v for v in by[name] if v["level"]!="精修"]
            if not variants:
                setcell("F"+str(rn),oldpri)
                continue
            pr=min(v["priority"] for v in variants)
            oldnote=get("S").split("\n模型优先：")[0]
            setcell("F"+str(rn),oldpri+" ｜ 模型 P"+str(pr))
            labels="、".join(v["size"] for v in variants)
            setcell("S"+str(rn),oldnote+"\n模型优先："+variants[0]["shots"]+"。规格："+labels+"。逐规格要量什么见《模型精修清单》。")
        if removed or (active and "款  / " in xml):
            xml=re.sub(r" ·  \d+ 款  / |  ·  \d+ 款  / ",f"  ·  {active} 款  / ",xml,count=1)
        if raw!=xml.encode():
            changed=True
            items[n]=(info,xml.encode())
    if seen!=set(by):
        raise ValueError(("拍摄品名未对应",set(by)-seen))
    if changed:
        with NamedTemporaryFile(dir=path.parent,suffix=".xlsx",delete=False) as tmp:
            name=tmp.name
        with ZipFile(name,"w") as out:
            for info,raw in items:
                out.writestr(info,raw)
        os.replace(name,path)
if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--refine-only",action="store_true")
    options=args.parse_args()
    rows=summary()
    (WORK/"refine-rows.json").write_text(json.dumps(rows,ensure_ascii=False),encoding="utf8")
    if not options.refine_only:
        update_shooting(rows)
