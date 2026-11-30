"""方杯纸片的毫米坐标、守长直壁和实体 Z 折截面。适配生产模型前须先核实工厂走纸路径。"""
import bisect
import math
from dataclasses import dataclass


def cumulative(points):
    lengths = [0.0]
    for a, b in zip(points, points[1:]):
        lengths.append(lengths[-1] + math.dist(a, b))
    return lengths


def segment_distance(p, a, b):
    dx, dy = b[0]-a[0], b[1]-a[1]
    length2 = dx*dx + dy*dy
    t = max(0., min(1., ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length2)) if length2 else 0.
    return math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy)


def sample_cut_path(commands, tolerance_mm=.005):
    """自适应细分实际黑色刀线；累计弧长误差以上下界约束，不替换圆角轮廓。"""
    if not commands or commands[0][0] != "M" or commands[-1][0] != "Z" or tolerance_mm <= 0:
        raise ValueError("需要闭合的 M/L/C/Z 刀线和正的细分容差")
    points = [tuple(commands[0][1:])]

    def middle(a, b):
        return ((a[0]+b[0])/2, (a[1]+b[1])/2)

    def cubic(a, b, c, d, budget):
        chord = math.dist(a, d)
        polygon = math.dist(a, b) + math.dist(b, c) + math.dist(c, d)
        if polygon - chord <= budget and max(segment_distance(b, a, d), segment_distance(c, a, d)) <= tolerance_mm:
            points.append(d)
            return
        ab, bc, cd = middle(a, b), middle(b, c), middle(c, d)
        left, right = middle(ab, bc), middle(bc, cd)
        mid = middle(left, right)
        cubic(a, ab, left, mid, budget/2)
        cubic(mid, right, cd, d, budget/2)
    budget = tolerance_mm/max(1, sum(cmd[0] == "C" for cmd in commands))
    for cmd in commands[1:]:
        if cmd[0] == "C":
            cubic(points[-1], tuple(cmd[1:3]), tuple(cmd[3:5]), tuple(cmd[5:7]), budget)
        elif cmd[0] == "L":
            points.append(tuple(cmd[1:]))
        elif cmd[0] == "Z":
            if points[-1] != points[0]:
                points.append(points[0])
        else:
            raise ValueError("未知的刀线指令")
    return points


class Sheet:
    def __init__(self, cut_path):
        self.outline = sample_cut_path(cut_path)
        xs, ys = zip(*self.outline)
        self.left, self.right = min(xs), max(xs)
        self.top, self.bottom = min(ys), max(ys)
        if self.right <= self.left or self.bottom <= self.top:
            raise ValueError("刀线面积无效")

    def axis_crossings(self, axis, cross_coordinate):
        """沿 X 或 Y 切过刀线，返回实际相交的外框坐标；取测点时不能拿最大包围盒替代。"""
        other = 1-axis
        hits = []
        for a, b in zip(self.outline, self.outline[1:]):
            if (a[other] > cross_coordinate) != (b[other] > cross_coordinate):
                t = (cross_coordinate-a[other])/(b[other]-a[other])
                hits.append(a[axis]+t*(b[axis]-a[axis]))
        return sorted(hits)

    def uv(self, point):
        x, y = point
        inside = False
        for a, b in zip(self.outline, self.outline[1:]):
            if segment_distance(point, a, b) < 1e-7:
                inside = True
                break
            if (a[1] > y) != (b[1] > y) and x < a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]):
                inside = not inside
        if not inside:
            raise ValueError("给定原纸点落在真实刀线以外")
        return (x-self.left)/(self.right-self.left), (self.bottom-y)/(self.bottom-self.top)


@dataclass(frozen=True)
class PaperPoint:
    flat_mm: tuple
    uv: tuple
    neutral_mm: tuple
    outside_mm: tuple
    inside_mm: tuple


def paper_point(flat, sheet, center, normal, thickness):
    """CAD 左上角为原点、Y 向下；Blender UV 的 V 从下向上。正反面共用原纸坐标。"""
    if thickness <= 0:
        raise ValueError("需要正的纸厚")
    half = thickness/2
    return PaperPoint(tuple(flat), sheet.uv(flat), tuple(center),
                      tuple(v+half*n for v, n in zip(center, normal)),
                      tuple(v-half*n for v, n in zip(center, normal)))


def straight_wall_point(flat, sheet, crease, outward, run, height, thickness):
    """以底折线为轴刚性翻起一块直壁，输入/输出中性面上的任意两点距离一致。"""
    slant = math.hypot(run, height)
    if height < 0 or slant == 0 or abs(math.hypot(*outward)-1) > 1e-8:
        raise ValueError("需要有效的壁面斜长与直边向外的单位法向")
    nx, ny = outward
    s = (flat[0]-crease[0])*nx + (flat[1]-crease[1])*ny
    if not -1e-8 <= s <= slant+1e-8:
        raise ValueError("原纸点不在底折线至卷边起点的守长直壁范围内")
    x = flat[0] - (sheet.left+sheet.right)/2 + nx*s*(run/slant-1)
    # 平铺时印刷面朝 -Z，CAD +Y 与世界 +Y 同向；从印刷面观察，字形保持正向。
    y = flat[1]-(sheet.bottom+sheet.top)/2 + ny*s*(run/slant-1)
    return paper_point(flat, sheet, (x, y, s*height/slant),
                       (nx*height/slant, ny*height/slant, -run/slant), thickness)


def bottom_point(flat, sheet, thickness):
    x = flat[0]-(sheet.left+sheet.right)/2
    y = flat[1]-(sheet.bottom+sheet.top)/2
    return paper_point(flat, sheet, (x, y, 0), (0, 0, -1), thickness)


def straight_budget(blank, base, mouth, height, roll_length):
    """单边原片余宽、外包斜高、单边和整轴余差。卷纸中性长度须由调用方提供或标明假设。"""
    if min(blank, base, mouth, height, roll_length) <= 0 or blank <= base:
        raise ValueError("原片、外包尺寸和卷入长度无效")
    margin = (blank-base)/2
    slant = math.hypot(height, (mouth-base)/2)
    residual = margin-slant-roll_length
    return margin, slant, residual, 2*residual


def corner_pleat(flat_trace, sheet, center, radius, start_angle, sweep, height,
                 thickness, bend_radius, crest_fraction):
    """单道角折的真实纸面截线。flat_trace 是该高度对应的**原纸**有序毫米点。

    转角只占 sweep 指定的角距；外层先前行、半圆折返、中层逆行、第二个半圆回转、
    底层再前行。根据原纸长度求重叠角距，未收纳的纸不会被缩放。正 sweep 从上看逆时针，
    负 sweep 顺时针；crest_fraction 由折位提供。曲线按实际输出网格的弦长求解。
    """
    if radius <= 4*bend_radius or bend_radius <= thickness/2 or thickness <= 0:
        raise ValueError("回弯中性半径必须容纳有限纸厚且小于杯角半径的四分之一")
    if not 0 < abs(sweep) <= math.pi/2 or not 0 < crest_fraction < 1:
        raise ValueError("角折必须给出方向、角距及内部分配的折位")
    if len(flat_trace) < 2:
        raise ValueError("缺少原纸走向")
    lengths = cumulative(flat_trace)
    if any(a >= b for a, b in zip(lengths, lengths[1:])):
        raise ValueError("原片走向包含重复点")
    span = abs(sweep)
    sign = math.copysign(1, sweep)
    crest = span*crest_fraction
    # 在两端给半圆鼻部留出切向间隙；相邻折不会挤到前后直边。
    margin = math.asin(bend_radius/(radius-2*bend_radius))
    if min(crest, span-crest) <= 2*margin:
        raise ValueError("折间角距不足以容纳纸厚与回弯")

    def profile(back):
        path = []

        def put(angle, r, shift=0):
            a = start_angle + sign*angle
            x = center[0] + r*math.cos(a) - sign*shift*math.sin(a)
            y = center[1] + r*math.sin(a) + sign*shift*math.cos(a)
            if not path or math.dist(path[-1], (x, y)) > 1e-10:
                path.append((x, y))

        def arc(a, b, r0, r1):
            # 平滑过渡的两端切向与相邻同心弧一致，整个回折带仍贴住圆角。
            count = max(2, math.ceil(span/.015))
            for j in range(count+1):
                u = j/count
                put(a+(b-a)*u, r0+(r1-r0)*u*u*(3-2*u))

        def turn(angle, r0, way):
            for j in range(17):
                t = math.pi*j/16
                put(angle, r0-bend_radius*(1-math.cos(t)), way*bend_radius*math.sin(t))
        pitch = 2*bend_radius
        valley = crest-back
        arc(0, valley-margin, radius, radius+pitch)
        arc(valley-margin, crest, radius+pitch, radius+pitch)
        turn(crest, radius+pitch, 1)
        arc(crest, valley, radius, radius)
        turn(valley, radius, -1)
        arc(valley, crest+margin, radius-pitch, radius-pitch)
        arc(crest+margin, span, radius-pitch, radius)
        return path

    # 只改变折回覆盖长度；纸张坐标、纸厚、名义转角半径及卷角均保持输入值。
    lo, hi = 0., crest-2*margin
    target = lengths[-1]
    if not cumulative(profile(lo))[-1] < target < cumulative(profile(hi))[-1]:
        raise ValueError("原纸弧长与该角的折位、纸厚或回折容量不匹配；需核实原片分区")
    for _ in range(50):
        mid = (lo+hi)/2
        if cumulative(profile(mid))[-1] < target:
            lo = mid
        else:
            hi = mid
    path = profile((lo+hi)/2)
    formed = cumulative(path)
    if abs(formed[-1]-target) > .002:
        raise ValueError("角折未能在 0.002 mm 网格容差内收纳全部原纸")

    def interpolate(points, distances, s):
        j = min(len(distances)-2, max(0, bisect.bisect_right(distances, s)-1))
        t = min(1., max(0., (s-distances[j])/(distances[j+1]-distances[j])))
        return tuple(a+t*(b-a) for a, b in zip(points[j], points[j+1]))

    # 原纸路径和折成的网格有各自的顶点。保留二者的所有拐点，避免用 UV 弦线切掉原纸折角。
    samples = sorted(set([*formed[:-1], *lengths[1:-1], target]))
    stations = [interpolate(path, formed, s) for s in samples]
    result = []
    for i, distance in enumerate(samples):
        flat = interpolate(flat_trace, lengths, distance)
        # 单位切线的角平分线给出实体前后表面，倒行段的法向随纸面一同翻转。
        tangents = []
        for k in (i-1, i):
            if 0 <= k < len(stations)-1:
                length = samples[k+1]-samples[k]
                tangents.append(tuple((b-a)/length for a, b in zip(stations[k], stations[k+1])))
        dx, dy = (sum(v[k] for v in tangents) for k in (0, 1))
        norm = math.hypot(dx, dy)
        normal = (sign*dy/norm, -sign*dx/norm, 0)
        if i == 0 or i == len(stations)-1:
            angle = start_angle if i == 0 else start_angle+sweep
            normal = (math.cos(angle), math.sin(angle), 0)
        result.append(paper_point(flat, sheet, (*stations[i], height), normal, thickness))
    return result


@dataclass
class SheetMesh:
    vertices_mm: list
    uv: list
    faces: list


def join_registered_rows(rows, tolerance_mm=.005):
    """连接已有原片配准的纸行。按中性面三角形的边及对角线复核纸长，再封闭正反面和裁边。"""
    if len(rows) < 2 or len(rows[0]) < 2 or any(len(row) != len(rows[0]) for row in rows):
        raise ValueError("需要有一一对应材料站点的相邻纸行")
    columns = len(rows[0])
    points = [p for row in rows for p in row]
    faces = []
    boundary = {}
    for row in range(len(rows)-1):
        for c in range(columns-1):
            a = row*columns+c
            for tri in ((a, a+1, a+columns+1), (a, a+columns+1, a+columns)):
                for i, j in zip(tri, (*tri[1:], tri[0])):
                    flat = math.dist(points[i].flat_mm, points[j].flat_mm)
                    formed = math.dist(points[i].neutral_mm, points[j].neutral_mm)
                    if abs(flat-formed) > tolerance_mm:
                        raise ValueError("纸行配准不满足中性面守长，需核实走纸或细分曲线")
                    key = tuple(sorted((i, j)))
                    if key in boundary:
                        del boundary[key]
                    else:
                        boundary[key] = (i, j)
                faces.append(tri)
    # 正面朝纸的外侧。翻转走纸方向时也一并翻转裁边和背面。
    p, q, r = (points[i] for i in faces[0])
    u = [b-a for a, b in zip(p.neutral_mm, q.neutral_mm)]
    v = [b-a for a, b in zip(p.neutral_mm, r.neutral_mm)]
    cross = (u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0])
    reverse = sum(x*(a-b) for x, a, b in zip(cross, p.outside_mm, p.inside_mm)) < 0
    n = len(points)
    mesh = [*faces, *(tuple(i+n for i in reversed(tri)) for tri in faces)]
    mesh.extend((j, i, i+n, j+n) for i, j in boundary.values())
    if reverse:
        mesh = [tuple(reversed(face)) for face in mesh]
    return SheetMesh([p.outside_mm for p in points]+[p.inside_mm for p in points],
                     [p.uv for p in points]*2, mesh)
