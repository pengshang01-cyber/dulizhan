"""12 月 7 日的新照片。只改能对上单一规格或有贴尺佐证的外形。"""
from copy import deepcopy

# 编号对应 docs/reviews/M43/登记，供全表重建和单行重建共用。
OBSERVED = {
    132: ("square-fold", ["03-07-V04"], "四条平边光滑，折集中在转角，杯口有一圈卷边。"),
    136: ("square-fold", ["03-11-V05"], "两个长侧面平整，转角叠折，卷边顺着转角走。"),
    150: ("pressed-tray", ["03-17-P01", "03-17-P02", "03-17-P03"], "盘底和反面可见同心压圈，盘沿有卷边。"),
    155: ("fluted-star", ["04-01-P01", "04-01-P09", "04-01-P13"], "带尺白杯约 50 × 32 mm，对上中号。白杯俯视见 14 个宽波峰，是否同一只请工厂认图；只改隐藏的中号示意。"),
    161: ("dessert-dome", ["04-03-V01"], "透明圆拱盖，杯口有阶梯裙边，盖顶有一圈圆边。"),
    162: ("four-tips", ["04-04-P01", "04-04-P02", "04-04-V01"], "杯底为圆形，四个尖角包在圆杯壁外，上缘高低交替。"),
    163: ("four-tips", ["04-05-P03", "04-05-P07"], "金属内壁外有四个纸尖。纸尖数与竖褶数分开记录。"),
    164: ("four-tips", ["04-06-P01", "04-06-P08"], "方形外口有四个尖，底部收成圆形，金属面有方向性反光。"),
    179: ("mushroom-dome", ["04-15-V01"], "透明圆拱盖配紫杯，裙边有台阶，顶部有小圆边。"),
    196: ("square-panels", ["05-01-P01", "05-01-P03", "05-01-P05"], "四块平壁在转角贴合，杯口边缘在接缝处略向下收，底部按表 48 × 48 mm。"),
}


def apply_factory_observations(variant):
    item = OBSERVED.get(variant["row"])
    if item is None:
        return
    shape, refs, note = item
    evidence = {"date": "2026-12-07", "shape": shape, "files": refs, "note": note}
    variant["factoryPhoto"] = evidence
    estimated = variant["estimated"]
    if shape in ("four-tips", "fluted-star"):
        count = 4 if shape == "four-tips" else 14
        evidence["visiblePeaks"] = count
        variant["pleats"] = count if shape == "fluted-star" else None
        if shape == "four-tips":
            variant["missing"].append("请确认四个纸尖下面的侧壁一圈有几道褶")
        estimated[:] = [s for s in estimated if "周向暂画" not in s]
        estimated.append("高度变化、纸片叠压量和口沿深浅仅按照片示意")
    elif shape.endswith("-dome"):
        estimated[:] = [s for s in estimated if "盖顶暂按" not in s]
        estimated.append("圆拱弧度、顶部小圆边和裙边台阶深度按装杯视频示意；卡口未量")
    elif shape == "pressed-tray":
        estimated.append("盘底两组压圈的位置和深浅只作外观示意；金属反光下数不清整圈侧褶")
    elif shape == "square-panels":
        evidence["listedPlane"] = "base"
        d = variant["modelMm"]
        length, width = (variant["listedMm"][k] for k in ("length", "width"))
        d.update(baseX=length, baseY=width,
                 topX=round(length * 1.31, 3), topY=round(width * 1.31, 3))
        variant["missing"] = ["请量上口长和宽", "请量四边接缝处的小缺口"]
        estimated[:] = ["底部长宽和高度取工厂确认表；杯口沿用同类斜度估算",
                        "杯口角部圆弧和接缝深度仅作示意"]


def presentation_for_photo(record, variant, appearance):
    """单个样品的显示用色；产品资料和其他规格仍用原记录。"""
    shape = variant.get("factoryPhoto", {}).get("shape")
    if shape not in ("pressed-tray", "fluted-star"):
        return appearance
    result = deepcopy(appearance)
    if shape == "pressed-tray":
        result.update(outside="#ede9df", inside="#c6a244", finish="foil",
                      insideMetallic=True, outsideMetallic=False)
    else:
        result.update(outside="#eae8df", inside="#eae8df", finish="coated",
                      insideMetallic=False, outsideMetallic=False)
    return result
