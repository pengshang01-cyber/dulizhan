"""构建工厂可打开的审核页及长图；只读照片和成品，不发布产品主图。"""
import csv
from datetime import date
from html import escape
import io
import json
from pathlib import Path
import textwrap
import cv2
import numpy as np
from skimage.color import rgb2lab, deltaE_ciede2000
from PIL import Image,ImageDraw,ImageFont

ROOT=Path(__file__).resolve().parents[3]
WORK=ROOT/'data-import/local/M32'
OUT=ROOT/'docs/reviews/M32/main-photos'
MEDIA=OUT/'media'
URL='https://m31-all-3d-models-dulizhan.pengshang01.workers.dev/factory-models/m32/main-photos/'
# 工厂审核的是实物与尺寸。只有能认领规格的图才参加同规格模型检查。
NOTES={
 '02-04':('待认规格','白杯合照右侧一只，杯身和底边完整。合照没标型号，请给这只杯标上底径和高度。'),
 '03-05':('退回','正面风车、字母和三个角可见。这张斜拍中，两端和模型对不上，请补同一只杯的平视及斜拍。'),
 '04-03':('已过检查','小号绿花方杯，底 45 × 45 mm，高 25 mm。四角的折尖和正面白花均能对回原图。'),
 '04-15':('待认规格','粉白格保留。中号和大号同为高 30 mm，请量这只花杯的底边，再定规格。'),
 '05-04':('待补拍','叶尖和风车可见，后沿与转台接近同色。请把单杯与台面拉开亮度，再拍平视、斜拍和杯口带尺照。'),
 '07-23':('待认规格','风车印花和开口方向一致。两款底 142 × 50 mm 的高度不同，请在杯旁注明型号与高度另拍。'),
 '07-24':('待认规格','素白款有两个可能的高度，近侧平直杯沿可见。请单独注明这只杯的底长和高度。'),
 '07-27':('待认规格','棕格、圆点和字母保留。这张小杯未能与尺寸表对上，请注明底部长宽。'),
 '08-09':('待补拍','棕色风车和字母方向保持原样。照片读出的高度与两个规格都有差距，请给这只杯标明型号再拍。'),
}
def read(p):return json.loads(p.read_text('utf-8-sig'))

def patches(r,source):
    src=Image.open(ROOT/source['file']).convert('RGB')
    cut=Image.open(WORK/'main-photo-work'/(r['id']+'-cut.png'))
    w,h=cut.size; ox,oy=r['origin'];x,y,_,_=r['bounds']
    orig=np.asarray(src.crop((ox+x,oy+y,ox+x+w,oy+y+h)))
    dest=Image.open(MEDIA/r['filename']).convert('RGB')
    fac=1600/max(w,h); ww,hh=round(w*fac),round(h*fac); xx,yy=(2000-ww)//2,(2000-hh)//2
    result=np.asarray(dest.crop((xx,yy,xx+ww,yy+hh)).resize((w,h),Image.Resampling.LANCZOS))
    # 匹配同一处的实际纸面和印花。避开边缘和高反光点，对每个 9×9 的实色块取平均。
    selected=cv2.erode(np.uint8(np.asarray(cut)>248),np.ones((21,21),'uint8')).astype(bool)
    colors=['纸面'] if r['id'] in ('02-04','07-24') else ['纸面','印花']
    original=orig.astype('float32'); chroma=original.max(axis=2)-original.min(axis=2)
    stats={}
    for name in colors:
        eligible=selected & ((chroma<21)&(original.mean(axis=2)>125) if name=='纸面' else (chroma>27))
        rows,cols=np.nonzero(cv2.erode(eligible.astype('uint8'),np.ones((11,11),'uint8')))
        if len(cols)==0:raise ValueError('没找到取色点 '+r['id']+name)
        diffs=[]
        for j in np.linspace(0,len(cols)-1,9,dtype=int):
            cy,cx=rows[j],cols[j]
            pair=np.array([a[cy-4:cy+5,cx-4:cx+5].mean(axis=(0,1))/255 for a in [orig,result]])
            lab=rgb2lab(pair[:,None,:]);diffs.append(float(deltaE_ciede2000(lab[0],lab[1])[0]))
        stats[name]=round(max(diffs),2)
    return stats

def review():
    results=read(WORK/'main-photo-work'/'processed.json')
    models={r['id']:r for r in read(WORK/'main-photo-work'/'models.json')}
    index={r['id']:r for r in read(WORK/'index.json')}
    entries=[];content=[]
    for r in results:
        key=r['id']; src=index[key];status,why=NOTES[key];model=models.get(key)
        r.update(status=status,reason=why,model=model,colorPatches=patches(r,src))
        if r['rawIou']<.92 or max(r['colorPatches'].values())>5:
            r.update(status='退回',reason='修前修后轮廓或颜色差距超过要求。')
        if model and model['iou']<.92:r['status']='退回'
        if r['status']=='已过检查' and not model:raise ValueError(key)
        picture=lambda fn,title,cls='': f'<figure class="{cls}"><a href="media/{escape(fn)}"><img src="media/{escape(fn)}" alt="{escape(r["title"]+"，"+title)}" loading="lazy"></a><figcaption>{escape(title)}</figcaption></figure>'
        panels=picture(key+'-source.jpg','12 月 4 日原照')+picture(r['filename'],'白底候选图，可点开看大图')
        compare=picture(key+'-outline.jpg','原照手描边与修后轮廓')
        if model:compare+=picture(key+'-model.jpg','同一角度的原杯与模型')
        detail=picture(key+'-details.png','上排原照，下排修后。杯口 / 侧壁 / 杯脚','detail')
        colors='、'.join(k+' '+str(v) for k,v in r['colorPatches'].items())
        verdict=r['status']; quantitative='原照与成品轮廓 %.1f%%'%(r['rawIou']*100)
        modeltext=('同规格模型 %.1f%%'%(model['iou']*100)) if model else '规格或外形尚待核对'
        content.append(f'<article id="p-{key}"><header><h2>{escape(r["title"])}</h2><b class="{"good" if verdict=="已过检查" else "hold"}">{verdict}</b></header><div class="grid">{panels}<div>{compare}</div>{detail}<section><p><strong>{quantitative}<br>{modeltext}</strong></p><p>颜色差值（上限 5）<br>{colors}</p><p>{escape(r["reason"])}</p><small>照片 {key} · 单只 · 主体占宽 80% · 2000 × 2000</small></section></div></article>')
        entries.append(r)
    heading='淋膜纸杯主图审核'
    description='六款杯子九张白底候选图，逐张核对外形、杯口、印花与颜色。'
    style="""*{box-sizing:border-box}body{margin:0 auto;max-width:1700px;padding:28px clamp(12px,3vw,56px);background:#f8f7f3;color:#262a27;font:16px/1.6 system-ui,sans-serif}h1{font-size:clamp(29px,4vw,48px);line-height:1.2;margin:0 0 12px}h2{font-size:21px;margin:0}body>p{max-width:83ch}article{background:white;border:1px solid #d6d5cd;margin:22px 0;padding:16px}header{display:flex;align-items:center;gap:1em;flex-wrap:wrap;border-bottom:1px solid #ddd;padding-bottom:9px}.good,.hold{font-size:14px;padding:2px 10px;border-radius:4px}.good{background:#d8ebdc;color:#204d2f}.hold{background:#f8ecd8;color:#634817}.grid{display:grid;grid-template-columns:1fr 1.35fr 1.15fr 1.4fr 1.1fr;gap:12px;margin-top:9px;align-items:start}figure{margin:0;text-align:center}img{display:block;max-width:100%;height:200px;object-fit:contain;margin:0 auto}figcaption,small{font-size:13px;color:#4b554c}section p{margin:0 0 12px}.detail img{height:auto;width:384px}.grid>div figure+figure{margin-top:9px}.grid>div img{max-height:143px;max-width:100%}a:focus-visible{outline:3px solid #965d34} @media(max-width:900px){.grid{grid-template-columns:1fr 1fr}.grid section{grid-column:1/-1}img{height:150px}} @media(max-width:480px){article{padding:10px}.grid{gap:8px}.grid .detail{grid-column:1/-1}.detail img{width:100%;max-width:384px}.grid>div{grid-column:1/-1;display:flex;align-items:start;gap:8px;justify-content:center}.grid>div figure{flex:1;max-width:215px}.grid>div figure+figure{margin:0}.grid>div img{height:auto}}"""
    html=f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{heading} | 俊焙利</title><meta name="description" content="{description}"><meta name="robots" content="noindex,nofollow"><link rel="canonical" href="{URL}"><link rel="alternate" hreflang="zh-CN" href="{URL}"><style>{style}</style></head><body><h1>{heading}</h1><p>{description} 全部来自 12 月 4 日的白色转台照片。左列为原照缩略图。点开白底图可看 2000 像素大图，点开局部图可按 100% 查看。</p><p>轮廓叠图用蓝线标原照，红线标修后或模型。轮廓至少重合 92%，纸面和每种印花的取色差值须在 5 以内。颜色以这批原照为参照。工厂同意后再换网站主图。</p>'+''.join(f'<p><a href="#p-{r["id"]}">直接看已通过检查的{escape(r["title"])}</a></p>' for r in entries if r['status']=='已过检查')+''.join(content)+'</body></html>'
    (OUT/'index.html').write_text(html,encoding='utf8')
    (OUT/'checks.json').write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    overview(entries)
    manifest(entries,index)
    print([(r['id'],r['status'],r['colorPatches']) for r in entries])

def overview(entries):
    font=lambda size:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',size)
    W=1660; rowh=332
    out=Image.new('RGB',(W,154+len(entries)*rowh+24),'#f7f6f1');draw=ImageDraw.Draw(out)
    draw.text((30,13),'淋膜纸杯主图审核',font=font(39),fill='#273d31')
    draw.text((32,75),'6 款 · 9 张候选图    蓝线为原照，红线为修后或模型。局部上排为原照、下排为修后。',font=font(22),fill='#45594a')
    for x,s in [(32,'原照'),(290,'白底候选图'),(565,'轮廓核对'),(864,'100% 局部（杯口／侧壁／杯脚）'),(1285,'检查结果')]:
        draw.text((x,116),s,font=font(20),fill='#354c40')
    for i,r in enumerate(entries):
        y=154+i*rowh
        draw.rectangle((18,y,W-18,y+rowh-9),fill='white')
        draw.text((32,y+7),r['id']+'   '+r['title'],font=font(23),fill='#233a30')
        for left,width,height,dy,filename in [(27,239,252,47,r['id']+'-source.jpg'),(278,260,260,45,r['filename']),(549,287,127 if r['model'] else 241,46,r['id']+'-outline.jpg'),(858,384,256,49,r['id']+'-details.png')]+([(549,287,132,177,r['id']+'-model.jpg')] if r['model'] else []):
            im=Image.open(MEDIA/filename).convert('RGB');im.thumbnail((width,height),Image.Resampling.LANCZOS);out.paste(im,(left+(width-im.width)//2,y+dy))
        draw.text((1272,y+45),r['status'],font=font(23),fill=('#205b36' if r['status']=='已过检查' else '#815520'))
        lines=[f"修图轮廓 {r['rawIou']:.1%}",('模型轮廓 %.1f%%'%(r['model']['iou']*100)) if r['model'] else '规格或外形待核实','颜色差值 '+str(max(r['colorPatches'].values()))]+textwrap.wrap(r['reason'],16)
        for j,line in enumerate(lines):draw.text((1272,y+86+27*j),line,font=font(16),fill='#26382c')
    out.save(OUT/'overview.png',optimize=True)

def manifest(entries,index):
    path=ROOT/'data-import/image-manifest.csv'
    raw=path.read_bytes().splitlines(keepends=True)
    base=b''.join(line for line in raw if not line.startswith(b'"docs/reviews/M32/main-photos/media/'))
    rows=io.StringIO();writer=csv.writer(rows,quoting=csv.QUOTE_ALL,lineterminator='\n')
    for r in entries:
        src=index[r['id']]
        writer.writerow(['docs/reviews/M32/main-photos/media/'+r['filename'],r['slug'],src['source'],'白色转台 · 审核候选','斜俯视',
           '原图描边、去背景、调亮、白底淡阴影；单只，保留原印花和褶纹；原照轮廓 '+str(r['rawIou'])+'，最大取色差 '+str(max(r['colorPatches'].values())),
           0,'M32 '+r['status']+'；等待工厂审核，未替换主图。原文件 SHA-256 '+src['sha256'],r['reason']])
    path.write_bytes(base.rstrip(b'\r\n')+b'\n'+rows.getvalue().encode('utf8'))

if __name__=='__main__': review()
