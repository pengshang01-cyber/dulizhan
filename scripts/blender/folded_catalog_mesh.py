"""三种纸杯的成型面。按毫米计算，到写入 Blender 的最后一步转为米。"""
from dataclasses import replace
from math import atan2, cos, hypot, pi, sin
from random import Random
from struct import pack
from zlib import compress, crc32

from forming import Form, TAU, mix
from round_catalog_reference import profile_for


def rolled_rows(v, metallic_lining=False, paper_edges=None):
    """沿用 5039 的叠褶和卷纸截面。缩放纸边和压痕，底、口、高分别取本规格。"""
    dims = v["modelMm"]
    scale = dims["topX"] / 69
    height = dims["height"] / scale
    base = dims["baseX"] / scale
    reference = profile_for(v)
    # Only the recorded PET examples carry an observed rim width. Other stocks
    # retain their own estimated rim and surface finish.
    rim = (v.get("modelRimDisplayMm") or v["rimMm"]) / scale
    def value(n):
        return {"status": "verified", "value": n}
    # Form 的输入是几何工作值；来源和估算记录保存在 catalog 的 pleatPlan。
    part = {"geometry": {"baseDiameterMm": value(base), "topDiameterMm": value(69),
                         "heightMm": value(height)},
            "pleatCount": value(v["pleatPlan"]["count"]), "rimWidthMm": value(rim),
            "rimThicknessMm": value(rim)}
    form = Form(part, {}, "round-rolled-rim")
    if reference is not None:
        # The shallow 8928 has wider folds below its lip. Limit the relief
        # using both the panel width and the available wall height, in mm.
        pitch = pi * dims["topX"] / v["pleatPlan"]["count"]
        relative_relief = max(.66, min(1.13, (pitch / (pi * 69 / 24))
                                       * (dims["height"] / 39) ** .42 / scale))
        form.st = [replace(s, relief=s.relief * relative_relief, lip_crimp=s.lip_crimp * 1.25)
                   for s in form.st]
        if paper_edges is not None:
            paper_edges.update(i for i, s in enumerate(form.st) if s.sharp and s.shift > 0)
    # 内外两层从底端延伸至卷纸内下侧，纸带绕过一圈，最后的裁切边藏在管内。
    levels = (0, .045, .14, .31, .53, .71, .84, .9, .95, .98, 1)
    angles = (-132, -108, -84, -60, -36, -12, 12, 36, 60, 84, 108, 132,
              156, 180, 204, 228, 252, 276, 300, 324, 342)
    def wall(f, inside):
        row = []
        for s in form.st:
            # 单面铝箔的里层在叠纸下面。给返回的纸面留出三层纸厚，避免金面穿到白色外壁。
            inset = form.skin if inside else 0
            if metallic_lining and inside:
                fullness = min(1, f/.28) * min(1, (1-f)/.1)
                inset += fullness * form.skin * (1 + 4*s.bend_weight)
            row.append(form.wall_point(s, f, inset))
        return [(x * scale, y * scale, (z + (form.skin * (1-f) if inside else 0)) * scale)
                for x, y, z in row]
    def lip(degree, inside):
        return [tuple(c * scale for c in form.lip_point(s, degree, inside)) for s in form.st]
    return ([(wall(f, False), 0) for f in levels]
            + [(lip(a, False), 1 if metallic_lining else 0) for a in angles]
            + [(lip(a, True), 1) for a in reversed(angles)]
            + [(wall(f, True), 1) for f in reversed(levels)])


def fluted_rows(v, boundary):
    """薄纸是散开的手风琴褶；淋膜杯的褶浅而整齐。两者的上沿直接是纸的切边。"""
    d = v["modelMm"]
    bx, by, tx, ty, h = (d[k] for k in ("baseX", "baseY", "topX", "topY", "height"))
    plan = v["pleatPlan"]
    count = plan["count"]
    liner = plan["group"] == "liner"
    skin = min(bx, by) * (.0013 if liner else .0025)
    pitch = pi * (tx + ty) / (2 * count)
    depth = min(pitch * (.37 if liner else .23), min(tx, ty) * .09)
    wave = min(h * .075, depth * (.82 if liner else .43))
    rng = Random(5039)
    # 轻微宽窄变化保持与纸张连续。每一瓣从外棱折到谷底，再回到下一道外棱。
    variation = .07 if liner else .024
    widths = [1 + rng.uniform(-variation, variation) for _ in range(count)]
    total = sum(widths)
    stations = []
    origin = 0
    for i, width in enumerate(widths):
        lean = rng.uniform(-.045, .045) if liner else rng.uniform(-.014, .014)
        amp = 1 + rng.uniform(-variation, variation)
        for t, inset in ((0, 0), (.055, .016), (.19, .23), (.41, .82),
                         (.488, .99), (.52, 1), (.60, .88), (.81, .34), (.95, .037)):
            stations.append(((origin + width*t)/total, inset*amp,
                             lean * sin(pi*t) / count))
        origin += width
    def row(f, inside):
        xx, yy = mix(bx, tx, f), mix(by, ty, f)
        points = []
        for q, packed, lean in stations:
            angle = TAU * (q + lean*sin(pi*f))
            a, b = boundary(v["form"], "fluted", angle, xx/2, yy/2)
            radius = hypot(a, b)
            pinch = depth * packed * (.075 + .925*f**.8)
            inset = 1 - pinch / radius
            z = h*f - wave*packed*f**2.1
            points.append((a*inset, b*inset, z))
        # 保留尺量的是最外缘这一约定，椭圆和奇数道折不依赖轴向正好落在折峰。
        xs, ys, _ = zip(*points)
        sx = (xx - (2*skin if inside else 0)) / (max(xs)-min(xs))
        sy = (yy - (2*skin if inside else 0)) / (max(ys)-min(ys))
        cx, cy = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
        return [((x-cx)*sx, (y-cy)*sy, z + (skin*(1-f) if inside else 0))
                for x, y, z in points]
    levels = (0, .045, .16, .36, .61, .82, 1)
    return ([(row(f, False), 0) for f in levels]
            + [(row(f, True), 1) for f in reversed(levels)])


def pleated_mesh(v, mesh_type, boundary, metallic_lining=False):
    rolled = v["pleatPlan"]["group"] == "rolled"
    paper_edges = set()
    rows = rolled_rows(v, metallic_lining, paper_edges) if rolled else fluted_rows(v, boundary)
    m = mesh_type()
    m.smooth = set()
    m.paper_edges = set()
    old = None
    for row_index, (points, side) in enumerate(rows):
        ring = [m.vertex(*p) for p in points]
        if old is None:
            m.cap(ring, 0, reverse=True)
        else:
            start = len(m.faces)
            m.bridge(old, ring, side)
            m.smooth.update(range(start, len(m.faces)))
            # A compressed paper crease has a fine highlight on the return.
            # Keep its lower foot, rounded lip and broad panels smooth.
            if paper_edges and 2 <= min(row_index, len(rows) - row_index) <= 8:
                m.paper_edges.update(tuple(sorted((old[i], ring[i]))) for i in paper_edges)
        old = ring
    m.cap(old, 1)
    return m


def add_grain_uv(mesh, h):
    """实际模型上的细纸纹坐标；杯底用俯视投影，侧面沿整圈展开。"""
    layer = mesh.uv_layers.new(name="PaperGrain")
    output = []
    for poly in mesh.polygons:
        vertices = [mesh.vertices[i].co for i in poly.vertices]
        if len(vertices) > 4:
            uv = [(p.x*200, p.y*200) for p in vertices]
        else:
            uv = [(atan2(p.y,p.x)/TAU + .5, p.z/h) for p in vertices]
            if max(q for q, _ in uv) - min(q for q, _ in uv) > .5:
                uv = [(q+1 if q < .5 else q, t) for q,t in uv]
            uv = [(q*12, t*4) for q,t in uv]
        output.extend(c for pair in uv for c in pair)
    layer.uv.foreach_set("vector", output)


def paper_grain(path):
    """生成一张共用的细纸纹法线贴图。固定种子和循环边缘让批次可复现。"""
    n = 64
    rng = Random(5039)
    noise = [[rng.uniform(-1, 1) for _ in range(n)] for _ in range(n)]
    def height(x, y):
        x, y = x % n, y % n
        return (.52*noise[y][x] + .25*noise[y][(x-1)%n] + .23*noise[y][(x-2)%n])
    scan = bytearray()
    for y in range(n):
        scan.append(0)
        for x in range(n):
            nx = (height(x-1,y)-height(x+1,y))*.35
            ny = (height(x,y-1)-height(x,y+1))*.35
            inv = (1 + nx*nx + ny*ny)**-.5
            scan.extend(round(127.5*(1+t*inv)) for t in (nx, ny, 1))
    def chunk(kind, data):
        return pack(">I", len(data))+kind+data+pack(">I", crc32(kind+data))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" +
                     chunk(b"IHDR", pack(">2I5B",n,n,8,2,0,0,0)) +
                     chunk(b"IDAT",compress(bytes(scan),9))+chunk(b"IEND",b""))
