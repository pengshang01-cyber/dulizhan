"""工厂给的褶数、按相近底径借用的褶数，以及画模型临时借用的尺寸。"""

FACTORY_SOURCE = "工厂 2026-12-03 口头确认"
# 每项依次是底径、总高、型号和工厂给出的褶数。不同纸色不改变同规格的褶数。
ROLLED_SIZES = (
    (38, 30, "3830", 13),
    (44, 35, "4435", 18),
    (50, 39, "5039", 24),
    (60, 40, "6040", 24),
    (89, 28, "8928", 29),
)


def pleat_group(family, form):
    if family == "pleated":
        return "liner"
    if family == "coated" and form == "round":
        return "coated"
    if family == "rolled-round":
        return "rolled"
    return None


def count_for(group, listed):
    if group == "liner":
        return 40, "factory-family", "工厂给的常见范围是 38–40 道，这次按 40 道画。", None
    if group == "coated":
        return 30, "factory-family", "工厂说这类圆形淋膜杯一般约 30 道，这次按 30 道画。", None
    base, height = listed.get("baseDiameter"), listed.get("height")
    for diameter, measured_height, model, count in ROLLED_SIZES:
        if (base, height) == (diameter, measured_height):
            return count, "factory-spec", f"工厂按 {model} 规格确认。", model
    if base is None:
        return 24, "missing-base", "缺底径，无法挑最接近的规格；暂借 5039 的 24 道作示意。", "5039"
    # 相差相同时选较小的底径，保证再次生成得到同样的结果。
    diameter, _, model, count = min(ROLLED_SIZES, key=lambda s: (abs(s[0] - base), s[0]))
    return count, "nearest-base", f"底径 {base:g} mm 最接近 {model} 的 {diameter} mm，暂借它的褶数。", model


def apply_pleats(variant, group, stock):
    listed = variant["listedMm"]
    drawn = variant["modelMm"]
    count, source_kind, explanation, reference = count_for(group, listed)
    round_body = variant["form"] == "round"
    if round_body:
        needed = {"baseDiameter", "topDiameter", "height"}
    else:
        needed = {"baseLength", "baseWidth", "topLength", "topWidth", "height"}
    complete = needed.issubset(listed)
    gaps = [g for g in variant["missing"] if not g.startswith("请数褶子")]
    estimates = [t for t in variant["estimated"] if not t.startswith(("周向暂画", "图中采用", "卷边宽暂按"))]
    if round_body and "topDiameter" not in listed:
        # 5039 的底径 50 mm、口径 69 mm、高 39 mm。这里借侧壁张开的角度，不能当作实测杯口。
        top = round(drawn["baseX"] + drawn["height"] * (69 - 50) / 39, 3)
        drawn.update(topX=top, topY=top)
        estimates.append(f"杯口未量，暂按 5039 侧壁向外张开的角度画成 {top:g} mm。")
    if not listed:
        estimates.append("缺成杯尺寸，画图暂借 5039 的底径和高度；不能用这张图判断实物大小。")
    elif not complete and not round_body:
        estimates.append("表中只写长宽时用作外框。底部或杯口缺尺寸的地方沿用同形纸托的示意比例。")
    if source_kind in ("nearest-base", "missing-base"):
        estimates.append(explanation)
        gaps.append("请数一下褶子")
    if not stock:
        estimates.append("褶子压下去多深尚未测量，按 5039 的比例并区分薄纸托、淋膜杯和卷口杯。")
        if group == "rolled":
            estimates.append(f"卷边暂按 5039 的宽度等比画成 {variant['rimMm']:g} mm。")
            gaps.append("请量一下卷边有多宽")
        gaps.append("请拍一张能看清杯口和侧面褶子的近照")
    variant.update(
        modelLevel="refined" if complete and source_kind in ("factory-family", "factory-spec") else "standard",
        pleats=count,
        rimMm=2 if stock else variant["rimMm"] if group == "rolled" else 0,
        estimated=estimates,
        missing=gaps,
        pleatPlan={
            "group": group, "count": count, "sourceKind": source_kind,
            "factorySource": FACTORY_SOURCE, "basis": explanation, "referenceSpec": reference,
            "stockModel": stock, "hasSizeEvidence": bool(listed),
        },
    )
    return variant
