"""Build the M50 factory boards from the reviewed photos and the exported GLB renders.

Needs the original M50 reference index, frame previews, rendered views, and the Blender
read-back report. Photo backgrounds are retained. Outline masks are only used for review.
"""
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "data-import/local/M50"
OUT = ROOT / "docs/reviews/M50"
RENDER = WORK / "render"
SOURCES = json.loads((OUT / "sources.json").read_text("utf8"))
MM = json.loads((RENDER / "measurements.json").read_text("utf8"))
FONT = Path("C:/Windows/Fonts/msyh.ttc")
BOLD = Path("C:/Windows/Fonts/msyhbd.ttc")
PRODUCT = {
    "round": ("防油纸圆形卷口杯 · 5039", "round-kraft", (84,190,515,574),
              "杯底 50、杯口 68、高 39 毫米。一圈 24 道褶。",
              "看本色纸明暗、杯脚和卷口下的折线。纸色取自照片。"),
    "square": ("PET 淋膜正方形纸杯 · 小号绿花", "square-04-03", (192,239,502,530),
               "杯底 45 × 45、高 25 毫米。每角 6 道折，直边中间平。",
               "看白色内壁、四角扇开的折和薄纸口。这版专看杯形，花纹只在原照里展示。"),
    "fire": ("火焰纸杯 · 140 款", "fire-04-04-V01", (37,158,452,650),
             "杯底 50 毫米。视频可见四个尖，整圈有几道折仍待工厂数。",
             "看正面斜叠的纸边。杯口、尖顶和两尖中间的高度待量，先看形状。"),
}
INK = "#232820"
SAGE = "#397363"
BG = "#f6f5f0"
TILE = "#ffffff"


def txt(draw, xy, value, size=24, heavy=False, fill=INK):
    draw.text(xy, value, font=ImageFont.truetype(str(BOLD if heavy else FONT),size), fill=fill)


def new_board(size):
    im=Image.new("RGB",size,BG)
    return im,ImageDraw.Draw(im)


def sheet_photo(source):
    info=SOURCES[source]
    path=Path(info["source"])
    with path.open("rb") as stream:
        if hashlib.file_digest(stream,"sha256").hexdigest()!=info["sha256"]:
            raise ValueError(f"Factory source changed: {source}")
    if info["videoSeconds"] is None:
        with Image.open(path) as raw:
            photo=ImageOps.exif_transpose(raw).convert("RGB")
    else:
        video=cv2.VideoCapture(str(path))
        try:
            video.set(cv2.CAP_PROP_POS_MSEC,1000*info["videoSeconds"])
            ok,frame=video.read()
            if not ok:
                raise ValueError(f"Cannot read video frame: {source}")
            photo=Image.fromarray(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))
        finally:
            video.release()
    photo.thumbnail((850,850),Image.Resampling.LANCZOS)
    # Use the same saved reference pixels for every edition of the comparison.
    folder=WORK / "refs"
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/(source+".jpg")
    photo.save(target,quality=96,subsampling=0)
    with Image.open(target) as check:
        return check.convert("RGB")


def biggest(mask):
    contours,_ = cv2.findContours(mask.astype("uint8"),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        raise ValueError("No outline found")
    dst = np.zeros(mask.shape,np.uint8)
    cv2.drawContours(dst,[max(contours,key=cv2.contourArea)],-1,1,cv2.FILLED)
    return dst


def kraft_outline(photo, box):
    """Kraft and the neutral background are separable in these two source pictures."""
    a=np.asarray(photo)
    x,y,r,b=box
    roi=a[y:b,x:r]
    rgb=roi.astype(np.int16)
    warm=rgb[:,:,0]-rgb[:,:,2]
    labels=np.full(warm.shape,cv2.GC_PR_BGD,np.uint8)
    labels[warm>9]=cv2.GC_PR_FGD
    labels[warm>25]=cv2.GC_FGD
    labels[:3]=labels[-3:]=labels[:,:3]=labels[:,-3:]=cv2.GC_BGD
    cv2.setRNGSeed(50)
    cv2.grabCut(cv2.cvtColor(roi,cv2.COLOR_RGB2BGR),labels,None,
                np.zeros((1,65),np.float64),np.zeros((1,65),np.float64),4,cv2.GC_INIT_WITH_MASK)
    out=np.zeros(a.shape[:2],np.uint8)
    out[y:b,x:r]=biggest((labels%2)==1)
    return out


def render_image(key,phase,label):
    return Image.open(RENDER/f"{key}-{phase}-{label}.png").convert("RGBA")


def opaque(im):
    layer=Image.new("RGBA",im.size,TILE)
    layer.alpha_composite(im)
    return layer.convert("RGB")


def bound(mask):
    x,y,w,h=cv2.boundingRect(mask.astype(np.uint8))
    return x,y,x+w,y+h


def frame_photo(photo,box,size):
    x,y,r,b=box
    width=max(r-x,b-y)*1.18
    cx,cy=(x+r)/2,(y+b)/2
    limits=(max(0,int(cx-width/2)),max(0,int(cy-width/2)),
            min(photo.width,round(cx+width/2)),min(photo.height,round(cy+width/2)))
    return ImageOps.pad(photo.crop(limits),(size,size),color=TILE,method=Image.Resampling.LANCZOS)


def intersection(a,b):
    return float(np.count_nonzero(a&b) / np.count_nonzero(a|b))


def photo_outline(key,photo):
    original = kraft_outline(photo,PRODUCT[key][2])
    new=np.array(render_image(key,"after","photo"))[:,:,3]>127
    x,y,r,b = bound(original)
    l,t,right,bottom=bound(new)
    z=(r-x)/(right-l)
    trans=np.float32([[z,0,(x+r)/2-z*(l+right)/2],[0,z,(y+b)/2-z*(t+bottom)/2]])
    masks={}
    for phase in ("before","after"):
        a=(np.asarray(render_image(key,phase,"photo"))[:,:,3]>127).astype("uint8")
        masks[phase]=cv2.warpAffine(a,trans,photo.size,flags=cv2.INTER_NEAREST)
    return photo, original, masks


def square_outline():
    trace=next(x for x in json.loads((ROOT / "scripts/models/m32/square_leaf_contours.json").read_text()) if x["row"]==104)
    with Image.open(SOURCES["square-04-01"]["source"]) as raw:
        photo=ImageOps.exif_transpose(raw).convert("RGB").crop(trace["crop"])
    photo.thumbnail((500,500))
    actual=Image.new("L",photo.size)
    ImageDraw.Draw(actual).polygon([tuple(map(float,p.split())) for p in trace["outline"].split(",")],fill=1)
    masks={}
    for phase in ("before","after"):
        data=json.loads((RENDER/f"square-{phase}-projection.json").read_text())
        out=Image.new("L",photo.size)
        draw=ImageDraw.Draw(out); pts=data["xy"]
        for tri in data["triangles"]:
            draw.polygon([tuple(pts[i]) for i in tri],fill=1)
        masks[phase]=np.array(out)
    return photo,np.array(actual),masks


def outlines(key,review_photo):
    photo,real,masks=square_outline() if key=="square" else photo_outline(key,review_photo)
    scores={phase:round(100*intersection(real,mask),2) for phase,mask in masks.items()}
    arr=np.asarray(photo).copy()
    for mask,color in [(real,(0,114,178)),(masks["after"],(218,75,23))]:
        cs,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(arr,cs,-1,color,2,cv2.LINE_AA)
    im=frame_photo(Image.fromarray(arr),bound(real),540)
    return im,scores,bound(real)


def six(key,name):
    canvas,d=new_board((1320,980))
    txt(d,(38,20),name,36,True);txt(d,(40,79),"同一只杯子转一圈，每次转 60°",24,fill=SAGE)
    (OUT/"views").mkdir(exist_ok=True)
    for n in range(6):
        frame=opaque(render_image(key,"after",f"turn-{n+1}"))
        frame.save(OUT/"views"/f"{key}-{n+1}.jpg",quality=90,optimize=True)
        x,y=30+(n%3)*428,133+(n//3)*412
        card=frame.resize((358,358),Image.Resampling.LANCZOS)
        canvas.paste(card,(x+25,y));txt(d,(x+27,y+360),f"{n*60}°",22,True)
    canvas.save(OUT/f"{key}-six.jpg",quality=90,optimize=True)


def main():
    overview,d=new_board((1500,1185))
    txt(d,(45,24),"三款纸杯模型 · 工厂看图",44,True)
    txt(d,(48,105),"左边看工厂原样，中间看旧模型，右边看这次改过的模型。",25,fill=SAGE)
    for i,title in enumerate(("工厂照片或视频","上次模型","本轮样板")):
        txt(d,(350+i*374,165),title,21,True)
    scores={}
    for i,(key,(name,source,box,datum,note)) in enumerate(PRODUCT.items()):
        photo=sheet_photo(source)
        overlay,scores[key],subject=outlines(key,photo)
        crop=box if key=="square" else subject
        images=[frame_photo(photo,crop,475),opaque(render_image(key,"before","photo")),
                opaque(render_image(key,"after","photo"))]
        board,dr=new_board((1540,720))
        txt(dr,(36,20),name,36,True);txt(dr,(38,75),datum,23,fill=SAGE)
        for j,(img,tag) in enumerate(zip(images,("工厂原照 / 视频帧","改前 · 原站模型","改后 · 本轮样板"))):
            x=30+j*506
            txt(dr,(x,128),tag,23,True)
            board.paste(img.resize((465,465),Image.Resampling.LANCZOS),(x,177))
            overview.paste(img.resize((286,286),Image.Resampling.LANCZOS),(343+j*374,212+i*315))
        txt(dr,(34,664),note,22)
        board.save(OUT/f"{key}-compare.jpg",quality=92,optimize=True)
        overlay_board,od=new_board((610,680))
        txt(od,(22,12),name.split(" · ")[0]+" · 外形",24,True)
        overlay_board.paste(overlay,(35,64))
        txt(od,(22,615),f"蓝色是原照，橙色是模型。重合 {scores[key]['after']:.2f}%。",18)
        overlay_board.save(OUT/f"{key}-outline.jpg",quality=90,optimize=True)
        six(key,name)
        label=name.split(" · ")
        txt(d,(45,269+i*315),label[0],24,True);txt(d,(45,317+i*315),label[-1],21)
        tag="仅看外形，等补量" if key=="fire" else "请工厂看样板"
        txt(d,(45,365+i*315),tag,19,fill=SAGE)
    overview.save(OUT/"三款样板总览.jpg",quality=91,optimize=True)
    (RENDER/"outlines.json").write_text(json.dumps(scores,indent=2),encoding="utf-8")
    print(scores)


if __name__=="__main__":
    main()
