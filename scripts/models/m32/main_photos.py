"""用工厂转台原照制作审核样图。手描范围仅引导找边，不补画产品。"""
from pathlib import Path
import hashlib
import json
import math

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps
from scipy.ndimage import gaussian_filter1d
from skimage.color import deltaE_ciede2000, rgb2lab

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / "data-import/local/M32"
OUT = ROOT / "docs/reviews/M32/main-photos"
MEDIA = OUT / "media"
OUTLINES = json.loads(Path(__file__).with_name("main-photo-outlines.json").read_text("utf8"))
RES = Image.Resampling.LANCZOS
cv2.setNumThreads(2)
cv2.setRNGSeed(32)


def segment(photo, outline):
    """保留手描范围内的主体，在原边缘的小带内按亮度和颜色细分。"""
    full = np.asarray(photo)
    fac = photo.width / 555
    points = np.rint(np.array(outline) * fac).astype("int32")
    x, y, w, h = cv2.boundingRect(points)
    pad = math.ceil(14 * fac)
    x, y = max(0, x-pad), max(0, y-pad)
    tile = full[y:min(full.shape[0], y+h+2*pad), x:min(full.shape[1], x+w+2*pad)].copy()
    mask = np.zeros(tile.shape[:2], np.uint8)
    cv2.fillPoly(mask, [points-[x,y]], 255)
    scale = min(1, 1400 / max(tile.shape[:2]))
    wimg = cv2.resize(tile, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    seed = cv2.resize(mask,(wimg.shape[1],wimg.shape[0]),interpolation=cv2.INTER_NEAREST)
    radius = max(4,round(5.5*fac*scale))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(radius*2+1,radius*2+1))
    gc = np.where(seed>0,cv2.GC_PR_FGD,cv2.GC_PR_BGD).astype('uint8')
    gc[cv2.erode(seed,kernel)>0] = cv2.GC_FGD
    gc[cv2.dilate(seed,kernel)==0] = cv2.GC_BGD
    cv2.setRNGSeed(32)
    cv2.grabCut(wimg,gc,None,np.zeros((1,65)),np.zeros((1,65)),4,cv2.GC_INIT_WITH_MASK)
    gc = (gc%2*255).astype('uint8')
    contours,_ = cv2.findContours(gc,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    gc.fill(0)
    cv2.drawContours(gc,[max(contours,key=cv2.contourArea)],-1,255,-1)
    alpha = cv2.resize(gc,(tile.shape[1],tile.shape[0]),interpolation=cv2.INTER_CUBIC)
    # 顺着照片边缘消除二值分割的小台阶。在原分辨率内平滑，不改变杯口的大褶形状。
    edge = max(cv2.findContours((alpha>127).astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=cv2.contourArea)[:,0,:]
    distance=np.hypot(*(edge-np.roll(edge,1,axis=0)).T).cumsum()
    samples=np.arange(0,distance[-1],1)
    smooth=np.column_stack([gaussian_filter1d(np.interp(samples,distance-distance[0],axis,period=distance[-1]),3.2,mode='wrap') for axis in edge.T])
    alpha.fill(0)
    cv2.fillPoly(alpha,[np.rint(smooth*16).astype('int32')],255,lineType=cv2.LINE_AA,shift=4)
    alpha = cv2.GaussianBlur(alpha,(0,0),.55)
    return tile,mask,alpha,(x,y)


def check_colors(a,b,mask):
    solid=cv2.erode((mask>247).astype('uint8'),np.ones((17,17),np.uint8)).astype(bool)
    samp = solid[::4,::4]
    left=rgb2lab(a[::4,::4][samp][:,None,:])
    right=rgb2lab(b[::4,::4][samp][:,None,:])
    diff=deltaE_ciede2000(left,right)
    return [round(float(v),2) for v in np.percentile(diff,[50,95,99])]


def make(row, src, group):
    path=ROOT/src["file"]
    if hashlib.sha256(path.read_bytes()).hexdigest()!=src["sha256"]:
        raise ValueError(f"原图与登记不符：{row['id']}")
    img=ImageOps.exif_transpose(Image.open(path)).convert('RGB')
    assert img.size == (3072,4096)
    tile,trace,a,offset=segment(img,row['outline'])
    alpha=Image.fromarray(a); box=alpha.point(lambda v:255 if v>127 else 0).getbbox()
    w,h=box[2]-box[0],box[3]-box[1]
    # 轻微调亮原始像素，不改色相，不对印花或纸褶单独补色。
    lit=np.clip(np.round(tile.astype('float32')*1.016+1),0,255).astype('uint8')
    rgb=Image.fromarray(lit)
    fac=1600/max(w,h)
    wh=(round(w*fac),round(h*fac))
    at=((2000-wh[0])//2,(2000-wh[1])//2)
    fg=rgb.convert('RGBA');fg.putalpha(alpha);fg=fg.crop(box).resize(wh,RES)
    # 用实际底边位置放很淡的落地阴影，产品的原像素留在最上层。
    arr=a[box[1]:box[3],box[0]:box[2]]
    contact=np.where(np.any(arr>128,axis=0), h-1-np.argmax((arr>128)[::-1],axis=0),-1)
    ix=np.flatnonzero(contact>h*.955)
    left=at[0]+int(ix.min()*fac);right=at[0]+int(ix.max()*fac)
    baseline=at[1]+wh[1]
    shadow=Image.new('L',(2000,2000)); pen=ImageDraw.Draw(shadow)
    pen.ellipse((left-60,baseline-23,right+55,baseline+14),fill=33)
    shadow=shadow.filter(ImageFilter.GaussianBlur(22))
    canvas=Image.new('RGB',(2000,2000),'white');canvas.paste((64,53,43),(0,0,2000,2000),shadow)
    canvas.paste(fg,at,fg)
    slug=group['slug']; stem=row['id']; filename=slug+'-'+row['color']+'.webp'
    final=MEDIA/filename
    for quality in [95,92,88,84,80]:
        canvas.save(final,'WEBP',quality=quality,method=6)
        if final.stat().st_size<=300*1024:break
    if final.stat().st_size>300*1024:raise ValueError('审核图超过 300 KB')
    # 输出文件解码后还原到原图位置，核对实际编码成品。
    delivered=Image.open(final).convert('RGB')
    delivered=delivered.crop((*at,at[0]+wh[0],at[1]+wh[1])).resize((w,h),RES)
    roi=tile[box[1]:box[3],box[0]:box[2]]
    colors=check_colors(roi,np.asarray(delivered),arr)
    overlap=float(np.logical_and(a>127,trace>0).sum()/np.logical_or(a>127,trace>0).sum())
    # 独立描出的原照轮廓用蓝线，导出主体的轮廓用红线。
    lines=tile.copy()
    for mask,color in [(trace,(22,112,207)),((a>127).astype('uint8')*255,(214,49,28))]:
        contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(lines,contours,-1,color,max(2,round(w/330)))
    detail=Image.fromarray(lines);detail.thumbnail((540,370),RES);detail.save(MEDIA/(stem+'-outline.jpg'),quality=89)
    orig=img.copy();orig.thumbnail((480,520),RES);orig.save(MEDIA/(stem+'-source.jpg'),quality=87)
    # 放大格逐像素显示，原照与成品各取 128 像素，覆盖远侧杯口、侧壁印花、杯脚。
    crops=Image.new('RGB',(3*128,2*128),'white')
    positions=((.53,.035),(.35,.76),(.52,.96))
    for j,(xx,yy) in enumerate(positions):
        cx,cy=round(xx*w),round(yy*h)
        # 原图使用完整照片，保留边缘外的原背景，避免裁切产生黑块。
        ox=offset[0]+box[0]+cx;oy=offset[1]+box[1]+cy
        before=img.crop((ox-64,oy-64,ox+64,oy+64))
        ox=at[0]+round(cx*fac);oy=at[1]+round(cy*fac)
        after=Image.open(final).crop((ox-64,oy-64,ox+64,oy+64))
        crops.paste(before,(j*128,0));crops.paste(after,(j*128,128))
    crops.save(MEDIA/(stem+'-details.png'),optimize=True)
    # 余下的模型核对用本地轮廓，保留中间件在忽略目录。
    cut=WORK/'main-photo-work';cut.mkdir(exist_ok=True)
    Image.fromarray(arr).save(cut/(stem+'-cut.png'))
    return dict(id=stem,slug=slug,title=row['title'],note=row['note'],filename=filename,
        native=[w,h],coverage=80,sourceSha256=src['sha256'],original=path.name,rawIou=round(overlap,4),
        deltaE=colors,bytes=final.stat().st_size,origin=list(offset),bounds=list(box))


def main():
    MEDIA.mkdir(parents=True,exist_ok=True)
    ix={s['id']:s for s in json.loads((WORK/'index.json').read_text('utf-8-sig'))}
    groups={g['group']:g for g in json.loads((ROOT/'data-import/m32-photo-review.json').read_text('utf8'))}
    records=[make(r,ix[r['id']],groups[r['id'][:2]]) for r in OUTLINES]
    (WORK/'main-photo-work'/'processed.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf8')
    for r in records:print(r['id'],r['native'],r['rawIou'],r['deltaE'],r['bytes'])

if __name__=='__main__':main()
