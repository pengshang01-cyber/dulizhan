"""透明方盖对照。以真实成品 GLB 实渲，再并排排版原视频及其等比例裁切。"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parent))
from m21_review import ROOT, REVIEWS, SQUARE, WORK, render_registered, video_image

FRAMES = [
    (0,(368,65,874,361),"顶缘","前后相对的两条边中央各有一道浅凹口。"),
    (44,(516,123,904,506),"右侧转角","顶缘圆角向侧坡过渡，下方裙边外展。"),
    (110,(270,319,850,468),"裙边","沿口的亮线及外展薄边可见，内侧卡合截面被遮挡。"),
]
DIR = WORK / "lid-assembly"


def square_model():
    spec=json.loads((ROOT/f"data/product-specs/{SQUARE}.json").read_text(encoding="utf8"))
    variant=next(v for v in spec["variants"] if v["id"]==spec["photographedVariant"]["value"])
    return spec,variant,ROOT/f"public/models/{SQUARE}/{variant['id']}.glb"


def thin_film_for_cycles(lid):
    # glTF 的 KHR_materials_transmission 在没有体积厚度时为薄面。
    # Cycles 的单界面透射 BSDF 会把它当成无限厚介质，令透明裙边后的
    # 纸壁大幅折射。用同一材质的 IOR 和粗糙度还原直通光和菲涅耳反光。
    mat=lid.active_material
    nodes,links=mat.node_tree.nodes,mat.node_tree.links
    source=next(n for n in nodes if n.type=="BSDF_PRINCIPLED")
    if source.inputs["Transmission Weight"].default_value < .99:
        raise ValueError("透明盖材质与薄膜模型不符")
    fresnel=nodes.new("ShaderNodeFresnel")
    fresnel.inputs["IOR"].default_value=source.inputs["IOR"].default_value
    highlight=nodes.new("ShaderNodeBsdfGlossy")
    highlight.inputs["Roughness"].default_value=source.inputs["Roughness"].default_value
    clear=nodes.new("ShaderNodeBsdfTransparent")
    mix=nodes.new("ShaderNodeMixShader")
    links.new(fresnel.outputs[0],mix.inputs[0])
    links.new(clear.outputs[0],mix.inputs[1])
    links.new(highlight.outputs[0],mix.inputs[2])
    links.new(mix.outputs[0],next(n for n in nodes if n.type=="OUTPUT_MATERIAL").inputs["Surface"])


def check_seated_fit(lid, body):
    """在同一世界坐标系检查发布件的每个三角面，包括杯身最外侧的卷管。"""
    from mathutils.bvhtree import BVHTree

    def surface(obj):
        mesh = obj.data
        mesh.calc_loop_triangles()
        points = [(obj.matrix_world @ v.co) * 1000 for v in mesh.vertices]
        triangles = [tri.vertices[:] for tri in mesh.loop_triangles]
        return BVHTree.FromPolygons(points, triangles, all_triangles=True)

    cover = surface(lid)
    for part in (body, *body.children_recursive):
        if part.type == "MESH" and cover.overlap(surface(part)):
            raise ValueError("合盖时透明盖穿过杯身部件 " + part.name)


def render():
    import bpy
    from mathutils import Vector
    from forming import Dimensions
    from review import studio,reflection_card
    spec,variant,path=square_model()
    scene,camera=studio(path)
    lid=bpy.data.objects.get("Lid")
    if lid is None:
        raise ValueError("当前 GLB 缺少独立的 Lid 节点")
    check_seated_fit(lid, bpy.data.objects["Body"])
    for obj in [lid,*lid.children_recursive]:
        obj.hide_render=False
    thin_film_for_cycles(lid)
    world=scene.world.node_tree.nodes["Background"]
    world.inputs[0].default_value=(1,1,1,1)
    world.inputs[1].default_value=.3985
    scene.cycles.diffuse_bounces=2
    scene.cycles.samples=36
    scene.view_settings.view_transform="Standard"
    scene.view_settings.exposure=0
    geom=Dimensions.read(variant["body"],spec["modelAppearance"],spec["shape"])
    width=geom.top[0]*.001
    center=Vector((0,0,variant["seatedHeightMm"]["value"]*.001*.75))
    DIR.mkdir(exist_ok=True,parents=True)
    # 透明 PET 在转台上的主要线索是随朝向移动的条形高光；反光板只出现在镜面中。
    for direction in ((-.75,-.4,1),(.6,-1,.5),(.8,.7,1.4)):
        n=Vector(direction).normalized()
        reflection_card(center+n*width*1.55,-n,width*.7)
    poses=[]
    for frame,*_ in FRAMES:
        poses.append(render_registered(scene,camera,geom,variant["body"]["rimThicknessMm"]["value"],
                                       "square-lid",frame,DIR))
    record=dict(sha256=hashlib.sha256(path.read_bytes()).hexdigest(),poses=poses)
    (DIR/"source.json").write_text(json.dumps(record,indent=2),encoding="utf8")


def board(fontpath):
    from PIL import Image,ImageDraw,ImageFont,ImageOps
    spec,variant,path=square_model()
    record=json.loads((DIR/"source.json").read_text(encoding="utf8"))
    if record["sha256"]!=hashlib.sha256(path.read_bytes()).hexdigest():
        raise ValueError("盖部专项渲染与当前正式模型不匹配")
    def font(size):
        return ImageFont.truetype(fontpath,size)
    page=Image.new("RGB",(1660,1325),"#f2f1eb")
    draw=ImageDraw.Draw(page)
    def txt(pos,msg,size,fill="#29332e"):
        draw.text(pos,msg,font=font(size),fill=fill)
    def tile(im,x,y,w,h):
        im=ImageOps.contain(im,(w,h),Image.Resampling.LANCZOS)
        page.paste(im,(x+(w-im.width)//2,y+(h-im.height)//2))
    txt((37,20),"透明方盖  /  合盖实拍与模型",42)
    g=variant["lid"]["geometry"]
    def dims(key):
        return f'{g[key]["value"]:g}'
    txt((40,86),f'盖顶 {dims("topLengthMm")} × {dims("topWidthMm")} mm　｜　裙边底 {dims("baseLengthMm")} × {dims("baseWidthMm")} mm　｜　盖高 {dims("heightMm")} mm　｜　合盖总高 {variant["seatedHeightMm"]["value"]:g} mm',23)
    for x,label in [(39,"原始视频帧 · 红框为对照区域"),(577,"原帧局部"),(1104,"Blender · 同机位和裁切")]:
        txt((x,146),label,20)
    for i,(frame,box,title,body) in enumerate(FRAMES):
        y=187+i*314
        draw.rounded_rectangle((30,y,1630,y+294),radius=12,fill="#faf9f5")
        txt((44,y+9),f'{title}　F{frame:03d} · {frame/30:.2f} s',25)
        photo=video_image("square-lid",frame)
        context=photo.copy()
        ImageDraw.Draw(context).rectangle(box,outline="#df513c",width=6)
        with Image.open(DIR/f"f{frame}.png") as rgba:
            model=Image.new("RGB",rgba.size,"#d4d3cf")
            model.paste(rgba,mask=rgba.getchannel("A"))
        for n,pic in enumerate((context,photo.crop(box),model.crop(box))):
            x=42+n*527
            draw.rectangle((x,y+47,x+512,y+240),fill="#dbdad6")
            tile(pic,x,y+47,513,194)
        pose=next(p for p in record["poses"] if p["frame"]==frame)
        txt((44,y+250),f'{body}　　机位取自杯口和可见杯底，轮廓拟合 RMS {pose["rmsPx"]:.1f} px。',19)
    gtop=g.get("topCornerRadiusMm",{}).get("status")=="verified"
    gbase=g.get("baseCornerRadiusMm",{}).get("status")=="verified"
    corners=("两处圆角按实测值。" if gtop and gbase else "未实测的圆角按 F000 可见轮廓近似。")
    txt((40,1159),"尺寸与可见外形",23)
    txt((239,1162),corners+"顶缘凹口、外台阶及 PET 光泽参照转台视频；原始帧保留拍摄时的明暗。",20)
    txt((40,1225),"装配与卡合",23)
    txt((239,1229),"合盖姿态使用台面至最高点的尺寸；透明膜以双面薄面预览，内部倒钩、密封和扣紧力需实物核验。",20)
    page.save(REVIEWS/"blender-check-lid-assembly.jpg",quality=92,optimize=True,subsampling=0)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=("render","board"))
    parser.add_argument("--font",default="C:/Windows/Fonts/msyh.ttc")
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else None)
    if args.action=="render":
        render()
    else:
        board(args.font)

