"""按各家族共用的成型方式造网格。坐标在计算时为毫米，写入 Blender 时为米。"""
from pathlib import Path
from math import sin,cos,pi,hypot
import json,os,sys,bpy

ROOT=Path(__file__).resolve().parents[2]
TEMP=ROOT/"data-import/local/series"
TAU=2*pi
sys.path.insert(0, str(Path(__file__).resolve().parent))
from round_catalog_reference import PET, profile_for, appearance_for
from materials.foil_materials import apply_swatch, product_swatch
from folded_catalog_mesh import add_grain_uv, paper_grain, pleated_mesh

def boundary(form,s,angle,rx,ry):
    """每个角和四个轴向极值都落在采样点上。"""
    c,d=cos(angle),sin(angle)
    if form=="rectangle":
        if s=="flat":
            return (rx*max(-1,min(1,1.4142135624*c)),ry*max(-1,min(1,1.4142135624*d)))
        # 圆角矩形。沿给定射线求圆角与边界的交点，直面不会弯曲。
        r=min(rx,ry)*.19
        lo=0
        hi=hypot(rx,ry)
        for _ in range(18):
            mid=(lo+hi)*.5
            qx=max(abs(mid*c)-rx+r,0)
            qy=max(abs(mid*d)-ry+r,0)
            if hypot(qx,qy)<=r:
                lo=mid
            else:
                hi=mid
        return (lo*c,lo*d)
    if form in ("triangle","hexagon","octagon"):
        n={"triangle":3,"hexagon":6,"octagon":8}[form]
        # 各边直线插值，随后在 ring() 校准长宽。
        u=(angle%TAU)*n/TAU
        i=int(u)
        f=u-i
        def point(i):
            return (cos(TAU*i/n+pi/2),sin(TAU*i/n+pi/2))
        a,b=point(i),point(i+1)
        return (rx*(a[0]*(1-f)+b[0]*f),ry*(a[1]*(1-f)+b[1]*f))
    if form in ("boat","leaf"):
        return (rx*c,ry*d*(1-.40*abs(c)))
    if form=="scalloped-disc":
        a=1-.035*(1-cos(24*angle))
        return (rx*c*a,ry*d*a)
    return (rx*c,ry*d)

class Mesh:
    def __init__(self):
        self.verts=[]
        self.faces=[]
        self.materials=[]
    def vertex(self,x,y,z):
        self.verts.append((x*.001,y*.001,z*.001))
        return len(self.verts)-1
    def face(self,indices,material):
        self.faces.append(indices)
        self.materials.append(material)
    def bridge(self,a,b,material):
        for i in range(len(a)):
            self.face((a[i-1],a[i],b[i],b[i-1]),material)
    def cap(self,ring,material,reverse=False):
        self.face(tuple(reversed(ring)) if reverse else tuple(ring),material)

def rings(v,flat=False):
    m=Mesh()
    form,style=v["form"],v["style"]
    d=v["modelMm"]
    bx,by,tx,ty,h=(d[k] for k in ("baseX","baseY","topX","topY","height"))
    pleats=v["pleats"] or 0
    rim=v["rimMm"] or 0
    n=192 if not pleats else max(192,pleats*8)
    rim_waves = v.get("rimWaves")
    if rim_waves:
        # Four axes and both the high and low point of every scallop fall on vertices.
        n = rim_waves["count"] * 16
    if form=="triangle":
        n=((n+11)//12)*12
    def ring(x,y,z,scale=0):
        xy=[]
        zz=[]
        for i in range(n):
            angle=TAU*i/n
            a,b=boundary(form,"flat" if flat else style,angle,x/2,y/2)
            if pleats and scale and style in ("fluted","rolled"):
                phase=angle*pleats
                if style=="rolled" and form=="rectangle":
                    # 只在四角的弧面做扇形折，四条平边留平。
                    corner=min(abs(a)/(x/2),abs(b)/(y/2))
                    gain=max(0,(corner-.7)/.3)
                    phase=angle*4*pleats
                else:
                    gain=1
                inset=1-scale*gain*.032*(1-cos(phase))
                a*=inset
                b*=inset
            vz=z
            if rim_waves and scale == 1:
                # Photos show rounded crests meeting in shallow notches.
                crest = abs(cos(angle * rim_waves["count"] / 2))
                vz -= min(h * .055, 3) * (1 - crest)
            if style in ("petal","scallop") and scale:
                wave=(1-cos(angle*pleats))*.5
                vz-=h*scale*(.30 if style=="petal" else .13)*wave
            xy.append((a,b))
            zz.append(vz)
        xs,ys=zip(*xy)
        xmin,xmax=min(xs),max(xs)
        ymin,ymax=min(ys),max(ys)
        return [m.vertex(((a-xmin)/(xmax-xmin)-.5)*x,((b-ymin)/(ymax-ymin)-.5)*y,k) for (a,b),k in zip(xy,zz)]
    if flat:
        bottom=ring(bx,by,0)
        m.cap(bottom,0,reverse=True)
        if h>0:
            top=ring(tx,ty,h)
            m.bridge(bottom,top,0)
            m.cap(top,1)
        else:
            m.faces[-1]=tuple(bottom)
            m.materials[-1]=1
        return m
    if form=="roll":
        data=[]
        for x,rad in [(-tx/2,ty/2),(tx/2,ty/2),(tx/2,by/2),(-tx/2,by/2)]:
            data.append([m.vertex(x,rad*cos(TAU*i/n),ty/2+rad*sin(TAU*i/n)) for i in range(n)])
        for i in range(4):
            m.bridge(data[i],data[(i+1)%4],1 if i==2 else 0)
        return m
    if style=="lid":
        rings_=[ring(bx,by,0),ring(bx,by,h*.13),ring(bx*.95,by*.95,h*.16),ring(bx*.80,by*.80,h*.90),ring(bx*.77,by*.77,h)]
        for a,b in zip(rings_,rings_[1:]):
            m.bridge(a,b,0)
        m.cap(rings_[-1],1)
        return m
    wall=.16 if v.get("thickness") is None else min(.30,float(v["thickness"]["en"].split()[0]))
    bottom=ring(bx,by,0)
    m.cap(bottom,0,True)
    outer=bottom
    top_z=h-(rim/2 if rim else 0)
    rx=tx-rim if rim else tx
    ry=ty-rim if rim else ty
    wall_levels = (.12, .58, .89, 1) if rim_waves else (.12, .58, 1)
    for t in wall_levels:
        following=ring(bx+(rx-bx)*t,by+(ry-by)*t,top_z*t,t)
        m.bridge(outer,following,0)
        outer=following
    inside=ring(rx-2*wall,ry-2*wall,top_z,1)
    m.bridge(outer,inside,0)
    for t in (*reversed(wall_levels[:-1]), 0):
        following=ring(bx-2*wall+(rx-bx)*t,by-2*wall+(ry-by)*t,wall+(top_z-wall)*t,t)
        m.bridge(inside,following,1)
        inside=following
    m.cap(inside,1)
    if rim:
        band=[ring(tx-rim+rim*cos(TAU*i/10),ty-rim+rim*cos(TAU*i/10),h-rim/2+rim/2*sin(TAU*i/10)) for i in range(10)]
        for i in range(10):
            m.bridge(band[i],band[(i+1)%10],0)
    return m

def srgb(value):
    x=value/255
    return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4

def material(record,side,grain=None):
    app=record["appearance"]
    raw=app[side].lstrip("#")
    rgba=[srgb(int(raw[i:i+2],16)) for i in (0,2,4)]+[1]
    clear=app["finish"]=="clear-pet"
    rgba=([.83,.94,1,.36] if clear else rgba)
    mat=bpy.data.materials.new(side)
    mat.use_nodes=True
    bs=mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value=rgba
    bs.inputs["Metallic"].default_value=.70 if app[side+"Metallic"] else 0
    bs.inputs["Roughness"].default_value={"clear-pet":.15,"foil":.27,"coated":.38,"translucent":.52,"paper":.67}[app["finish"]]
    bs.inputs["Alpha"].default_value=.36 if clear else .77 if app["finish"]=="translucent" else 1
    if clear or app["finish"]=="translucent":
        mat.surface_render_method="BLENDED"
    mat.use_backface_culling=False
    if grain is not None:
        if app["finish"]=="coated":
            bs.inputs["Roughness"].default_value=.245 if side=="outside" else .165
            bs.inputs["Coat Weight"].default_value=.68 if side=="outside" else .84
            bs.inputs["Coat Roughness"].default_value=.17 if side=="outside" else .105
        texture=mat.node_tree.nodes.new("ShaderNodeTexImage")
        texture.image=grain
        normal=mat.node_tree.nodes.new("ShaderNodeNormalMap")
        normal.inputs["Strength"].default_value=.15 if app["finish"]=="coated" else .24
        mat.node_tree.links.new(texture.outputs["Color"],normal.inputs["Color"])
        mat.node_tree.links.new(normal.outputs["Normal"],bs.inputs["Normal"])
        mat.use_backface_culling=True
    swatch = product_swatch(record["slug"], side)
    if swatch is not None:
        apply_swatch(mat, swatch)
    return mat

def build():
    from factory_photos_dec7 import presentation_for_photo
    from dec7_cup_mesh import observed_mesh
    records=json.loads((TEMP/"m31-index.json").read_text(encoding="utf8"))
    audit=[]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    selected={int(row) for row in os.environ.get("M311_SELECTED_ROWS","").split(",") if row}
    pleats_only=os.environ.get("M311_PLEATS_ONLY")=="1"
    grain_file=TEMP/"m311-paper-grain.png"
    paper_grain(grain_file)
    grain=bpy.data.images.load(str(grain_file))
    grain.colorspace_settings.name="Non-Color"
    for rec in records:
        material_sets={}
        for v in rec["variants"]:
            if selected and v["row"] not in selected or not v["url"].startswith("/models/catalog/"):
                continue
            folded=bool(v.get("pleatPlan") or v.get("photoModel"))
            if pleats_only and not folded:
                continue
            reference = profile_for(v)
            appearance = presentation_for_photo(rec,v,appearance_for(rec, reference))
            material_key = (folded, appearance["outside"], appearance["inside"])
            if material_key not in material_sets:
                presentation = {**rec, "appearance": appearance}
                material_sets[material_key] = [material(presentation, s, grain if folded else None)
                                               for s in ("outside", "inside")]
            mats = material_sets[material_key]
            if rec["slug"] == PET and reference and reference.get("rimApparentMm"):
                v = {**v, "modelRimDisplayMm": reference["rimApparentMm"]}
            metallic_lining=rec["appearance"]["insideMetallic"] and not rec["appearance"]["outsideMetallic"]
            if v.get("factoryPhoto"):
                m=observed_mesh(v,Mesh)
            elif v.get("photoModel") and v["form"]=="triangle":
                from m32_triangle import triangle_mesh
                m=triangle_mesh(v,Mesh)
            elif v.get("photoModel") and v["form"] in ("rectangle","leaf"):
                from m32.square_leaf import photo_mesh
                m=photo_mesh(v,Mesh)
            elif folded:
                m=pleated_mesh(v,Mesh,boundary,metallic_lining)
            else:
                m=rings(v,rec["family"] in ("sheets","boards"))
            mesh=bpy.data.meshes.new("paper")
            mesh.from_pydata(m.verts,[],m.faces)
            mesh.update()
            obj=bpy.data.objects.new("Product",mesh)
            bpy.context.collection.objects.link(obj)
            for mat in mats:
                mesh.materials.append(mat)
            smooth=getattr(m,"smooth",set())
            for face,index in zip(mesh.polygons,m.materials):
                face.material_index=index
                if folded:
                    face.use_smooth=face.index in smooth
            if getattr(m, "paper_edges", None):
                for edge in mesh.edges:
                    if tuple(sorted(edge.vertices)) in m.paper_edges:
                        edge.use_edge_sharp = True
            if folded:
                add_grain_uv(mesh,v["modelMm"]["height"]/1000)
            dest=TEMP/"raw-models"/rec["slug"]/(v["id"]+".glb")
            dest.parent.mkdir(parents=True,exist_ok=True)
            bpy.ops.export_scene.gltf(filepath=str(dest),export_format="GLB",export_yup=True,export_texcoords=folded,export_cameras=False,export_animations=False,export_extras=False)
            axes=list(zip(*m.verts))
            bounds=[round((max(a)-min(a))*1000,3) for a in axes]
            d=v["modelMm"]
            expected=[max(d["baseX"],d["topX"]),max(d["baseY"],d["topY"]),d["height"]]
            error=max(abs(a-b) for a,b in zip(bounds,expected))
            if (folded or v["modelLevel"]=="standard") and error>1:
                raise ValueError((rec["slug"],v["id"],bounds,expected))
            audit.append({"row":v["row"],"bounds":bounds,"errorMm":round(error,3)})
            bpy.data.objects.remove(obj,do_unlink=True)
            bpy.data.meshes.remove(mesh)
        for mats in material_sets.values():
            for mat in mats:
                bpy.data.materials.remove(mat)
    bounds_path=TEMP/"model-bounds.json"
    if (selected or pleats_only) and bounds_path.exists():
        by_row={r["row"]:r for r in json.loads(bounds_path.read_text(encoding="utf8"))}
        by_row.update({r["row"]:r for r in audit})
        bounds_path.write_text(json.dumps(sorted(by_row.values(),key=lambda r:r["row"])),encoding="utf8")
    else:
        bounds_path.write_text(json.dumps(audit),encoding="utf8")
    print("M31 Blender exports:",len(audit))
if __name__=="__main__":
    sys.path.insert(0,str(ROOT/"scripts/models"))
    build()
