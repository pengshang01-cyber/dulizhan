"""按工厂表逐行取尺寸；成杯尺寸、建模估算和工厂要补的资料分开保存。"""
import re
from catalog_pleats import apply_pleats, pleat_group


FAMILIES = {
    "rolled-round":"圆形卷口杯", "rolled-square":"方形和长方形卷口杯",
    "pleated":"带褶蛋糕纸托", "coated":"淋膜造型纸杯", "petals":"郁金香和莲花等尖瓣杯",
    "scalloped":"花边和造型杯", "molded":"机制杯、马芬杯和甜品杯", "basque":"巴斯克纸托",
    "trays":"圆盘和长方盘", "molds":"纸质戚风模和披萨盘", "pet-inserts":"透明 PET 塑料托",
    "lids":"配套透明盖", "sheets":"平张烘焙纸", "rolls":"卷筒烘焙纸", "air-fryer":"空气炸锅纸",
    "boards":"蛋糕底板和卡垫", "boxes":"纸盒和带盖纸托", "bowls":"圆碗和八角纸碗", "boats":"船形纸盒",
}
KEYS={"底径":"baseDiameter","口径":"topDiameter","直径":"diameter","底长":"baseLength","底宽":"baseWidth",
      "口长":"topLength","口宽":"topWidth","高":"height","长":"length","宽":"width"}
def dimensions(text):
    pairs=re.findall(r"(底径|口径|直径|底长|底宽|口长|口宽|高|长|宽)([\d.]+)(cm|mm|m)?",text)
    if re.sub(r"\s+","","".join(a+b+u for a,b,u in pairs))!=re.sub(r"\s+","",text):
        raise ValueError(text)
    return {KEYS[k]:round(float(v)*{"":1,"mm":1,"cm":10,"m":1000}[u],4) for k,v,u in pairs}

def family(category, slug):
    if slug.endswith("-lids") and not slug.endswith("with-lids"):
        return "lids"
    if slug=="boat-shaped-paper-trays":
        return "boats"
    if slug.endswith("trays") and ("rolled-rim" in slug or "barbecue" in slug) or "round-baking-trays" in slug:
        return "trays"
    if category=="rolled-rim-baking-cups":
        return "rolled-round" if "round" in slug else "rolled-square"
    if category=="cupcake-liners":
        return "pleated"
    if category=="pet-coated-baking-cups":
        return "coated"
    if "dessert-cups" in slug or "dessert-trays" in slug:
        return "molded"
    if category=="tulip-shaped-baking-cups":
        return "petals" if any(k in slug for k in ["tulip","lotus","flame","flower"]) else "scalloped"
    return {"muffin-molded-cups":"molded","basque-cheesecake-liners":"basque","paper-baking-molds":"molds",
        "pet-dessert-inserts":"pet-inserts","baking-wrapping-paper":"rolls" if "rolls" in slug else "sheets",
        "air-fryer-liners":"air-fryer","cake-boards":"boards","cake-boxes":"boxes","paper-bowls-trays":"bowls"}[category]

def outline(f,slug,shape):
    for key,form in [("triangular","triangle"),("hexagonal","hexagon"),("octagonal","octagon"),("leaf","leaf"),("boat","boat"),("oblong","oval")]:
        if key in slug:
            return form
    if f=="boards" and ("scalloped" in slug or "corrugated" in slug):
        return "scalloped-disc" if "scalloped" in slug else "round"
    if f=="rolls":
        return "roll"
    if shape=="方/长方" or shape=="平张" or "square" in slug or "rectangular" in slug or f=="boxes":
        return "rectangle"
    return "round"

def appearance(p, row):
    slug=p["slug"]
    mat=row["material"]["zh"]
    colors=[(c.get("zh",""),c.get("swatch")) for c in p["colors"] if re.fullmatch(r"#[0-9a-fA-F]{6}",c.get("swatch",""))]
    swatches=dict(colors)
    clear="透明片" in mat
    metallic="金" in mat or "箔" in mat or "金卡" in p["title"]["zh"]
    gold=swatches.get("金色","#c6a244")
    base=colors[0][1] if colors else ("#b8906b" if "本色" in mat or "牛皮" in mat else "#ede4d4")
    inside=base
    if "双面金" in mat:
        base=inside=gold
    elif "玫瑰金" in mat:
        inside=swatches.get("玫瑰金内壁",swatches.get("玫瑰金","#c78e80"))
        base=swatches.get("白色外壁","#ede4d4")
    elif "单面金" in mat:
        inside=swatches.get("金色内壁",gold)
        base=next((code for name,code in colors if "外壁" in name),"#ede4d4")
    elif "灰板覆金" in mat:
        base,inside="#888379",gold
    elif "金卡" in p["title"]["zh"] or "金卡" in mat:
        inside=gold
    return {"outside":base,"inside":inside,"finish":"clear-pet" if clear else "translucent" if "半透明" in mat else "foil" if metallic else "coated" if "硅油" in mat or "膜" in mat.replace("不带淋膜", "") else "paper",
            "insideMetallic":metallic,"outsideMetallic":metallic and not any(x in mat for x in ["单面","灰板"]),
            "colorSource":"工厂 2026-12-07 确认白色可印外壁、玫瑰金内壁。屏幕色仅供参考。" if "玫瑰金" in mat else "采用商品现有色块；没有对应色块时按表中材质示意，非印刷色号。"}

def make_variant(row,p,size,f,rebuild_pleats=True):
    slug=p["slug"]
    values=dimensions(row["dimensions"])
    form=outline(f,slug,row["shape"])
    group=pleat_group(f,form) if rebuild_pleats else None
    if f=="boards" and "corrugated" in slug and not values:
        form="round"
    if f=="sheets" and form=="rectangle":
        form="rectangle"
    gaps=[]
    assumed=[]
    def gap(reason):
        if reason not in gaps:
            gaps.append(reason)
    def number(key,default,why):
        if key in values:
            return values[key]
        gap(why)
        return round(default,3)
    flat=f in ("boards","sheets")
    roll=f=="rolls"
    guess="请量上口的长和宽" if form!="round" else "请量杯口直径"
    if flat:
        if form in ("round","scalloped-disc"):
            xx=yy=number("diameter",76.2,"请确认这一系列每个直径")
        else:
            xx=number("length",100,"请量最长的一边")
            yy=number("width",xx,"请量另一边")
        h=0 if f=="sheets" else 0.7
        if f=="boards":
            if row["thickness"]:
                h=float(re.search(r"[\d.]+",row["thickness"]["en"])[0])
                gap("请指定要看的底板厚度") if "/" in row["thickness"]["en"] or "–" in row["thickness"]["en"] else None
            else:
                gap("请量底板有多厚")
        if form in ("leaf","scalloped-disc","triangle"):
            gap("请俯拍整张底板，旁边放尺子")
        bx,by=xx,yy
    elif roll:
        xx=number("width",300,"请量纸卷宽度")
        yy=h=45
        bx,by=xx,25
        gap("请量整卷外径和中间纸芯的内径")
        assumed.append("卷外径暂画 45 mm、芯孔直径暂画 25 mm；展开长度另存，不当作卷径")
    elif form=="round" or form=="scalloped-disc":
        if f=="lids":
            xx=yy=values.get("diameter",values.get("baseDiameter",88))
            bx=by=xx
            gap("请量盖顶和裙边，侧拍盖子的卡口")
        else:
            bx=by=number("baseDiameter",50,"请量底径")
            xx=yy=number("topDiameter",bx*69/50,guess)
        h=values.get("height") or size.get("highHeightMm") or number("height",bx*.78,"请量总高")
    elif f=="coated" and "length" in values and "width" in values:
        bx,by=values["length"],values["width"]
        xx=number("topLength",bx*1.31,guess)
        yy=number("topWidth",by*1.31,guess)
        h=number("height",by*.54,"请量总高")
    else:
        # 工厂表只写长、宽时用作外框；底面大小另估。不可把一个读数当成两个面都量过。
        if "topLength" in values or "length" in values:
            xx=values.get("topLength",values.get("length"))
        elif "baseLength" in values:
            xx=number("topLength",values["baseLength"]*1.31,guess)
        else:
            xx=number("topLength",110,"请量上口长边")
        yy=values.get("topWidth") or values.get("width") or number("topWidth",values.get("baseWidth",xx*.55)*1.31,guess)
        bx=number("baseLength",xx*65/85,"请量底部的长和宽")
        by=number("baseWidth",yy*65/85,"请量底部的长和宽")
        h=values.get("height") or size.get("highHeightMm") or number("height",by*.54,"请量总高")
    if f=="lids" and form!="round":
        xx=bx=values.get("baseLength",xx)
        yy=by=values.get("baseWidth",yy)
        gaps=[g for g in gaps if g!=guess]
    if not flat and not roll and f not in ("lids",) and form!="round" and not (0<bx and 0<by):
        raise ValueError(row)
    style="smooth"
    pleats=0
    rim=0
    if f in ("rolled-round","rolled-square") or "rolled-rim" in slug:
        style="rolled"
        rim=round(min(4,2*min(xx,yy)/69),2)
        if not group:
            pleats=5 if form=="rectangle" and abs(xx-yy)<1 else 4 if form=="rectangle" else max(8,round(24*(bx+xx)/119))
        gap("请数褶子、量卷边宽度并拍侧面")
    elif f in ("pleated","air-fryer","basque","pet-inserts","coated") or any(k in slug for k in ("fluted","muffin","greaseproof-round-baking","scalloped-rim")):
        style="fluted"
        if not group:
            pleats=max(8,min(72,round(24*min(bx,by)/50)))
        gap("请数褶子并拍杯口和侧面的样子")
    if f=="petals" or f=="scalloped":
        style="petal" if f=="petals" else "scallop"
        pleats=4 if "tulip" in slug else 6 if "lotus" in slug else 8
        gap("请拍顶部，并量花尖和凹处的高度")
    if f in ("boats","boxes") and not slug=="corrugated-cake-boxes":
        gap("请拍转角怎样折、盒口朝上拍一张")
    if f=="lids":
        style="lid"
        gap("请量盖顶和裙边，侧拍盖子的卡口")
    if form in ("boat","leaf","hexagon","octagon","triangle") and not flat:
        gap("请从正上方拍完整轮廓，旁边放尺子")
    if slug in ("raised-molded-baking-cups","straw-hat-baking-cups","mushroom-baking-cups"):
        gap("请拍侧面和顶部的特殊外形")
    if size.get("hasLid") and f!="lids" and not row["refined"]:
        gap("请核对配盖的边和扣合后的高度")
    if f=="molds" and "chiffon" in slug:
        gap("请核对侧壁接缝及杯口形状")
    if f=="molded" and form!="round":
        gap("请拍侧边和转角")
    level="refined" if row["refined"] else "rough" if gaps else "standard"
    measured={k:v for k,v in values.items()}
    size_id={"pet-coated-round-rolled-rim-baking-cups":"5039","pet-coated-square-rolled-rim-cups":"65x65x35","pet-coated-rectangular-rolled-rim-cups":"80x40x40"}.get(slug) if row["refined"] else None
    name=size["name"].copy()
    if not row["size"]:
        name={"zh":row["dimensions"] or "待确认规格","en":("Ø "+str(int(values["diameter"]))+" mm") if "diameter" in values else "Size to confirm"}
    if not size_id:
        base=re.sub(r"[^a-z0-9]+","-", name["en"].lower().replace("×","x")).strip("-")
        size_id=base if base and not base.startswith("todo") else "size-"+str(row["row"])
    dims={k:round(float(v),3) for k,v in zip(("baseX","baseY","topX","topY","height"),(bx,by,xx,yy,h))}
    if level=="rough":
        if gaps and not flat and not roll:
            assumed.append("图中采用的底、口、高分别是 "+f"{dims['baseX']:g}×{dims['baseY']:g}、{dims['topX']:g}×{dims['topY']:g}、{dims['height']:g} mm；只把工厂表列出的数当作已量值")
        if pleats:
            assumed.append(f"转角每处暂画 {pleats} 折" if style=="rolled" and form=="rectangle" else f"周向暂画 {pleats} 道折或花瓣")
        if rim:
            assumed.append(f"卷边宽暂按 {rim:g} mm")
        if flat:
            assumed.append("底板厚暂取 "+f"{h:g} mm，外形按基本轮廓示意")
        if form=="rectangle":
            assumed.append("转角半径仅作外形示意")
        if style=="lid":
            assumed.append("盖顶暂按裙边的 80% 收窄，卡扣未量")
    variant={"id":size_id,"label":name,"row":row["row"],"modelLevel":level,"listedMm":measured,"dimensionsText":row["dimensions"],
            "grammageGsm":row["grade"],"thickness":row["thickness"],"form":form,"style":style,"modelMm":dims,"pleats":pleats if level!="refined" else None,
            "rimMm":rim if level!="refined" else None,"missing":[] if level=="refined" else gaps,"estimated":[] if level=="refined" else assumed}
    variant = apply_pleats(variant,group,bool(row["refined"])) if group else variant
    if slug == "rose-gold-round-rolled-rim-cups":
        # 保留历史模型链接。工厂只核实了尺寸和内外颜色，这款的褶数仍待数。
        variant["id"] = "size-to-confirm"
        variant["dimensionSource"] = "工厂 2026-12-07 书面确认"
        if group:
            variant["modelLevel"] = "standard"
            estimate = "按底径和高度相同的 5039 暂画 24 道；玫瑰金款的褶数待核。"
            variant["pleatPlan"].update(sourceKind="nearest-base", basis=estimate)
            variant["estimated"].append(estimate)
            variant["missing"].append("请数一下褶子")
    return variant
