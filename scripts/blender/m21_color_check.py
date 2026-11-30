"""按注册视频机位复核漫反射色块。sRGB / D65，CIEDE2000 的三个权重均为 1。"""
import argparse
import json
from math import atan2, cos, degrees, exp, hypot, radians, sin, sqrt
from pathlib import Path
from statistics import median

from PIL import Image, ImageStat

from m21_paper_samples import PATCH, SAMPLES, gains, linear, srgb


ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".astro/m21-review"
# 原帧左上角坐标；每窗 22 × 22 px。先指定无压折、卷边、反光带、底线的平边位置。
FACES = [
    ("square-natural",49,"内壁","square49",SAMPLES["square49"][1]),
    ("square-natural",49,"外壁","square49",[(304,482),(335,498),(366,514)]),
    ("square-natural",122,"内壁","square122",SAMPLES["square122"][1]),
    ("square-natural",122,"外壁","square122",[(449,556),(483,556),(515,550)]),
    ("rect-natural",168,"内壁","rect168",SAMPLES["rect168"][1]),
    ("rect-natural",168,"外壁","rect168",[(449,372),(478,399),(503,422)]),
    ("rect-pink",153,"内壁","white153",SAMPLES["white153"][1]),
    ("rect-pink",153,"外壁","pink153",SAMPLES["pink153"][1]),
]


def lab(rgb):
    r,g,b = [linear(v) for v in rgb]
    xyz = [(r*.4124564+g*.3575761+b*.1804375)/.95047,
           r*.2126729+g*.7151522+b*.0721750,
           (r*.0193339+g*.1191920+b*.9503041)/1.08883]
    f = [v**(1/3) if v > (6/29)**3 else v/(3*(6/29)**2)+4/29 for v in xyz]
    return (116*f[1]-16,500*(f[0]-f[1]),200*(f[1]-f[2]))


def de00(first, second):
    l1,a1,b1 = first
    l2,a2,b2 = second
    mean_c = (hypot(a1,b1)+hypot(a2,b2))/2
    g = .5*(1-sqrt(mean_c**7/(mean_c**7+25**7)))
    a1,a2 = (1+g)*a1,(1+g)*a2
    c1,c2 = hypot(a1,b1),hypot(a2,b2)
    h1,h2 = degrees(atan2(b1,a1))%360,degrees(atan2(b2,a2))%360
    dh = h2-h1 if c1*c2 else 0
    if dh > 180:
        dh -= 360
    elif dh < -180:
        dh += 360
    dl,dc = l2-l1,c2-c1
    dH = 2*sqrt(c1*c2)*sin(radians(dh/2))
    l,c = (l1+l2)/2,(c1+c2)/2
    h = (h1 + dh/2)%360 if c1*c2 else h1+h2
    T = (1-.17*cos(radians(h-30))+.24*cos(radians(2*h))
         +.32*cos(radians(3*h+6))-.20*cos(radians(4*h-63)))
    l_term = dl/(1+.015*(l-50)**2/sqrt(20+(l-50)**2))
    c_term,h_term = dc/(1+.045*c),dH/(1+.015*c*T)
    rt = -2*sqrt(c**7/(c**7+25**7))*sin(radians(60*exp(-((h-275)/25)**2)))
    return sqrt(l_term*l_term+c_term*c_term+h_term*h_term+rt*c_term*h_term)


def sample_patches(img, points):
    return [ImageStat.Stat(img.crop((x,y,x+PATCH,y+PATCH))).median[:3] for x,y in points]


def compare(directory=WORK, selected=None):
    assert abs(de00((50,2.6772,-79.7751),(50,0,-82.7485))-2.0425)<.0001
    assert abs(de00((50,3.1571,-77.2803),(50,0,-82.7485))-2.8615)<.0001
    lut = [srgb(linear(i)*gain) for gain in gains() for i in range(256)]
    rows = []
    for case,frame,side,source,points in FACES:
        if selected is not None and case not in selected:
            continue
        with Image.open(ROOT/"data-import/video-frames"/SAMPLES[source][0]) as raw:
            if raw.size != (1280,720):
                raise ValueError("请使用原分辨率视频工作帧")
            photo = sample_patches(raw.convert("RGB").point(lut),points)
        with Image.open(directory/case/f"f{frame}.png") as img:
            if img.size != (1280,720) or img.mode!="RGBA":
                raise ValueError("请传入经视频机位注册的 Blender RGBA 渲染")
            for x,y in points:
                if img.getchannel("A").crop((x,y,x+PATCH,y+PATCH)).getextrema() != (255,255):
                    raise ValueError(f"{case} F{frame} 取样触及背景")
            model = sample_patches(img,points)
        a,b = ([median(ch) for ch in zip(*colors)] for colors in (photo,model))
        rows.append(dict(case=case,frame=frame,side=side,windows=points,video=a,model=b,
                         deltaE00=round(de00(lab(a),lab(b)),3),
                         patches=[round(de00(lab(x),lab(y)),3) for x,y in zip(photo,model)],
                         windowRgb=[{"video": v, "model": m} for v,m in zip(photo,model)]))
    return rows


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--renders",type=Path,default=WORK)
    parser.add_argument("--json",type=Path)
    args=parser.parse_args()
    rows=compare(args.renders)
    if args.json:
        args.json.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    for r in rows:
        print(r["case"],r["frame"],r["side"],r["video"],r["model"],r["deltaE00"],r["patches"])
