"""按 12 月 7 日能看清的杯口、底部和外壁画示意。尺寸单位为毫米。"""
from math import cos, pi, sin
from itertools import pairwise

TAU = 2 * pi


def observed_mesh(v, mesh_type):
    mesh = mesh_type()
    profile = v["factoryPhoto"]["shape"]
    visible_peaks = v["factoryPhoto"].get("visiblePeaks")
    d = v["modelMm"]
    bx, by, tx, ty, h = [d[k] for k in ("baseX", "baseY", "topX", "topY", "height")]
    count = 224  # 14 个星纹与四个火焰尖都在采样点上
    angles = [TAU * i / count for i in range(count)]

    def ring(x, y, z, progress=0):
        vertices = []
        for a in angles:
            ca, sa = cos(a), sin(a)
            ax, ay, dz = ca, sa, 0
            if profile in ("square-fold", "square-panels"):
                # 横向四条直边，中间平直；圆角用圆弧连接，沿四个转角分别分配折。
                corner = (a // (pi / 2))
                local = a - corner * pi / 2
                radius = min(x, y) * (.10 if profile == "square-fold" else .045)
                cx, cy = (x/2-radius) * (1 if ca >= 0 else -1), (y/2-radius) * (1 if sa >= 0 else -1)
                # 每个象限从直边中点走到下一个直边中点。
                u = local / (pi / 2)
                if int(corner) % 2:
                    u = 1 - u
                start, end = .34, .66
                sx, sy = (1 if ca >= 0 else -1), (1 if sa >= 0 else -1)
                if u < start:
                    px, py = sx*x/2, cy*u/start
                elif u <= end:
                    phi = (u-start)/(end-start) * pi/2
                    depth = 0
                    if profile == "square-fold":
                        depth = radius*.13*progress*(max(0,cos(4*phi*(v["pleats"] or 1)))**8)
                    px = cx + sx*(radius-depth)*cos(phi)
                    py = cy + sy*(radius-depth)*sin(phi)
                    if profile == "square-panels":
                        dz = -.12*h*progress**5 * sin(2*phi)**4
                else:
                    px, py = cx*(1-u)/(1-end), sy*y/2
                vertices.append((px, py, z+dz))
                continue
            if profile == "fluted-star":
                radial = 1 - .125 * progress * (1 - cos(visible_peaks*a))/2
                ax, ay = radial*ca, radial*sa
                dz = -.07*h*progress*(1-cos(visible_peaks*a))/2
            elif profile == "four-tips":
                # 方纸外圈向四角升起；杯底和下面的圆壁连续。
                phase = a*visible_peaks/TAU % 1
                peak = 1 - abs(2*phase-1)
                outer = 1 / max(abs(ca), abs(sa))
                warp = 1 + progress*.68*(outer-1)
                ax, ay = ca*warp, sa*warp
                # 四个斜尖的外接长宽由直边中点固定。
                dz = -.30*h*progress**3*(1-peak)
            elif profile == "pressed-tray" and progress:
                a2 = (1-cos((v["pleats"] or 1)*a))/2
                ax, ay = ca*(1-.012*progress*a2), sa*(1-.012*progress*a2)
            vertices.append((x*ax/2, y*ay/2, z+dz))
        half_x = max(abs(px) for px, _, _ in vertices)
        half_y = max(abs(py) for _, py, _ in vertices)
        return [mesh.vertex(px*x/(2*half_x), py*y/(2*half_y), pz) for px, py, pz in vertices]

    if profile.endswith("-dome"):
        # 连续圆拱和裙边内外表面，底口敞开，顶面小圈的深浅仍待实测。
        crown = .34 if profile == "dessert-dome" else .39
        levels = [(1,0),(1,.12),(.985,.15),(.97,.15),(.963,.22)]
        for i in range(1,17):
            theta = pi/2 * i/16
            levels.append((crown+(.963-crown)*cos(theta), .22+.76*sin(theta)))
        levels.extend([(crown*.94,1), (crown*.89,.995)])
        outside = [ring(bx*r, by*r, h*z) for r,z in levels]
        inner = [ring(bx*r-.36, by*r-.36, max(0,h*z-.18)) for r,z in levels]
        for a,b in pairwise(outside): mesh.bridge(a,b,0)
        for a,b in pairwise(reversed(inner)): mesh.bridge(a,b,1)
        mesh.bridge(inner[0],outside[0],0)
        mesh.cap(outside[-1],0)
        mesh.cap(inner[-1],1,True)
        return mesh

    wall = .18  # 厚度无实测，供画出纸片内外两面
    rim = (v["rimMm"] or 0) if profile in ("pressed-tray","square-fold") else 0
    end_x, end_y, end_z = tx-rim, ty-rim, h-rim/2
    ts = (0,.12,.38,.63,.76,.88,1)
    outer, inner = [], []
    for t in ts:
        x, y = bx+(end_x-bx)*t, by+(end_y-by)*t
        outer.append(ring(x,y,t*end_z,t))
        inner.append(ring(x-2*wall,y-2*wall,wall+(end_z-wall)*t,t))
    for a,b in pairwise(outer): mesh.bridge(a,b,0)
    for a,b in pairwise(reversed(inner)): mesh.bridge(a,b,1)
    mesh.bridge(outer[-1],inner[-1],0)
    if profile == "pressed-tray":
        # 里外两面都有压出的圈，外底落在台面，压纹深度是示意值。
        for rings, base_z, mat, flipped in [(outer,0,0,True),(inner,wall,1,False)]:
            last = rings[0]
            for factor, rise in ((.88,.15),(.85,1.0),(.82,.12),(.42,.12),(.39,1.0),(.35,.12)):
                nxt = ring(bx*factor,by*factor,base_z+rise)
                mesh.bridge(last,nxt,mat) if not flipped else mesh.bridge(nxt,last,mat)
                last = nxt
            mesh.cap(last,mat,flipped)
    else:
        mesh.cap(outer[0],0,True)
        mesh.cap(inner[0],1)
    if rim:
        tube = [ring(tx-rim+rim*cos(TAU*i/16),ty-rim+rim*cos(TAU*i/16),
                     end_z+rim/2*sin(TAU*i/16)) for i in range(16)]
        for i in range(len(tube)): mesh.bridge(tube[i],tube[(i+1)%len(tube)],0)
    return mesh
