"""四角扇折方杯和两端收尖的树叶杯。只使用 M32 已逐峰点数的款。"""

from math import cos, pi, sin


def _square_outline(row):
    """每个角六峰，五条峰间折沟；平直部分只略向内收，和实拍俯视一致。"""
    points = []
    radius = 0.57 if row == 104 else 0.52
    # 软纸口前后扇开的范围有差别。用两款各自的侧视和俯视观察值，保留方底。
    radii = ([(.55, .55), (.58, .55), (.55, .67), (.51, .65)] if row == 104 else [(radius, radius)] * 4)
    signs = [(1,1), (-1,1), (-1,-1), (1,-1)]
    corners = []
    for side, ((rx, ry), (sx, sy)) in enumerate(zip(radii, signs)):
        corner = []
        for i in range(61):
            q = i / 60 if side % 2 == 0 else 1 - i / 60
            theta = q * pi / 2
            trough = (0.5 - 0.5 * cos(10 * pi * q)) ** 0.55
            corner.append((sx*(1-rx+(rx-.13*trough)*cos(theta)),
                           sy*(1-ry+(ry-.13*trough)*sin(theta)), trough))
        corners.append(corner)
    fall = (.15, .185, .25, .185) if row == 104 else (.125, .13, .15, .12)
    for k, corner in enumerate(corners):
        points.extend(corner)
        start, end = corner[-1], corners[(k+1)%4][0]
        for i in range(1,24):
            q = i / 24
            sag = sin(pi*q)**.29
            x = start[0]*(1-q)+end[0]*q
            y = start[1]*(1-q)+end[1]*q
            if k % 2 == 0:
                y *= 1 - fall[k]*sag
            else:
                x *= 1 - fall[k]*sag
            points.append((x,y,sag))
    return points


def _leaf_outline():
    """两弧各有十八道峰；两个尖端为两条弧共用，全周三十八道。"""
    points = []
    # 用连续弧长等分每边，尖端不会因等角取点挤成一团。
    arc = []
    length = 0
    steps = 512
    for i in range(steps + 1):
        t = i / steps
        x = 1 - 2 * t
        y = (4 * t * (1 - t)) ** 0.92
        if arc:
            length += ((x - arc[-1][1]) ** 2 + (0.615 * (y - arc[-1][2])) ** 2) ** 0.5
        arc.append((length, x, y))
    for direction in (1, -1):
        segment = 0
        for i in range(19 * 12):
            f = i / (19 * 12)
            distance = f * length
            while arc[segment + 1][0] < distance:
                segment += 1
            s0, x0, y0 = arc[segment]
            s1, x1, y1 = arc[segment + 1]
            p = (distance - s0) / (s1 - s0)
            x, y = x0 + p * (x1 - x0), y0 + p * (y1 - y0)
            trough = (0.5 - 0.5 * cos(38 * pi * f)) ** 0.6
            points.append((direction * x * (1 - 0.052 * trough),
                           direction * y * (1 - 0.079 * trough), trough))
    return points


def photo_mesh(variant, mesh_class):
    """输入 catalog 的毫米尺寸，Mesh.vertex 负责统一换算为米。"""
    d = variant["modelMm"]
    square = variant["row"] in (102, 104)
    if not square and variant["row"] != 105:
        raise ValueError("没有对应的 M32 方形或树叶形纸杯照片")
    wall = 0.14  # 展示薄边；确认表提供克重，未提供单层厚度。
    outline = _square_outline(variant["row"]) if square else _leaf_outline()
    mesh = mesh_class()
    # 顶圈和底圈单独定长宽；底边折线收平，内外侧实际连接。
    shape = []
    for x, y, trough in outline:
        if square:
            bx = min(0.88, max(-0.88, x))
            by = min(0.88, max(-0.88, y))
            # 杯底四角比杯口平整；同一角的各峰在底部汇聚。
            if abs(x) > 0.4 and abs(y) > 0.4:
                sx, sy = (1 if x > 0 else -1), (1 if y > 0 else -1)
                dx, dy = abs(x) - 0.4, abs(y) - 0.4
                norm = (dx * dx + dy * dy) ** 0.5
                bx = sx * (0.43 + 0.45 * dx / norm)
                by = sy * (0.43 + 0.45 * dy / norm)
        else:
            bx, by = x / (1 - 0.052 * trough), y / (1 - 0.079 * trough)
        shape.append((bx, by, x, y, trough))

    def span(k):
        values = [point[k] for point in shape]
        return max(values) - min(values)

    spans = [span(i) for i in range(4)]

    def ring(t, inside):
        points = []
        for bx, by, tx, ty, trough in shape:
            x = (1 - t) * bx * d["baseX"] / spans[0] + t * tx * d["topX"] / spans[2]
            y = (1 - t) * by * d["baseY"] / spans[1] + t * ty * d["topY"] / spans[3]
            height = t * d["height"] * (1 - 0.045 * trough * t)
            if inside:
                x *= 1 - 2 * wall / d["topX"]
                y *= 1 - 2 * wall / d["topY"]
                height += wall * (1 - t)
            points.append(mesh.vertex(x, y, height))
        return points

    levels = (0, 0.025, 0.13, 0.40, 0.72, 1)
    previous = ring(0, False)
    mesh.cap(previous, 0, reverse=True)
    for t in levels[1:]:
        following = ring(t, False)
        mesh.bridge(previous, following, 0)
        previous = following
    for t in reversed(levels):
        following = ring(t, True)
        mesh.bridge(previous, following, 1)
        previous = following
    mesh.cap(previous, 1)
    return mesh
