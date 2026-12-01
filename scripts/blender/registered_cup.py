"""整张方杯纸片的候选成型：先查实际刀线与各轴走纸，再将底、四壁、四角和卷边按原片坐标焊合。"""
import argparse
import bisect
import json
import math
from collections import defaultdict
from pathlib import Path

from corner_blank import (Sheet, SheetMesh, bottom_point, corner_pleat, cumulative,
                          segment_distance, straight_wall_point)
from forming import fact


FACTORY_REVIEW_MM = 3


def registration_check(spec, variant, bottom_fold_spans=None):
    """bottom_fold_spans 是平纸两条底折之间的实测长、宽。没有时只用外底外包作明确标注的假设。"""
    sheet = Sheet(spec["blank"]["cutPathMm"])
    body, forming = variant["body"], variant["forming"]
    g = body["geometry"]
    center = ((sheet.left + sheet.right) / 2, (sheet.top + sheet.bottom) / 2)
    axes = []
    reasons = []
    bottom_fold_spans = bottom_fold_spans or (None, None)
    for axis, dim in enumerate(("Length", "Width")):
        key = "squareSide" if spec["shape"] == "square-rolled-rim" else ("shortSide", "longSide")[axis]
        wall = fact(forming.get("wallPaperAtStraightMm", {}), key)
        outer_wall = fact(forming.get("outerWallAtStraightMm", {}), key)
        roll = fact(forming.get("rimPaperAtStraightMm", {}), key)
        base = fact(g, "base" + dim + "Mm")
        top = fact(g, "top" + dim + "Mm")
        edges = sheet.axis_crossings(axis, center[1 - axis])
        if len(edges) != 2:
            raise ValueError("刀线与本轴交点不唯一，需要核实实际测点")
        span = edges[1] - edges[0]
        fold_span = bottom_fold_spans[axis]
        comparison_span = base if fold_span is None else fold_span
        # 本轮工厂算式从成杯外底的一半出发，用完整杯子的外壁长。
        # 拆平的壁长仍可单独验证，不把成杯上量的数当成拆平后的实测。
        wall_for_estimate = outer_wall if outer_wall is not None else wall
        estimate_base = base if outer_wall is not None else comparison_span
        estimated_half = None if wall_for_estimate is None or roll is None else estimate_base / 2 + wall_for_estimate + roll
        edges_from_center = (center[axis] - edges[0], edges[1] - center[axis])
        gaps = None if estimated_half is None else tuple(half - estimated_half for half in edges_from_center)
        gap = None if gaps is None else sum(gaps)
        between_starts = fact(forming.get("betweenRimStartsMm", {}), key)
        independent_gap = None if between_starts is None or roll is None else span - between_starts - 2 * roll
        unrolled = fact(forming.get("unrolledCutSpanMm", {}), key)
        direct_gap = None if unrolled is None else span - unrolled
        if direct_gap is not None and abs(direct_gap) / 2 > FACTORY_REVIEW_MM:
            reasons.append(f"{key} 真实刀线与成杯拆平裁边 A–F 实距差 {direct_gap:+.3f} mm，核对同批未成型原片")
        if independent_gap is not None and abs(independent_gap) / 2 > FACTORY_REVIEW_MM:
            reasons.append(f"{key} 两起卷线实距加两侧卷材与刀线差 {independent_gap:+.3f} mm，核对两裁边测点")
        if estimated_half is None:
            reasons.append(f"{key} 缺少杯壁长或摊平的卷边纸带宽")
        elif max(map(abs, gaps)) > FACTORY_REVIEW_MM:
            action = ("工厂已选择在效果图中保留差数，印刷需打样" if
                      spec["blank"].get("previewLayout") == "keep-measured-lengths" else "需工厂确认")
            reasons.append(f"{key} 中心到两边分别相差 {gaps[0]:+.3f}、{gaps[1]:+.3f} mm，超过 {FACTORY_REVIEW_MM} mm，{action}")
        axes.append(dict(axis="XY"[axis], side=key, cutSpanMm=span, formedBaseMm=base,
                         comparisonBaseMm=comparison_span, usingFormedBaseAssumption=fold_span is None,
                         envelopeSlantMm=math.hypot(fact(g, "heightMm"), (top - base) / 2),
                         wallPaperMm=wall, outerWallMm=outer_wall, rimPaperMm=roll,
                         estimatedCenterToEdgeMm=estimated_half, dieCenterToEdgesMm=edges_from_center,
                         differencesFromEachEdgeMm=gaps,
                         unrolledCutSpanMm=unrolled, cutMinusUnrolledMm=direct_gap,
                         cutMinusUnrolledPerSideMm=None if direct_gap is None else direct_gap / 2,
                         betweenRimStartsMm=between_starts, cutMinusRimStartBudgetMm=independent_gap,
                         cutMinusRimStartBudgetPerSideMm=None if independent_gap is None else independent_gap / 2,
                         residualPerSideMm=None if gap is None else gap / 2, residualWholeMm=gap))
    if fact(body, "paperThicknessMm") is None:
        reasons.append("单层原纸厚度未确认")
    if spec["blank"]["registrationStatus"] != "verified":
        reasons.append("原纸底折、直边转入角折及卷边起点的材料位置尚未配准")
    return {"axes": axes, "blockers": list(dict.fromkeys(reasons))}


def registered_track(sheet, flat, neutral, tolerance_mm=.005):
    """用相同材料弧长合并原纸路径和三维走纸路径的所有折点。用于已知卷管/过渡截面。"""
    flat_s, formed_s = cumulative(flat), cumulative(neutral)
    for values in (flat_s, formed_s):
        if len(values) < 2 or any(a >= b for a, b in zip(values, values[1:])):
            raise ValueError("走纸截线需要互异且有序的站点")
    if abs(flat_s[-1] - formed_s[-1]) > tolerance_mm:
        raise ValueError("卷管或过渡截面尚未收纳实际纸长，不能缩放至裁边")

    def at(points, lengths, s):
        i = min(len(points) - 2, max(0, bisect.bisect_right(lengths, s) - 1))
        t = min(1, max(0, (s - lengths[i]) / (lengths[i + 1] - lengths[i])))
        return tuple(a + t * (b - a) for a, b in zip(points[i], points[i + 1]))
    result = []
    for s in sorted(set([*flat_s, *formed_s[1:-1]])):
        original = at(flat, flat_s, s)
        sheet.uv(original)
        result.append((original, at(neutral, formed_s, s)))
    return result


def ring_triangles(rows):
    """三角化两条有序材料轨迹，可有不同细分密度。保留两条轨迹的全部原纸拐点。"""
    if len(rows) < 2 or any(len(row) < 2 for row in rows):
        raise ValueError("相邻纸行缺少站点")
    for low, high in zip(rows, rows[1:]):
        s, t = (cumulative([p[0] for p in row]) for row in (low, high))
        if min(s[-1], t[-1]) == 0:
            raise ValueError("材料轨迹退化")
        i = j = 0
        while i < len(low) - 1 or j < len(high) - 1:
            if j == len(high) - 1 or (i < len(low) - 1 and s[i + 1] / s[-1] <= t[j + 1] / t[-1]):
                yield low[i], low[i + 1], high[j]
                i += 1
            else:
                yield low[i], high[j + 1], high[j]
                j += 1


def form_regions(sheet, layout, thickness):
    """根据同一刀模上的分区走纸和成型截面生成表面，坐标单位均为 mm，角度用弧度。

    底部提供已配准的材料三角片。直壁给底折线、斜率与原纸行。每个角按高度给每道折
    的材料截线；未起折的过渡行可直接使用注册截线。卷管沿已知中性截面从起卷点走到裁边。
    """
    def vertex(p):
        return p.flat_mm, p.neutral_mm
    regions = {"bottom": [tuple(vertex(bottom_point(p, sheet, thickness)) for p in tri)
                          for tri in layout["bottomTriangles"]]}
    if len(layout["walls"]) != 4 or len(layout["corners"]) != 4:
        raise ValueError("杯身须含四条直壁、四处转角")
    for i, wall in enumerate(layout["walls"]):
        rows = [[vertex(straight_wall_point(p, sheet, wall["crease"], wall["outward"],
                                            wall["runMm"], wall["riseMm"], thickness)) for p in row]
                for row in wall["flatRows"]]
        regions[f"wall{i}"] = list(ring_triangles(rows))
    for i, corner in enumerate(layout["corners"]):
        rows = []
        for level in corner:
            row = []
            for fold in level:
                if "neutralPath" in fold:
                    strip = registered_track(sheet, fold["flatPath"], fold["neutralPath"])
                else:
                    strip = [vertex(p) for p in corner_pleat(fold["flatPath"], sheet, fold["center"],
                             fold["radiusMm"], fold["startAngle"], fold["sweep"], fold["heightMm"],
                             thickness, fold["bendRadiusMm"], fold["crestFraction"])]
                if row and (math.dist(row[-1][0], strip[0][0]) > 1e-7 or math.dist(row[-1][1], strip[0][1]) > .005):
                    raise ValueError("相邻角折材料边不连续")
                row.extend(strip[1:] if row else strip)
            rows.append(row)
        regions[f"corner{i}"] = list(ring_triangles(rows))
    rolls = [registered_track(sheet, track["flatPath"], track["neutralPath"])
             for track in layout["rimTracks"]]
    regions["rim"] = list(ring_triangles([*rolls, rolls[0]]))
    return regions


def stitch_cup(sheet, regions, thickness, tolerance_mm=.005):
    """将注册三角片的 (原纸 XY, 中性面 XYZ) 连为整张纸。外侧保持图稿正向。

    底片可由 bottom_point 生成；直壁由刚性翻起的 straight_wall_point 生成；角区由
    corner_pleat 求回折；卷边由 registered_track 的真实中性截线生成，均共享刀模坐标。
    """
    expected = {"bottom", "rim", *(f"wall{i}" for i in range(4)), *(f"corner{i}" for i in range(4))}
    if set(regions) != expected or any(not triangles for triangles in regions.values()) or thickness <= 0:
        raise ValueError("需要完整底片、四面直壁、四处角折、卷管及正的单层厚度")
    lookup, flat, centers, triangles, edges = {}, [], [], [], defaultdict(list)
    source_area = 0.

    def vertex(point):
        uvxy, p = point
        if len(uvxy) != 2 or len(p) != 3 or not all(math.isfinite(n) for n in (*uvxy, *p)):
            raise ValueError("原纸及成型坐标必须是有限毫米数")
        key = tuple(round(c, 7) for c in uvxy)
        if key not in lookup:
            sheet.uv(uvxy)
            lookup[key] = len(flat)
            flat.append(tuple(uvxy))
            centers.append(tuple(p))
        i = lookup[key]
        if math.dist(centers[i], p) > tolerance_mm:
            raise ValueError("同一个原纸点在两片成型面上脱开")
        return i
    for name, faces in regions.items():
        for a, b, c in faces:
            i, j, k = (vertex(p) for p in (a, b, c))
            ax, ay = flat[i]
            bx, by = flat[j]
            cx, cy = flat[k]
            area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
            if abs(area) < 1e-10:
                raise ValueError(f"{name} 包含退化的平片三角形")
            # 印刷面朝向观察者时 CAD 的 +Y 朝下。按原图纸统一面方向，杜绝镜像。
            tri = (i, k, j) if area > 0 else (i, j, k)
            triangles.append(tri)
            source_area += abs(area) / 2
            for u, v in zip(tri, (*tri[1:], tri[0])):
                error = abs(math.dist(flat[u], flat[v]) - math.dist(centers[u], centers[v]))
                if error > tolerance_mm:
                    raise ValueError(f"{name} 原纸与成型三角边差 {error:.3f} mm")
                edges[tuple(sorted((u, v)))].append((u, v))
    boundary = []
    for uses in edges.values():
        if len(uses) == 1:
            boundary.append(uses[0])
        elif len(uses) != 2 or uses[0] != uses[1][::-1]:
            raise ValueError("原纸区域重复覆盖或配准边方向冲突")
    if len(flat) - len(edges) + len(triangles) != 1:
        raise ValueError("整杯纸片包含缺口、内孔或分离的部件")
    neighbors = defaultdict(set)
    for u, v in edges:
        neighbors[u].add(v)
        neighbors[v].add(u)
    visited = {0}
    pending = [0]
    while pending:
        new = neighbors[pending.pop()] - visited
        visited.update(new)
        pending.extend(new)
    if len(visited) != len(flat):
        raise ValueError("存在与主裁片分离的纸面")
    # 剩下的唯一边界必须沿真实刀线走一圈。面积相符不能代替对每条裁边的核对。
    next_vertex = dict(boundary)
    if not boundary or len(next_vertex) != len(boundary) or len(set(next_vertex.values())) != len(boundary):
        raise ValueError("整片纸只有一条闭合裁边")
    cut = [boundary[0][0]]
    while len(cut) <= len(boundary):
        cut.append(next_vertex[cut[-1]])
        if cut[-1] == cut[0]:
            break
    if len(cut) != len(boundary) + 1 or cut[-1] != cut[0]:
        raise ValueError("底、壁、角与卷边没有连成一张纸")
    outline = [flat[v] for v in cut]
    for one, other in ((outline, sheet.outline), (sheet.outline, outline)):
        segments = list(zip(other, other[1:]))
        for a, b in zip(one, one[1:]):
            for p in (a, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)):
                if min(segment_distance(p, l, r) for l, r in segments) > tolerance_mm:
                    raise ValueError("成型纸的末端边与真实刀线不符")
    cut_area = abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(sheet.outline, sheet.outline[1:]))) / 2
    if abs(cut_area - source_area) > cumulative(sheet.outline)[-1] * tolerance_mm:
        raise ValueError("区域面积与原片面积不符")
    # 先焊中性面，再沿公共法向分开两层，底、壁、角、卷管的交界不会产生 UV 裂缝。

    def face_normal(vertices, tri):
        a, b, c = (vertices[i] for i in tri)
        u = [y - x for x, y in zip(a, b)]
        v = [y - x for x, y in zip(a, c)]
        return (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
    normals = [[0., 0., 0.] for _ in flat]
    for tri in triangles:
        n = face_normal(centers, tri)
        length = math.hypot(*n)
        if length < 1e-10:
            raise ValueError("成型三角面退化")
        for i in tri:
            for j in range(3):
                normals[i][j] += n[j] / length
    n = len(flat)
    posed = []
    for side in (.5, -.5):
        for xyz, normal in zip(centers, normals):
            length = math.hypot(*normal)
            if length < 1e-8:
                raise ValueError("相邻纸面反转成零间距，需要核实折回纸厚")
            posed.append(tuple(a + side * thickness * b / length for a, b in zip(xyz, normal)))
    faces = [*triangles, *(tuple(i + n for i in reversed(t)) for t in triangles)]
    for i, tri in enumerate(triangles):
        normal = face_normal(centers, tri)
        outer, inner = (face_normal(posed, faces[idx]) for idx in (i, i + len(triangles)))
        if sum(a * b for a, b in zip(outer, normal)) <= 0 or sum(a * b for a, b in zip(inner, normal)) >= 0:
            raise ValueError("叠层加厚后有三角面翻面或退化")
    faces.extend((j, i, i + n, j + n) for i, j in boundary)
    return SheetMesh(posed, [sheet.uv(p) for p in flat] * 2, faces)


def candidate_cup(spec, variant, layout):
    bottom_fold_spans = layout.get("bottomFoldSpansMm")
    audit = registration_check(spec, variant, bottom_fold_spans)
    if audit["blockers"]:
        raise ValueError("；".join(audit["blockers"]))
    if not bottom_fold_spans or not all(bottom_fold_spans):
        raise ValueError("需要平片两底折之间的实物配准")
    sheet, thickness = Sheet(spec["blank"]["cutPathMm"]), fact(variant["body"], "paperThicknessMm")
    regions = form_regions(sheet, layout, thickness)
    check_axis_registration(sheet, regions, audit)
    mesh = stitch_cup(sheet, regions, thickness)
    check_cup_pose(mesh, sheet, regions, variant["body"])
    check_rim_sections(sheet, mesh, layout["rimTracks"], variant["body"])
    per_corner = fact(variant["body"], "pleatsPerCorner")
    direction = fact(variant["body"], "pleatDirectionTopView")
    for corner in layout["corners"]:
        active = [row for row in corner if any("sweep" in fold for fold in row)]
        if not active or any(len(row) != per_corner or any("sweep" not in fold for fold in row) for row in active):
            raise ValueError("各角折数与实物或原纸配准不符")
        if direction == "clockwise" and any(fold.get("sweep", 0) >= 0 for row in active for fold in row):
            raise ValueError("角折逆行，实际叠向应为俯视顺时针")
    return mesh


def check_axis_registration(sheet, regions, audit):
    """从实际分区边穿过中线的交点独立回算每侧底折、壁长和卷材，不接受只在表中相符的长度。"""
    center = ((sheet.left + sheet.right) / 2, (sheet.top + sheet.bottom) / 2)
    for axis, observed in enumerate(audit["axes"]):
        cross = 1 - axis

        def intercepts(region):
            result = []
            for tri in regions[region]:
                for (p, _), (q, _) in zip(tri, (*tri[1:], tri[0])):
                    if abs(p[cross] - center[cross]) < 1e-8:
                        result.append(p[axis])
                    if (p[cross] - center[cross]) * (q[cross] - center[cross]) < 0:
                        ratio = (center[cross] - p[cross]) / (q[cross] - p[cross])
                        result.append(p[axis] + ratio * (q[axis] - p[axis]))
            return result
        bottom = intercepts("bottom")
        rim = intercepts("rim")
        if not bottom or not any(x < center[axis] for x in rim) or not any(x > center[axis] for x in rim):
            raise ValueError("底折和两侧卷边必须与实际刀模中线相交")
        left, right = min(bottom), max(bottom)
        start, end = max(x for x in rim if x < center[axis]), min(x for x in rim if x > center[axis])
        cut_left, cut_right = sheet.axis_crossings(axis, center[cross])
        for measured, target in ((right - left, observed["comparisonBaseMm"]),
                                 (left - start, observed["wallPaperMm"]
                                  ), (end - right, observed["wallPaperMm"]),
                                 (start - cut_left, observed["rimPaperMm"]
                                  ), (cut_right - end, observed["rimPaperMm"]),
                                 (end - start, observed["betweenRimStartsMm"])):
            if target is not None and abs(measured - target) > FACTORY_REVIEW_MM:
                raise ValueError(f"纸片上这段 {measured:.3f} mm 与实测 {target} mm 差超过 {FACTORY_REVIEW_MM} mm")


def match_dimension(value, target, label):
    if target is None or target <= 0 or not math.isfinite(value) or abs(value / target - 1) > .01:
        raise ValueError(f"{label} 为 {value:.3f} mm，与实测 {target} mm 的偏差超过 1%")


def check_rim_sections(sheet, mesh, tracks, body):
    """在两条真实刀模中线上取四个卷口实截面，检查包络和绕回中空的走纸。"""
    center = ((sheet.left + sheet.right) / 2, (sheet.top + sheet.bottom) / 2)
    posed = defaultdict(list)
    for uv, xyz in zip(mesh.uv, mesh.vertices_mm):
        posed[uv].append(xyz)
    found = set()
    for track in tracks:
        flat, neutral = track["flatPath"], track["neutralPath"]
        for axis in (0, 1):
            cross = 1 - axis
            if any(abs(p[cross] - center[cross]) > .005 for p in flat):
                continue
            side = (axis, flat[0][axis] > center[axis])
            if side in found:
                raise ValueError("单个直边中央对应多条卷边截线")
            found.add(side)
            row = registered_track(sheet, flat, neutral)
            actual = [p for xy, _ in row for p in posed[sheet.uv(xy)]]
            if len(actual) != 2 * len(row):
                raise ValueError("卷管内外表面未连续到真实刀线")
            for dim, key, label in ((axis, "rimWidthMm", "卷边宽"), (2, "rimThicknessMm", "卷边厚")):
                span = max(p[dim] for p in actual) - min(p[dim] for p in actual)
                match_dimension(span, fact(body, key), label)
            zmid = (max(p[2] for p in neutral) + min(p[2] for p in neutral)) / 2
            crossings = []
            for p, q in zip(neutral, neutral[1:]):
                if (p[2] > zmid) != (q[2] > zmid):
                    f = (zmid - p[2]) / (q[2] - p[2])
                    crossings.append(p[axis] + f * (q[axis] - p[axis]))
            if len(crossings) < 2 or max(crossings) - min(crossings) <= fact(body, "paperThicknessMm"):
                raise ValueError("直边卷口截面未绕回形成中空")
    if len(found) != 4:
        raise ValueError("需提供四处直边中点自起卷线到裁边的卷管配准截面")


def check_cup_pose(mesh, sheet, regions, body):
    """成杯的底、口及总高按实物的 1% 门槛检查。"""
    g = body["geometry"]
    endpoints = {}
    bottom_uv = {sheet.uv(p) for tri in regions["bottom"] for p, _ in tri}
    for zone, end in (("bottom", "base"), ("rim", "top")):
        uv = {sheet.uv(p) for tri in regions[zone] for p, _ in tri}
        points = [p for p, where in zip(mesh.vertices_mm, mesh.uv) if where in uv]
        endpoints[zone] = points
        for axis, dim in enumerate(("Length", "Width")):
            span = max(p[axis] for p in points) - min(p[axis] for p in points)
            match_dimension(span, fact(g, end + dim + "Mm"), zone + dim)
    if min(p[2] for p in endpoints["rim"]) <= max(p[2] for p in endpoints["bottom"]):
        raise ValueError("卷口必须全部位于底板之上")
    for i, j, k in mesh.faces[:sum(len(zone) for zone in regions.values())]:
        if any(mesh.uv[idx] not in bottom_uv for idx in (i, j, k)):
            continue
        a, b, c = (mesh.vertices_mm[index] for index in (i, j, k))
        if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) >= 0:
            raise ValueError("外底三角面朝上或垂直，印刷正反面或成型姿态有误")
    height = max(p[2] for p in mesh.vertices_mm) - min(p[2] for p in mesh.vertices_mm)
    match_dimension(height, fact(g, "heightMm"), "成型总高")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("spec", nargs="+", type=Path)
    parser.add_argument("--layout", type=Path, help="含实测分区与三维走纸轨迹的 JSON")
    parser.add_argument("--out", type=Path, help="通过全部核验后输出候选 OBJ，单位 mm，含刀模 UV")
    parser.add_argument("--variant", help="候选成型对应的产品型号")
    args = parser.parse_args()
    if args.layout or args.out or args.variant:
        if not (len(args.spec) == 1 and args.layout and args.variant and args.out and args.out.suffix.lower() == ".obj"):
            parser.error("候选导出需同时给一份产品资料、--variant、--layout 和 --out *.obj")
        spec = json.loads(args.spec[0].read_text(encoding="utf8"))
        variant = next((v for v in spec["variants"] if v["id"] == args.variant), None)
        if variant is None:
            parser.error("资料中找不到该型号")
        layout = json.loads(args.layout.read_text(encoding="utf8"))
        mesh = candidate_cup(spec, variant, layout)
        lines = ["# Candidate formed paper, coordinates in mm, print UV from the original cut."]
        lines.extend("v " + " ".join(format(c, ".12g") for c in p) for p in mesh.vertices_mm)
        lines.extend("vt " + " ".join(format(c, ".12g") for c in p) for p in mesh.uv)
        lines.extend("f " + " ".join(f"{i + 1}/{i + 1}" for i in face) for face in mesh.faces)
        args.out.write_text("\n".join(lines) + "\n", encoding="utf8")
        parser.exit()
    for filename in args.spec:
        spec = json.loads(filename.read_text(encoding="utf8"))
        for v in spec["variants"]:
            print(json.dumps({"slug": spec["slug"], "variant": v["id"],
                  **registration_check(spec, v)}, ensure_ascii=False))
