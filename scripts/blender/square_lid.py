"""第 93 行透明方盖的光学外观示意。物理尺寸来自 variant 的 verified 字段。

独立 Lid 位于合盖姿态。网格只描摹可见成型面；底部开口，双面薄膜采用
glTF transmission，未给未知的片材厚度、卡扣倒钩或密封干涉赋值。
"""
from forming import Dimensions, fact


def shell_geometry(variant):
    """返回合盖的毫米顶点和面。未有同款的合盖总高或外包尺寸时返回 None。"""
    lid = variant.get("lid") or {}
    if fact(variant, "hasLid") is not True or (fact(lid,"material") or {}).get("en") != "PET":
        return None
    g = lid.get("geometry", {})
    bottom = (fact(g, "baseLengthMm"), fact(g, "baseWidthMm"))
    top = (fact(g, "topLengthMm"), fact(g, "topWidthMm"))
    height, seated = fact(g, "heightMm"), fact(variant, "seatedHeightMm")
    body = variant["body"]["geometry"]
    cup_height = fact(body, "heightMm")
    if not all((*bottom,*top,height,seated,cup_height)):
        return None
    if not all(a>b>0 for a,b in zip(bottom,top)) or seated < height or seated <= cup_height:
        raise ValueError("方盖实测尺寸或合盖总高与杯身不符")
    base_z = seated-height
    # F000 前、后直边在转角处由平直过渡为圆弧。用像素切点到外缘距离与
    # 对应横向总宽的比例作预览，无法从这次斜俯拍恢复精密 R 角。
    rb = fact(g,"baseCornerRadiusMm")
    rt = fact(g,"topCornerRadiusMm")
    rb = min(bottom)*.17 if rb is None else rb
    rt = min(top)*.16 if rt is None else rt
    if not (0 < rb < min(bottom)/2 and 0 < rt < min(top)/2):
        raise ValueError("方盖圆角半径需要在面宽范围内")
    dimensions = Dimensions(bottom,top,height,(rb,rt),"square-rolled-rim")
    # 两个相对的顶缘中部在 F000 的前缘约占 90/485 像素。近、远侧都能看到
    # 台阶底边。其余小圆弧和过渡宽度仅是可见外形的低精度描摹。
    notch_width = fact(g, "notchWidthMm") or .19*top[0]
    notch_drop = fact(g, "notchDepthMm") or .12*height
    lip_width = fact(g,"lipWidthMm") or .025*min(top)
    lip_height = fact(g,"lipHeightMm") or notch_drop
    if not (0 < notch_width < top[0]-2*rt and 0 < lip_width < rt
            and 0 < notch_drop <= lip_height and lip_height < height*.6):
        raise ValueError("方盖顶缘凹口超出可用直面范围")
    # F000 左右可见的下缘至肩线约占盖身投影高度的四分之一。
    # 这个外观近似独立于两件竖向重叠量，两者不能互为实物测量。
    skirt = fact(g, "skirtDepthMm") or height*.25
    if not 0 < skirt < height-lip_height:
        raise ValueError("裙边高度与盖本身的总高不符")
    # 每一道截线为 (向顶部收窄比例、相对裙底高度、水平内缩、凹口影响)。
    # F044/F110 可辨下缘轻微外展与连续肩线。此处只连续连接可见的外表面。
    profiles = [
        (0.,0.,0.,0.), (.025,skirt*.14,0.,0.), (.12,skirt*.75,0.,0.),
        (.11,skirt*.91,0.,0.), (.14,skirt,0.,0.),
    ]
    # 裙口包住纸卷边。保留视频中的下裙折线，越过实测杯口后才让外壳收窄。
    taper_start = max(skirt, cup_height - base_z)
    if taper_start > skirt:
        profiles.append((.14,taper_start,0.,0.))
    profiles += [
        (.29,taper_start+height*.035,0.,0.), (.34,taper_start+height*.07,0.,0.),
        (.96,height-lip_height*.35,0.,1.), (1.,height,0.,1.),
        (1.,height,lip_width*.45,1.), (1.,height-lip_height*.12,lip_width*.65,1.),
        (1.,height-lip_height,lip_width,0.),
    ]
    # 有凹口的直边精确布点，避免让步边形状取决于默认圆角网格的采样相位。
    stations = {i/256 for i in range(256)}
    half_flat = top[0]/2-rt
    transition = min(notch_width*.07,half_flat-notch_width/2)
    for face in (0,2):
        for sign in (-1,1):
            for offset in (-transition,0,transition):
                x = sign*(notch_width/2+offset)
                stations.add((face+.5+x/(4*half_flat))/4)
    stations = sorted(stations)
    points = []
    for taper,z,inset,notch in profiles:
        for u in stations:
            x,y = dimensions.xy(taper,u,inset)
            local_x,_ = dimensions.xy(1.,u)
            at_notch = 0.
            if int(4*u) in (0,2):
                q = (notch_width/2+transition-abs(local_x))/(2*transition)
                q = min(1.,max(0.,q))
                at_notch = q*q*(3-2*q)
            # 在凹口内，顶缘的抬高量逐渐归零，保持外侧和内侧曲线有序。
            local_drop = min(notch_drop,max(0.,z-(height-lip_height)))
            points.append((x,y,base_z+z-notch*at_notch*local_drop))
    n = len(stations)
    faces = []
    for a in range(len(profiles)-1):
        for i in range(n):
            j=(i+1)%n
            faces.append((a*n+i,a*n+j,(a+1)*n+j,(a+1)*n+i))
    # 独立的中央平面，和顶缘为同一张连续薄面。扇形三角形避免共线凹角
    # 在不同 glTF 实现中产生不一致的三角化。
    center = len(points)
    points.append((0,0,seated-lip_height))
    last = (len(profiles)-1)*n
    faces.extend((last+i,last+(i+1)%n,center) for i in range(n))
    return points,faces


def create_lid(variant):
    import bpy
    geometry = shell_geometry(variant)
    if geometry is None:
        return None
    points,faces = geometry
    mesh = bpy.data.meshes.new("Lid.ClearShell")
    mesh.from_pydata([tuple(v*.001 for v in p) for p in points],[],faces)
    mesh.update()
    lid = bpy.data.objects.new("Lid",mesh)
    bpy.context.collection.objects.link(lid)
    # 膜面高光与透过棕色杯身的观感参照 F000/F044/F110，数值仅供渲染。
    mat = bpy.data.materials.new("ClearPET")
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (1.,1.,1.,1.)
    bs.inputs["IOR"].default_value = 1.57
    bs.inputs["Roughness"].default_value = .085
    bs.inputs["Transmission Weight"].default_value = 1.
    mat.use_backface_culling = False
    mesh.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = len(p.vertices)==4
    lid["referenceFrames"] = "Square lidded F000 / F044 / F110"
    lid["section"] = "Visible shell only; thickness and retaining undercut unmeasured"
    return lid

