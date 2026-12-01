"""按毫米构造压纸的中性展开位置、折回的实物截面，以及卷纸的两侧表面。"""
import math
import random
from bisect import bisect_right
from dataclasses import dataclass, field, replace

TAU = 2 * math.pi
CORNER_CUPS = ("square-rolled-rim", "rectangular-rolled-rim")


def mix(a, b, f):
    return a + (b - a) * f


def clamp(x):
    return max(0.0, min(1.0, x))


def smooth(x):
    x = clamp(x)
    return x * x * (3 - 2 * x)


def fact(record, key):
    entry = record.get(key) or {}
    return entry.get("value") if entry.get("status") == "verified" else None


@dataclass
class Dimensions:
    base: tuple
    top: tuple
    height: float
    corners: tuple
    shape: str

    @classmethod
    def read(cls, part, appearance, shape):
        g = part["geometry"]
        def pair(end):
            diameter = fact(g, end + "DiameterMm")
            return (diameter, diameter) if diameter else (fact(g, end + "LengthMm"), fact(g, end + "WidthMm"))
        bottom, top, h = pair("base"), pair("top"), fact(g, "heightMm")
        if not all((*bottom, *top, h)):
            return None
        def radius(end, size):
            measured = fact(g, end + "CornerRadiusMm")
            if measured is not None:
                return measured
            estimate = appearance.get("cornerRadiusMm", {}).get(end, {}).get("value")
            if estimate is not None:
                return estimate
            return min(size) * appearance.get(end + "CornerFraction", 0)
        radii = (radius("base", bottom), radius("top", top))
        return cls(bottom, top, h, radii, shape)

    def xy(self, f, u, inset=0):
        w, d = (mix(a, b, f) - 2 * inset for a, b in zip(self.base, self.top))
        if self.shape == "round-rolled-rim":
            angle = TAU * (u - .25)
            return w / 2 * math.cos(angle), d / 2 * math.sin(angle)
        face = math.floor(4 * u) % 4
        t = (4 * u) % 1
        half, depth = ((w / 2, d / 2) if face % 2 == 0 else (d / 2, w / 2))
        radius = max(.015, min(half, depth, mix(*self.corners, f) - inset))
        if t < .25 or t > .75:
            left = t < .25
            angle = math.pi * ((.75 if left else 1.25) - t)
            x = (-1 if left else 1) * (half - radius) + radius * math.cos(angle)
            y = -depth + radius - radius * math.sin(angle)
        else:
            x = (t - .5) * 4 * (half - radius)
            y = -depth
        return ((x, y), (-y, x), (-x, -y), (y, -x))[face]

    def print_uv(self, q, height, face):
        f = clamp(height / self.height)
        if self.shape == "round-rolled-rim":
            a, b = self.base[0] / 2, self.top[0] / 2
            slant = math.hypot(self.height, b - a)
            outer = b * slant / (b - a)
            rho = mix(a * slant / (b - a), outer, f)
            theta = -math.pi / 2 + (q - .5) * TAU * (b - a) / slant
            return ((outer + 10 + rho * math.cos(theta)) / (2 * outer + 20),
                    1 - (outer + 22 + rho * math.sin(theta)) / (outer + 32))
        length, width = (max(a, b) for a, b in zip(self.base, self.top))
        slopes = [math.hypot(self.height, (self.top[i] - self.base[i]) / 2) for i in (1, 0)]
        x, y = self.xy(f, q)
        along = (x, y, -x, -y)[face]
        center = 20 + length + width / 2 if face % 2 else 10 + length / 2
        slope = slopes[face % 2]
        y0 = 22 if face < 2 else 32 + slope
        return (center + along) / (length + width + 30), 1 - (y0 + (1 - f) * slope) / (2 * max(slopes) + 43)


@dataclass(frozen=True)
class Station:
    q: float
    shift: float = 0
    relief: float = 0
    crimp: float = 0
    lean: float = 0
    sharp: bool = False
    lip_crimp: float = 0
    gather: float = 0
    bend_weight: float = 0


# 第一列沿未折叠纸张递增；第二列在折峰后倒退，随后再前进，形成真的 Z 形叠层。
# 窄小的转角平台保留纸片厚度和折边高光。段内的大部分宽度用于平纸面。
CREASE = (
    (0, 0, -.14, 0), (.14, .14, -.12, 0), (.32, .32, -.084, 0), (.45, .46, -.02, .02),
    (.53, .58, .06, .16), (.59, .70, .40, .65), (.615, .745, .51, .94),
    (.625, .752, .50, 1), (.637, .746, .36, .91), (.69, .591, .11, .47),
    (.706, .558, -.13, .34), (.718, .554, -.31, .24), (.73, .565, -.35, .17),
    (.77, .655, -.30, .08), (.86, .81, -.22, .01), (.94, .935, -.17, 0),
)

# 方、长杯的外层纸沿圆角切向贴伏，只在折端以很小半径折回。
# 第三列为基准弧面上的径向偏移（mm），限制三层纸之外的棱面宽度。
CORNER_CREASE = (
    (0, 0, 0, 0), (.14, .14, .003, 0), (.32, .32, .024, 0), (.45, .46, .050, .02),
    (.53, .58, .089, .16), (.59, .70, .112, .65), (.615, .745, .118, .94),
    (.625, .752, .112, 1), (.637, .746, .061, .91), (.69, .591, .001, .47),
    (.706, .558, -.045, .34), (.718, .554, -.086, .24), (.73, .565, -.095, .17),
    (.77, .655, -.087, .08), (.86, .81, -.053, .01), (.94, .935, -.013, 0),
)
CORNER_RELIEF_SPAN = max(row[2] for row in CORNER_CREASE) - min(row[2] for row in CORNER_CREASE)


def stations(shape, count, seed=5039, *, per_corner=None, direction=None):
    rng = random.Random(seed)
    origin = 0.0
    spans = []
    if shape == "round-rolled-rim":
        if not count:
            raise ValueError("圆杯需要核实的褶数")
        # 相邻纸面的宽窄有连续变化，实际折峰之间的节距在工厂给定的 ±15% 内。
        widths = [1 + .079 * math.sin(TAU * (3 * i / count + .13)) +
                  .018 * math.sin(TAU * (i / count + .03)) + rng.uniform(-.010, .010)
                  for i in range(count)]
        start = 0
        full_turn = sum(widths)
        for width in widths:
            end = start + width / full_turn
            spans.append((start, end))
            start = end
    elif shape in CORNER_CUPS:
        if not count or count % 4 or (per_corner is not None and count != 4 * per_corner):
            raise ValueError("四角卷口杯的总褶数必须是每角褶数的四倍")
        per_corner = per_corner or count // 4
        # 参数边界穿过每个圆角的中心。一个完整的圆角横跨相邻两面的各半段圆弧。
        # 展开一圈后才在 UV 接缝处切开，直边不含任何压褶。
        origin = 1 / 16
        for k in range(1, 5):
            start = k / 4 - .060
            # 转台上角部折线间距略有变化；固定种子，折数与圆弧两端不动。
            weights = [rng.uniform(.87, 1.13) for _ in range(per_corner)]
            total = sum(weights)
            for weight in weights:
                end = start + .120 * weight / total
                spans.append((start, end))
                start = end
    else:
        for face in (1, 3):
            spans.extend(((face + a) / 4, (face + b) / 4) for a, b in ((.210, .300), (.705, .795)))
    result = []
    def plain(a, b):
        n = math.ceil((b - a) * 160 - 1e-8)
        for i in range(n):
            result.append(Station(mix(a, b, i / n)))
    start = origin
    for a, b in spans:
        plain(start, a)
        width = b - a
        amp = rng.uniform(.83, 1.09) if shape in CORNER_CUPS else rng.uniform(.92, 1.08)
        slant = rng.uniform(-.020, .020) * width
        for q, t, rad, crimp in (CORNER_CREASE if shape in CORNER_CUPS else CREASE):
            lip_crimp = math.exp(-((q - .68) / .205)**2) * math.sin(math.pi * q)
            # 折峰和折谷进入卷管时压在一起。沿管的参数仍单调，不会翻出三角形纸片。
            if q <= .59:
                mouth = q * .64 / .59
            elif q <= .74:
                mouth = .64 + (q - .59) * .035 / .15
            else:
                mouth = .675 + (q - .74) * .325 / .26
            result.append(Station(mix(a, b, q), (t - q) * width, rad * amp, crimp * amp,
                                  slant * math.sin(math.pi * q), q in (.625, .718), lip_crimp, (mouth - q) * width, math.sin(math.pi * q)**2))
        start = b
    plain(start, origin + 1)
    # xy 的 q 从杯口上方看逆时针递增，CREASE 的外层折峰也伸向 +q。
    # 镜像纸带位置和沿边位移，让外层折峰压向顺时针，厚度、绕面法线和 UV 顺序保持一致。
    if direction == "clockwise":
        result = [replace(s, q=-s.q, shift=-s.shift, lean=-s.lean, gather=-s.gather) for s in result]
    result = sorted((replace(s, q=s.q % 1) for s in result), key=lambda s:s.q)
    if shape != "round-rolled-rim":
        for seam in (0, .25, .5, .75):
            if any(abs(s.q - seam) < 1e-9 for s in result):
                continue
            # 纸板展开面需要独立 UV 接缝。插值当前折面，接缝本身不制造额外的棱。
            hi = next((i for i, s in enumerate(result) if s.q > seam), 0)
            left, right = result[hi - 1], result[hi]
            t = ((seam - left.q) % 1) / ((right.q - left.q) % 1)
            def value(key):
                return mix(getattr(left, key), getattr(right, key), t)
            result.insert(hi, Station(seam, value("shift"), value("relief"), value("crimp"),
                                      value("lean"), False, value("lip_crimp"), value("gather"), value("bend_weight")))
    return sorted(result, key=lambda s:s.q)


@dataclass
class Patch:
    name: str
    material: str
    points: list = field(default_factory=list)
    faces: list = field(default_factory=list)
    uv: list = field(default_factory=list)
    detail: list = field(default_factory=list)
    sharp_edges: set = field(default_factory=set)
    optical_points: list = field(default_factory=list)


ATLAS = {
    "Exterior": (.012, .014, .988, .342), "Interior": (.012, .36, .988, .68),
    "Rim": (.012, .704, .738, .902), "Foot": (.012, .922, .738, .985),
    "Floor": (.762, .705, .982, .838), "Underside": (.762, .855, .982, .985),
}


class Form:
    def __init__(self, part, appearance, shape):
        self.d = Dimensions.read(part, appearance, shape)
        self.st = stations(shape, fact(part, "pleatCount"), per_corner=fact(part, "pleatsPerCorner"),
                           direction=fact(part, "pleatDirectionTopView"))
        self.skin = fact(part, "paperThicknessMm") or min(self.d.base) * .0035
        self.rw = fact(part, "rimWidthMm") or min(self.d.top) * .014
        self.rh = fact(part, "rimThicknessMm") or self.rw * .83
        self.box = shape == "box"
        self.round = shape == "round-rolled-rim"
        self.corner_cup = shape in CORNER_CUPS
        self.seen_edges = {}
        self.seen_rows = {}
        if (shape == "square-rolled-rim" and self.d.base == (65, 65) and
                self.d.top == (85, 85) and self.d.height == 35):
            # 每条记录是可见折缘在 60% 壁高处的周向坐标，以及随壁高的倾斜。
            # 两个角来自注册后的 F49、F122。F48、F124 留作独立画面验证。
            for corner, observed in ((.25, {2: (.2615, -.006), 3: (.2895, -.016)}),
                                     (.75, {0: (.6967, -.010), 1: (.7257, -.019)})):
                crests = [s for s in self.st if abs(s.q-corner) < .063 and s.sharp and s.shift > 0]
                self.seen_edges[corner] = (crests, observed)
            # 相邻原站点之间补点，让狭窄的压边有独立曲面法线；不增加一道回折。
            detailed = []
            for a, b in zip(self.st, self.st[1:]):
                detailed.append(a)
                if not any(abs(a.q-anchors[i].q) < .014 for anchors, obs in self.seen_edges.values() for i in obs):
                    continue
                count = math.ceil((b.q-a.q)/.00074)
                for j in range(1, count):
                    values = {k: mix(getattr(a, k), getattr(b, k), j/count) for k in vars(a) if k != "sharp"}
                    detailed.append(Station(**values))
            self.st = [*detailed, self.st[-1]]
        self.patches = []

    def wall_angle(self, s, f, grow, join):
        phase = TAU * (s.q * 5 + .18)
        bend = .0023*math.sin(phase+2.1*f)+.0010*math.sin(TAU*(11*s.q+.41)-6.2*f)
        if self.corner_cup:
            bend *= .47
        elif self.round:
            bend *= .76
        shift = s.shift*grow*(smooth(f/.14) if self.corner_cup else 1)
        angular = shift+(s.lean+bend*s.bend_weight)*math.sin(math.pi*f)
        return s.q + angular*(1-join) + s.gather*join

    def seen_edge(self, u, f, grow, join):
        """在两边切点间单调移动折缘，保留返回段。额外斜率仅用于拟合可见反光。"""
        corner = .25 if u < .5 else .75
        if abs(u-corner) > .063:
            return u, 0, 0
        key = (corner, f)
        if key not in self.seen_rows:
            anchors, observed = self.seen_edges[corner]
            old = [corner-.063, *[self.wall_angle(s, f, grow, join) for s in anchors], corner+.063]
            new = old.copy()
            location_weight = smooth(f/.14)
            weight = location_weight*(1-smooth((f-.91)/.075))
            for i, (coordinate, lean) in observed.items():
                new[i+1] = mix(old[i+1], coordinate+lean*(f-.60), location_weight)
            self.seen_rows[key] = old, new, [new[i+1] for i in observed], weight
        old, new, edges, weight = self.seen_rows[key]
        i = max(0, min(len(old)-2, bisect_right(old, u)-1))
        mapped = mix(new[i], new[i+1], (u-old[i])/(old[i+1]-old[i]))
        radius = mix(*self.d.corners, f)-.8*self.rw*f
        relief = clearance = 0.
        for j, pos in enumerate(edges):
            arc = (mapped-pos)*4*math.pi*radius
            if abs(arc) < 2.5:
                amplitude = (.30, .72)[j] if corner == .25 else (.83, 1.00)[j]
                relief += amplitude*(-math.exp(-.5*(arc/.40)**2)+.22*math.exp(-.5*((arc-.83)/.36)**2))
                clearance = max(clearance, .28*math.exp(-.5*(arc/1.03)**2))
        return mapped, relief*weight, clearance*weight

    def wall_point(self, s, f, inset=0, optical=False):
        if not self.box:
            grow = .27 + .73 * smooth(f / .78)
            # 折线随纸面弯曲，近底贴平。最后约 3 mm 将叠纸连续收进管底的同一条接线。
            join = smooth((f - .89) / .11)
            u = self.wall_angle(s, f, grow, join)
            if self.corner_cup:
                # 在底圈让角折逐渐贴平，以闭合弧面连接杯底。折谷到折峰保留真实逆行段。
                depth = smooth(f / .12) * (.46 + .54 * smooth(f / .72))
                relief = s.relief * depth
                if self.seen_edges:
                    u, edge_relief, clearance = self.seen_edge(u, f, grow, join)
                    # F49 在 x=480–515 px 只有很弱的反光。保留回折并让折唇贴近弧面。
                    if .213 < s.q < .245:
                        relief *= 1-.78*smooth((s.q-.213)/.006)*smooth((.245-s.q)/.006)
                    # 同一 F122 侧光下，左端四个像素行只见微弱的折缘；正前方保留已定位的强线。
                    if abs(s.q-.50)<.062:
                        relief *= 1-.80*smooth((.062-abs(s.q-.50))/.008)
                    # 渲染折缘的反光斜率单独输出为表面法线；实际纸面仅随转角浅幅起伏。
                    relief += edge_relief if optical else .25*edge_relief
                    if inset:
                        inset += .30*clearance
                if inset:
                    # 压叠处的内外可见面之间要容纳回折的纸层，白纸内衬才不会穿到外侧。
                    inset += 1.6 * depth * s.bend_weight * max(0, CORNER_RELIEF_SPAN - self.skin)
            else:
                relief = s.relief * (1.58 if self.round else 1.48) * grow
            wall_inset = .80 * self.rw * f - relief
            initial = self.d.xy(f, u, wall_inset + inset)
            contact = self.lip_point(s, -132, back=inset > 0)
            z = f * (self.d.height - 1.12 * self.rh)
            return (mix(initial[0], contact[0], join), mix(initial[1], contact[1], join),
                    mix(z, contact[2] - .16, join))
        # 长方纸盒两道接缝和盒口压线沿用已核对的盒身。
        z = f * (self.d.height - self.rh * 1.25)
        strength = .19 + .81 * smooth(f / .40)
        crease_phase = math.sin(TAU * (7 * s.q + .21))
        kink = .0016 * crease_phase * math.exp(-((f - .22 - .035 * crease_phase) / .067)**2)
        angle = s.q + (s.shift * strength + s.lean * math.sin(f * math.pi) + kink * s.crimp) * .70
        depth = 1.16
        bow = math.sin(TAU * (s.q * 3 + .12)) * math.sin(f * math.pi) * .10
        # 卷边下面可见一条有断续的压线；侧光下宽纸面仍保持平整。
        collar = .874 + .018 * math.sin(TAU * (4 * s.q + .14)) + .013 * crease_phase
        continuity = .52 + .32 * math.cos(TAU * (3 * s.q + .02)) + .15 * crease_phase
        shoulder = .17 * math.exp(-((f - collar) / .025)**2) * (1 - .62 * s.crimp) * continuity
        upper_roll = .21 * math.exp(-((f - collar - .036) / .030)**2) * continuity
        dent = .19 * crease_phase * math.exp(-((f - .22) / .058)**2) * s.crimp
        inner = inset + (self.rw * .44) * f - s.relief * depth * strength + shoulder - upper_roll - bow + dent
        x, y = self.d.xy(f, angle, inner)
        return x, y, z

    def lip_point(self, s, degree, back=False):
        d = self.d
        a = math.radians(degree)
        if not self.box:
            # 圆截面绕满一圈后将纸尾收入管内；起点从管底偏内侧接住侧壁。
            # 压褶留下宽缓的局部压痕，管的外包仍为实测宽厚。
            travel = (degree + 132) / 474
            roll = 1 - .31 * smooth((travel - .78) / .22)
            if self.corner_cup:
                # 杯壁向上进入卷管的内下象限，再向上、向外绕卷。外壁连续接管的内圈，
                # 内衬连续接管的外圈，两面到口沿仍按真实纸厚分开。
                a = math.radians(96 - degree)
                # 转过最低点后把下一圈收入至少一个纸厚，给杯壁接入的纸头留出位置。
                angle_travel = degree + 132
                wrap_inset = self.skin / (self.rw / 2) + .065
                roll = 1 - wrap_inset * smooth((angle_travel - 318) / 34) - .065 * smooth((angle_travel - 360) / 114)
            inner_wrap = not back if self.corner_cup else back
            if inner_wrap:
                roll -= self.skin / (self.rw / 2)
            crimp = s.lip_crimp
            wave = .110 * math.sin(TAU * (3 * s.q + .12)) + .060 * math.sin(TAU * (7 * s.q + .46)) + .135 * crimp
            oval = .060 * math.sin(TAU * (2 * s.q + .19)) + .080 * crimp
            radius = self.rw * .502
            half_h = self.rh * .504
            inset = self.rw / 2 - oval - radius * roll * math.cos(a)
            if self.corner_cup:
                # 管的最外母线严格沿照片测得的圆角，轻微起伏留在高度和内侧弧面。
                inset = self.rw / 2 * (1 - roll * math.cos(a)) - .24 * oval * math.sin(a)**2
                wave *= .48
            mouth = s.q + s.gather
            if self.seen_edges:
                # 已定位的折缘在卷边的接线处继续单调排列，避免靠口一段突然拐回旧位置。
                mouth = self.seen_edge(mouth,1,1,1)[0]
            x, y = d.xy(1, mouth, inset)
            return x, y, d.height - half_h + wave + half_h * roll * math.sin(a) * (1 - .025 * crimp)
        travel = (degree + 108) / 448
        # 一整圈以上的卷纸，末端回收入管；返回的一层是同一条纸的另一面。
        roll = 1 - .34 * smooth((travel - .54) / .46) - (self.skin / max(self.rw / 2, .2) if back else 0)
        fold = s.crimp
        # 预留整个杯口外包校准的余量，使未受挤压处卷管的典型直径保持实测值。
        h = self.rh * .510
        wave = (.22 * math.sin(TAU * (s.q * 3 + .12)) + .10 * math.sin(TAU * (s.q * 7 + .46)) +
              .40 * fold - .10) * (.12 if self.box else 1)
        oval = (.10 * math.sin(TAU * (s.q * 2 + .19)) + .23 * fold) * (.13 if self.box else 1)
        squeeze = 1 - .048 * fold
        inset = self.rw / 2 - oval - self.rw * .510 * roll * math.cos(a) * (1 + .034 * fold)
        x, y = d.xy(1, s.q + s.shift * .12, inset)
        return x, y, d.height - h + wave + h * roll * math.sin(a) * squeeze

    def strip(self, name, material, rows, uv_type="band"):
        result = Patch(name, material)
        n = len(self.st)
        result.points = [p for row in rows for p in row]
        atlas = ATLAS.get(name, (.01, .01, .99, .99))
        for h in range(len(rows) - 1):
            for i, s in enumerate(self.st):
                k = (i + 1) % n
                lo = s.q
                hi = self.st[k].q if k else 1
                a = h * n + i
                b = h * n + k
                vertices = (a, b, b + n, a + n)
                result.faces.append(vertices)
                chart = math.floor(((lo + hi) / 2) * 4) % 4
                uv = []
                detail = []
                for ix, q, j in zip(vertices, (lo, hi, hi, lo), (h, h, h + 1, h + 1)):
                    v = j / (len(rows) - 1)
                    if uv_type == "wall":
                        uv.append(self.d.print_uv(q, result.points[ix][2], chart))
                    else: uv.append((q, v))
                    detail.append((mix(atlas[0], atlas[2], q), mix(atlas[1], atlas[3], v)))
                result.uv.append(uv)
                result.detail.append(detail)
                if s.sharp and name in ("Interior", "Exterior"):
                    result.sharp_edges.add((a, a + n))
        self.patches.append(result)
        return result

    def disk(self, name, material, edge, up):
        result = Patch(name, material)
        result.points = [(0., 0., edge[0][2]), *edge]
        atlas = ATLAS.get(name, (.01, .01, .99, .99))
        xmax = max(abs(p[0]) for p in edge)
        ymax = max(abs(p[1]) for p in edge)
        for i in range(len(edge)):
            a = i + 1
            b = (i + 1) % len(edge) + 1
            tri = (0, a, b) if up else (0, b, a)
            result.faces.append(tri)
            uv = [(.5 + result.points[j][0] / (2 * xmax), .5 + result.points[j][1] / (2 * ymax)) for j in tri]
            result.uv.append(uv)
            result.detail.append([(mix(atlas[0], atlas[2], u), mix(atlas[1], atlas[3], v)) for u, v in uv])
        self.patches.append(result)

    def row(self, fn):
        return [fn(s) for s in self.st]

    def body(self):
        d = self.d
        levels = (0, .025, .085, .16, .21, .26, .32, .45, .62, .78, .824, .845, .865, .884, .903, .925, .954, .976, 1)
        if not self.box:
            levels = (0, .035, .095, .16, .24, .34, .45, .57, .67, .76, .83, .865, .89, .914, .94, .964, .984, 1)
        outer = [self.row(lambda s:self.wall_point(s, f)) for f in levels]
        curl_angles = sorted(set([-108 + 448 * i / 49 for i in range(50)] + [-90, 0, 90, 180, 270]))
        if not self.box:
            curl_angles = sorted(set([-132 + 474 * i / 40 for i in range(41)] + [-90, 0, 90, 180, 270]))
        if self.corner_cup:
            curl_angles = sorted(set(curl_angles + [-84, 6, 96, 186, 276]))
        outside = [self.row(lambda s:self.lip_point(s, a)) for a in curl_angles]
        inside = [self.row(lambda s:self.lip_point(s, a, True)) for a in reversed(curl_angles)]
        inner = [self.row(lambda s:self.wall_point(s, f, self.skin)) for f in reversed(levels[1:])]
        def bottom(s, factor, z):
            x, y = d.xy(0, s.q, self.skin * factor)
            return x, y, z
        underside = self.row(lambda s:bottom(s, 2.1, self.skin * .8))
        floor = self.row(lambda s:bottom(s, 3.3, self.skin * 2.4))
        self.disk("Underside", "PaperExterior", underside, False)
        self.strip("Foot", "PaperExterior", [underside, outer[0]])
        exterior = self.strip("Exterior", "PaperExterior", [*outer, outside[0]], "wall")
        if self.seen_edges:
            exterior.optical_points = [self.wall_point(s,f,optical=True) for f in levels for s in self.st]
            exterior.optical_points.extend(outside[0])
        self.strip("Rim", "RolledEdge", outside + inside)
        if not self.box:
            # 内壁折向平底时有连续弧面，反光条在此自然转弯。过渡半径仅用于外观。
            bend = min(self.rw * .62, inner[-1][0][2] - self.skin * 2.4)
            floor_z = self.skin * 2.4
            for degrees in (12, 32, 52, 70, 84):
                arc = math.radians(degrees)
                inset = self.skin + bend * (1 - math.cos(arc))
                height = floor_z + bend * (1 - math.sin(arc))
                inner.append(self.row(lambda s:(*d.xy(0, s.q, inset), height)))
            floor = self.row(lambda s:(*d.xy(0, s.q, self.skin + bend), floor_z))
        self.strip("Interior", "PaperLining", [inside[-1], *inner, floor], "wall")
        self.disk("Floor", "PaperLining", floor, True)
        self.fit(outer[0], outside + inside)
        return self.patches

    def fit(self, base, upper):
        top = [v for row in upper for v in row]
        def bounds(v):
            return [(min(p[i] for p in v), max(p[i] for p in v)) for i in (0, 1)]
        bottom_bounds, top_bounds = bounds(base), bounds(top)
        peak = max(p[2] for p in top)
        def fitted(points):
            adjusted = []
            for x, y, z in points:
                f = smooth(z / (self.d.height * .85))
                xy = []
                for i, c in enumerate((x, y)):
                    def calibrate(size, bounds):
                        lo, hi = bounds[i]
                        return (c - (hi + lo) / 2) * size[i] / (hi - lo)
                    xy.append(mix(calibrate(self.d.base, bottom_bounds), calibrate(self.d.top, top_bounds), f))
                adjusted.append((*xy, z * self.d.height / peak))
            return adjusted
        for patch in self.patches:
            patch.points = fitted(patch.points)
            if patch.optical_points:
                patch.optical_points = fitted(patch.optical_points)
