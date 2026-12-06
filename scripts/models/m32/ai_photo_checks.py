"""从原件和 AI 回执复核候选。轮廓只用于量测，不参与生成或擦除杯子。"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
from skimage.color import deltaE_ciede2000, rgb2lab

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / "data-import/local/M32.2"
OLD = ROOT / "data-import/local/M32"
GALLERY = ROOT / "docs/reviews/M32/main-photos"
MEDIA = GALLERY / "media"
SOURCE_TRACES = Path(__file__).with_name("main-photo-outlines.json")
RES = Image.Resampling.LANCZOS
cv2.setNumThreads(2)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def polygon_box(points):
    low, high = points.min(axis=0), points.max(axis=0)
    return tuple(map(int, (*low, *high)))


def cup_mask(image, guide, radius=10):
    """在目视轮廓的小邻域找边。此布尔数组永远不回写到商品图。"""
    # Use a bounded resolution for review and keep the native source untouched.
    rgb = np.asarray(image)
    mask = np.zeros(rgb.shape[:2], np.uint8)
    cv2.fillPoly(mask, [np.int32(guide)], 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2*radius+1, 2*radius+1))
    labels = np.where(mask, cv2.GC_PR_FGD, cv2.GC_PR_BGD).astype(np.uint8)
    labels[cv2.erode(mask, kernel) > 0] = cv2.GC_FGD
    labels[cv2.dilate(mask, kernel) == 0] = cv2.GC_BGD
    cv2.setRNGSeed(322)
    cv2.grabCut(rgb, labels, None, np.zeros((1,65)), np.zeros((1,65)), 4, cv2.GC_INIT_WITH_MASK)
    contour = max(cv2.findContours(labels % 2, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], key=cv2.contourArea)
    return cv2.drawContours(np.zeros_like(mask), [contour], -1, 1, -1)


def rgb_patch(lab_image, coordinates):
    x0,y0,x1,y1=coordinates
    return lab_image[y0:y1,x0:x1]


def color_checks(key, source, source_box, candidate, candidate_box):
    # Same physical areas on the first reference and generated cup.
    # Take the median in a broad paper region; take the most chromatic ink
    # quarter on the front panel. There is no search for a matching colour.
    def collect(image, box):
        a = np.asarray(image, dtype=float)
        x0,y0,x1,y1=box; w,h=x1-x0,y1-y0
        def rect(left,top,right,bottom):
            return (max(0,round(x0+w*left)), max(0,round(y0+h*top)),
                    min(image.width,round(x0+w*right)), min(image.height,round(y0+h*bottom)))
        if key == '03-05':
            inside=(.45,.43,.55,.60)
        else:
            inside=(.44,.36,.56,.53)
        rects = {'内壁纸面':rect(*inside), '外壁':rect(.18,.60,.82,.97)}
        # Use bare turntable just in front of the cup, outside the contact shadow.
        neutral_rect = rect(.30,1.18,.70,1.29)
        neutral = np.median(rgb_patch(a, neutral_rect).reshape(-1,3),axis=0)
        # Set exposure with a separate patch on the plain inner paper, away
        # from the inspection patch, ink, rim and specular reflections.
        light_rect = rect(.34,.27,.65,.36) if key!='03-05' else rect(.40,.36,.57,.43)
        exposure_pixels=rgb_patch(a,light_rect).reshape(-1,3)
        luminance=exposure_pixels @ [.2126,.7152,.0722]
        exposure_pixels=exposure_pixels[(luminance>=np.quantile(luminance,.70)) & (luminance<=np.quantile(luminance,.85))]
        controls=np.median(exposure_pixels,axis=0)
        patches = {}
        for name, coords in rects.items():
            values = rgb_patch(a,coords).reshape(-1,3)
            if name=='外壁' and key not in ('02-04','07-24'):
                chroma=np.ptp(values,axis=1)
                intensity=values @ [.2126,.7152,.0722]
                ink=(chroma>18) & (intensity<.83*(controls @ [.2126,.7152,.0722]))
                values=values[ink]
                if len(values)<40: raise ValueError(f'{key} 外壁有效墨色太少')
                # The darkest solid region includes actual printed strokes;
                # pale reflected paper and anti-aliased margins are excluded.
                light=values @ [.2126,.7152,.0722]
                values=values[(light>=np.quantile(light,.12)) & (light<=np.quantile(light,.40))]
                name='外壁墨色'
            patches[name]=np.median(values,axis=0)
        if key in ('04-15','07-27'):
            values=rgb_patch(a,rects['外壁']).reshape(-1,3)
            chroma=np.ptp(values,axis=1)
            if key=='07-27':
                printed=values[chroma<25]  # Cream squares between the brown dots.
            else:
                printed=values[chroma>23]  # The paler pink crossings, outside white squares.
            levels=printed @ [.2126,.7152,.0722]
            patches['浅色格子']=np.median(printed[(levels>=np.quantile(levels,.65)) &
                                             (levels<=np.quantile(levels,.80))],axis=0)
        return patches, neutral, controls, dict(rects,白底参考=neutral_rect,照明参考=light_rect)
    original, old_white, old_light, left=collect(source,source_box)
    generated, new_white, new_light, right=collect(candidate,candidate_box)
    def lab(rgb):
        return rgb2lab(np.clip(rgb/255.,0.,1.).reshape(1,1,3))[0,0]
    def difference(a,b):
        return round(float(deltaE_ciede2000(lab(a),lab(b))),2)
    def linear(rgb):
        v=rgb/255
        return np.where(v<=.04045,v/12.92,((v+.055)/1.055)**2.4)
    def adjusted(rgb,white,light):
        # Neutralise the grey cast; put both photographs under the same
        # exposure without treating a shaded turntable as perfectly white.
        gain=np.mean(linear(white))/linear(white)
        illumination=(linear(light)*gain) @ [.2126,.7152,.0722]
        v=linear(rgb)*gain*linear(np.array(214.))/illumination
        return np.clip(np.where(v<=.0031308,12.92*v,1.055*v**(1/2.4)-.055)*255,0,255)
    results={}
    for name,value in original.items():
        ref=adjusted(value,old_white,old_light)
        new=adjusted(generated[name],new_white,new_light)
        results[name]={'校正后':difference(ref,new),'直接比较':difference(value,generated[name]),
                      '参考取色':value.round(1).tolist(),'成图取色':generated[name].round(1).tolist(),
                      '参考白底校正值':ref.round().astype(int).tolist(),'成图白底校正值':new.round().astype(int).tolist()}
    return dict(patches=results,referenceAreas=left,imageAreas=right,sourceNeutral=old_white.tolist(),aiNeutral=new_white.tolist(),
                sourceExposure=old_light.tolist(),aiExposure=new_light.tolist())


def analyze(key, run, guide, source_trace, sources):
    rec=read(WORK / f'{key}-r{run}.json')
    src=ImageOps.exif_transpose(Image.open(ROOT/sources[key]['file'])).convert('RGB')
    raw=Image.open(WORK/f'{key}-r{run}.png').convert('RGB')
    native=list(raw.size)
    raw=ImageOps.pad(raw,(max(native),max(native)),color='white')
    verts=np.array(guide)*raw.width/100
    sample=raw.resize((750,750),RES)
    mask=cup_mask(sample,verts*750/raw.width,radius=9)
    ys,xs=np.nonzero(mask)
    bbox=[xs.min(),ys.min(),xs.max()+1,ys.max()+1]
    x0,y0,x1,y1=np.asarray(bbox)*raw.width/750
    # Whole-frame square crop and uniform resize. Do not replace pixels using a mask.
    side=max(x1-x0,y1-y0)/.80
    left=round((x0+x1-side)/2);top=round((y0+y1-side)/2);side=round(side)
    target=Image.new('RGB',(side,side),'white')
    target.paste(raw,(-left,-top))
    # Neutral highlight curve across the whole picture, preserving local gradients.
    lut=np.interp(np.arange(256),[0,205,248,252,255],[0,205,249,255,255]).round().astype('uint8').tolist()
    target=target.point(lut*3).resize((2048,2048),RES)
    stem=f'{key}-r{run}'
    for q in (93,90,87,84,80,76):
        target.save(WORK/(stem+'.webp'),'WEBP',quality=q,method=5)
        if (WORK/(stem+'.webp')).stat().st_size<=300*1024:break
    target=Image.open(WORK/(stem+'.webp')).convert('RGB')
    finalbox=[round((x0-left)*2048/side),round((y0-top)*2048/side),
              round((x1-left)*2048/side),round((y1-top)*2048/side)]
    spoints=np.asarray(source_trace)*src.width/555
    refbox=polygon_box(spoints)
    colors=color_checks(key,src,refbox,target,finalbox)
    model_mask=mask[bbox[1]:bbox[3],bbox[0]:bbox[2]]
    Image.fromarray(model_mask*255).save(WORK/(stem+'-measure.png'))
    # Overlay independent contours on a separate review image only.
    outer=cv2.findContours(model_mask.astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0][0][:,0,:]
    width=520
    mx,my,Mx,My=finalbox; W,H=Mx-mx,My-my
    high=round(width*H/W);pad=18
    block=target.crop((mx-round(pad*W/width),my-round(pad*W/width),Mx+round(pad*W/width),My+round(pad*W/width))).resize((width+2*pad,high+2*pad),RES)
    overlay=np.array(block)
    gen=outer*width/model_mask.shape[1]+pad
    lx,ly,rx,ry=refbox
    # One scale, centred, no separate horizontal/vertical stretching.
    ref=(spoints-[(lx+rx)/2,(ly+ry)/2])*(width/(rx-lx))+[pad+width/2,pad+high/2]
    for curve,col in [(ref,(18,103,208)),(gen,(193,56,26))]:
        cv2.polylines(overlay,[np.rint(curve).astype('int32')],True,col,2,cv2.LINE_AA)
    Image.fromarray(overlay).save(WORK/(stem+'-outline.jpg'),quality=90)
    metrics=dict(id=key,attempt=run,native=native,width=2048,bytes=(WORK/(stem+'.webp')).stat().st_size,
                 box=finalbox,sourceBox=refbox,coverage=round(W/2048*100,1),
                 color=colors,corners=[target.getpixel(p) for p in [(4,4),(2043,4),(4,2043),(2043,2043)]])
    (WORK/(stem+'-checks.json')).write_text(json.dumps(metrics,ensure_ascii=False,indent=2),encoding='utf8')
    return metrics


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ids',nargs='*')
    parser.add_argument('--run',type=int,default=1)
    parser.add_argument('--guides',type=Path,help='本机测量草图；省略时使用随审核页保存的边界点')
    args=parser.parse_args()
    index={r['id']:r for r in read(OLD/'index.json')}
    primary={r['id']:r['outline'] for r in read(SOURCE_TRACES)}
    if args.guides:
        guides=read(args.guides)
    else:
        saved=read(GALLERY/'checks.json')
        guides={'source07_26':saved['sourceOutline07_26'],'generated':{
            row['id']:a['guide'] for row in saved['rows'] for a in row['attempts']
            if a['attempt']==args.run
        }}
    primary['07-26']=guides['source07_26']
    for key in args.ids or guides['generated']:
        m=analyze(key,args.run,guides['generated'][key],primary[key],index)
        print(key,m['coverage'],{n:(v['校正后'],v['参考白底校正值'],v['成图白底校正值']) for n,v in m['color']['patches'].items()},flush=True)


if __name__=='__main__':
    main()
