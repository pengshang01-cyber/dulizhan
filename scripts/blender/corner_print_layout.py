"""两款卷口杯的手量效果图。纸上各点用工厂刀模的毫米坐标，未分配的纸单独留出。"""
import json
import math
import sys
from functools import lru_cache
from pathlib import Path

from corner_blank import Sheet
from forming import Dimensions, Form, mix, stations, fact
from registered_cup import registration_check


def between(a, b, t):
    return tuple(mix(x, y, t) for x, y in zip(a, b))


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


class PrintLayout:
    def __init__(self, spec, variant):
        self.sheet = Sheet(spec["blank"]["cutPathMm"])
        self.d = Dimensions.read(variant["body"], spec["modelAppearance"], spec["shape"])
        self.axes = registration_check(spec, variant)["axes"]
        self.center = ((self.sheet.left + self.sheet.right) / 2, (self.sheet.top + self.sheet.bottom) / 2)
        if any(a["outerWallMm"] is None or a["rimPaperMm"] is None for a in self.axes):
            raise ValueError("此规格缺少工厂手量数")

    def hit(self, start, normal):
        # 与真正的裁切路径求交。包围盒的宽度与两条直边中央的间距并不总相同。
        hits = []
        for a, b in zip(self.sheet.outline, self.sheet.outline[1:]):
            edge = (b[0] - a[0], b[1] - a[1])
            denom = cross(normal, edge)
            if abs(denom) < 1e-10:
                continue
            delta = (a[0] - start[0], a[1] - start[1])
            distance, u = cross(delta, edge) / denom, cross(delta, normal) / denom
            if distance > 0 and -1e-9 <= u <= 1 + 1e-9:
                hits.append(distance)
        if not hits:
            raise ValueError("从杯底找不到原纸的裁切边")
        return min(hits)

    @lru_cache(maxsize=4096)
    def marks(self, q):
        x, y = self.d.xy(0, q)
        start = (self.center[0] + x, self.center[1] + y)
        a, b = self.d.xy(0, q - 1e-6), self.d.xy(0, q + 1e-6)
        length = math.dist(a, b)
        normal = ((b[1] - a[1]) / length, (a[0] - b[0]) / length)
        span = self.hit(start, normal)
        # 直边中央严格用手量值。转到四角时，按两个相邻方向的份额平滑过渡。
        # 这是画效果图的约定；既不估计实际纸张伸长，也不把差额塞进角折。
        wall, rim = 0., 0.
        for i, component in enumerate(normal):
            axis = self.axes[i]
            available = axis["dieCenterToEdgesMm"][int(component > 0)] - self.d.base[i] / 2
            weight = component ** 2 * span / available
            wall += weight * axis["outerWallMm"]
            rim += weight * axis["rimPaperMm"]
        if not 0 < wall <= span - rim < span:
            raise ValueError("杯壁和卷边纸带重叠，不能按手量值画图")
        return tuple((start[0] + normal[0] * d, start[1] + normal[1] * d)
                     for d in (0., wall, span - rim, span))

    def uv(self, point):
        s = self.sheet
        return ((point[0] - s.left) / (s.right - s.left), (s.bottom - point[1]) / (s.bottom - s.top))

    def base(self, xy):
        return self.uv((self.center[0] + xy[0], self.center[1] + xy[1]))

    def band(self, q, f, rim=False):
        a, b, c, d = self.marks(q)
        return self.uv(between(c, d, f) if rim else between(a, b, f))

    def diagram(self, spec, variant):
        marks = [self.marks(i / 512) for i in range(512)]
        body = variant["body"]
        st = stations(spec["shape"], fact(body, "pleatCount"), per_corner=fact(body, "pleatsPerCorner"),
                      direction=fact(body, "pleatDirectionTopView"))
        # 标出模型回折的部分。相邻纸面在这些位置遮挡，实际印刷打样才可定准。
        folds = []
        for i, s in enumerate(st):
            following = st[(i + 1) % len(st)]
            q1 = following.q if i + 1 < len(st) else following.q + 1
            if q1 + following.shift < s.q + s.shift:
                l, r = self.marks(s.q), self.marks(following.q)
                folds.append([between(l[0], l[1], .12), l[1], r[1], between(r[0], r[1], .12)])
        return dict(cut=spec["blank"]["cutPathMm"], bands=list(zip(*marks)), folds=folds,
                    axes=self.axes, center=self.center, bounds=[self.sheet.left, self.sheet.top,
                    self.sheet.right, self.sheet.bottom], pleats=fact(body, "pleatsPerCorner"))


class CornerPrintForm(Form):
    def __init__(self, spec, variant):
        super().__init__(variant["body"], spec["modelAppearance"], spec["shape"])
        self.print_layout = PrintLayout(spec, variant)
        self.wall_f, self.rim_f = {}, {}

    def wall_point(self, s, f, inset=0, optical=False):
        point = super().wall_point(s, f, inset, optical)
        if not optical:
            self.wall_f[point] = f
        return point

    def lip_point(self, s, degree, back=False):
        point = super().lip_point(s, degree, back)
        self.rim_f[point] = (degree + 132) / 474
        return point

    @staticmethod
    def set_print_coords(patch, coords):
        patch.uv = [[coords[i] for i in face] for face in patch.faces]

    def strip(self, name, material, rows, uv_type="band"):
        patch = super().strip(name, material, rows, uv_type)
        coords = []
        for row in rows:
            for s, point in zip(self.st, row):
                if name == "Rim":
                    uv = self.print_layout.band(s.q, self.rim_f[point], rim=True)
                elif point in self.wall_f:
                    uv = self.print_layout.band(s.q, self.wall_f[point])
                elif name in ("Exterior", "Interior") and point in self.rim_f:
                    # 实体在这里相接；两侧分别取杯壁末端和卷纸起点，跨过未知带。
                    uv = self.print_layout.band(s.q, 1)
                else:
                    uv = self.print_layout.base(point[:2])
                coords.append(uv)
        self.set_print_coords(patch, coords)
        return patch

    def disk(self, name, material, edge, up):
        super().disk(name, material, edge, up)
        patch = self.patches[-1]
        self.set_print_coords(patch, [self.print_layout.base(p[:2]) for p in patch.points])


if __name__ == "__main__":
    source = json.loads(Path(sys.argv[1]).read_text(encoding="utf8"))
    sample = next(v for v in source["variants"] if v["id"] == source["blank"]["variant"])
    print(json.dumps(PrintLayout(source, sample).diagram(source, sample), separators=(",", ":"), allow_nan=False))
