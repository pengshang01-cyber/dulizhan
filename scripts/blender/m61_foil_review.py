"""仅做 M61 铝箔复合纸托的送审稿。网站继续使用已发布的模型。"""
from folded_catalog_mesh import pleated_mesh


def review_mesh(variant, mesh_type, boundary):
    review = variant["pleatReview"]
    if variant["form"] != "round" or variant["pleatPlan"]["group"] != "liner":
        raise ValueError("只适用于圆形铝箔纸托")
    if not 60 <= review["blankMm"] <= 105:
        raise ValueError("这个尺寸还没确认褶数")
    count = review["count"]
    plan = {**variant["pleatPlan"], "count": count}
    model = pleated_mesh({**variant, "pleats": count, "pleatPlan": plan}, mesh_type, boundary)

    # 内壁沿反方向建面。两层薄纸用同一条对角线，避免褶子变宽后外层穿过白纸。
    faces, materials, smooth = [], [], set()
    for i, (face, side) in enumerate(zip(model.faces, model.materials, strict=True)):
        if len(face) == 4:
            a, b, c, d = face
            parts = [(a, b, d), (b, c, d)] if side else [(a, b, c), (a, c, d)]
        else:
            parts = [face]
        if i in model.smooth:
            smooth.update(range(len(faces), len(faces) + len(parts)))
        faces.extend(parts)
        materials.extend([side] * len(parts))
    model.faces, model.materials, model.smooth = faces, materials, smooth
    return model
