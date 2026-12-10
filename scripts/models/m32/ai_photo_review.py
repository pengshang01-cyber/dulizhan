"""把每次出图的原始回执、检查数值和逐张人眼记录汇成离线审核页。"""
import csv
import hashlib
import html
import json
import shutil
import textwrap
from pathlib import Path
from material_basis import material_basis
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / "data-import/local/M32.2"
REVIEW = ROOT / "docs/reviews/M32/main-photos"
MEDIA = REVIEW / "media"
RES = Image.Resampling.LANCZOS
GROUP = {"02":"round", "03":"triangular", "04":"square", "05":"leaf", "07":"boat", "08":"rectangular"}
FONT = next((f for f in [Path("C:/Windows/Fonts/msyh.ttc"), Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")] if f.exists()), None)

def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")

def paste_fit(canvas, img, bounds):
    x,y,w,h = bounds
    thumb = ImageOps.contain(img.convert("RGB"), (w,h), method=RES)
    canvas.paste(thumb, (x+(w-thumb.width)//2,y+(h-thumb.height)//2))

def write_jpeg(path, image, quality=92):
    image.convert("RGB").save(path, quality=quality, subsampling=0, optimize=True)

def clean_path(file):
    return Path(file).as_posix()

def photo(record):
    with Image.open(ROOT/record["file"]) as original:
        return ImageOps.exif_transpose(original).convert("RGB")

def reference_strip(ids, index, box, key):
    strip = Image.new("RGB", (810,310),"#eceae5")
    d = ImageDraw.Draw(strip)
    for i, ref in enumerate(ids):
        original = photo(index[ref])
        paste_fit(strip, original, (i*270,0,270,279))
        d.text((i*270+10,286),ref, fill="#212424",font=ImageFont.truetype(str(FONT),15))
    write_jpeg(MEDIA/(key+"-refs.jpg"),strip)
    primary = photo(index[ids[0]])
    x0,y0,x1,y1 = box
    mx,my = int((x1-x0)*.10),int((y1-y0)*.22)
    enlarged = primary.crop((max(0,x0-mx),max(0,y0-my),min(primary.width,x1+mx),min(primary.height,y1+my)))
    enlarged.thumbnail((780,500),RES)
    write_jpeg(MEDIA/(key+"-ref.jpg"),enlarged)

def crop_pair(original, candidate, boxes, marks, name):
    # Equal pixel count in the original file and the exported WebP, never enlarged.
    strip = Image.new("RGB", (368,180),"white")
    crops = []
    for i,(image,box) in enumerate(zip([original,candidate],boxes)):
        cx = round(box[0]+(box[2]-box[0])*marks[i][0])
        cy = round(box[1]+(box[3]-box[1])*marks[i][1])
        x=max(0,min(image.width-180,cx-90));y=max(0,min(image.height-180,cy-90))
        strip.paste(image.crop((x,y,x+180,y+180)), (188*i,0))
        crops.append([x,y,180,180])
    # PNG keeps each original pixel, including white-on-white edges.
    strip.save(MEDIA/name,optimize=True)
    return crops

def green_print(original, candidate, boxes):
    panel=Image.new("RGB",(1020,355),"white")
    pen=ImageDraw.Draw(panel)
    for i,(image,box,label) in enumerate(zip((original,candidate),boxes,("原照　看左前角折面上的小白点","新图　对照同一处印花"))):
        x,y,X,Y=box
        w,h=X-x,Y-y
        front=image.crop((round(x-.01*w),round(y+.44*h),round(x+.43*w),round(y+.91*h)))
        paste_fit(panel,front,(i*510+5,42,500,306))
        pen.text((i*510+8,7),label,fill="#283931",font=ImageFont.truetype(str(FONT),22))
    write_jpeg(MEDIA/"green-front-print.jpg",panel,95)

def get_attempts(key, refs, index):
    attempts=[]
    for f in sorted(WORK.glob(key+"-r*-checks.json")):
        check=load(f); run=check["attempt"]; stem=f"{key}-r{run}"
        receipt=load(WORK/(stem+".json")); model=WORK/(stem+"-model.json")
        if receipt["ids"]!=refs: raise ValueError(key+" 同一轮必须使用相同的三张原照")
        areas=check["color"]["patches"]
        item={"attempt":run, "nativePixels":check["native"],"nativeSHA256":receipt["sha256"],
              "exportPixels":[2048,2048], "webpBytes":check["bytes"], "widthPercent":check["coverage"],
              "backgroundCorners":check["corners"],"color":check["color"],"maxColor":max(a["校正后"] for a in areas.values()),
              "guide":load(WORK/("bounds.json" if run==1 else f"bounds-r{run}.json"))["generated"][key],
              "imageBox":check["box"],"sourceBox":check["sourceBox"],
              "model":load(model) if model.exists() else None,
              "prompt":receipt["prompt"]}
        attempts.append(item)
    if sorted(a["attempt"] for a in attempts)!=list(range(1,len(attempts)+1)) or len(attempts)>4:
        raise ValueError(key+" 的出图回执不连续或超过重试上限")
    return attempts

def overview(rows):
    w, h, top = 1560,260,114
    canvas=Image.new("RGB",(w,top+h*len(rows)),"#f3f2ef")
    d=ImageDraw.Draw(canvas)
    def draw(pos,s,pt=17,fill="#202826"):
        d.text(pos,s,fill=fill,font=ImageFont.truetype(str(FONT),pt))
    draw((24,11),"淋膜纸杯 · 重新出图审核",32)
    draw((25,58),"从左到右看原照、候选、外形叠图、杯口及杯脚。每行的结果另列在最右。",18)
    for i,r in enumerate(rows):
        y=top+i*h
        d.rectangle((10,y,w-10,y+h-5),fill="white")
        key=r["id"]; draw((22,y+8),key+"  "+r["name"],20)
        for x,s in [(24,key+"-ref.jpg"),(302,key+"-ai.webp"),(588,key+"-outline.jpg")]:
            with Image.open(MEDIA/s) as im:
                if s.endswith("webp"): im=im.crop(r["best"]["imageBox"])
                paste_fit(canvas,im,(x,y+43,263,h-68))
        for j,k in enumerate(("rim","foot")):
            paste_fit(canvas,Image.open(MEDIA/(key+"-"+k+".png")),(880,y+38+j*102,213,97))
        draw((1121,y+14),r["status"],20,"#754227")
        draw((1121,y+55),r["shapeShort"])
        draw((1121,y+90),"颜色差值 %.2f　·　重做 %d 次"%(r["best"]["maxColor"],len(r["attempts"])-1))
        for j,line in enumerate(textwrap.wrap(r["reason"],width=21)[:3]):
            draw((1121,y+130+j*25),line,16)
    canvas.save(REVIEW/"overview.png",optimize=True)

def make_html(rows):
    esc=html.escape
    def pic(f,alt,cls=""):
        return '<a href="media/'+f+'"><img loading="lazy" class="'+cls+'" src="media/'+f+'" alt="'+esc(alt)+'"></a>'
    release_file=REVIEW/"release.json"
    release=load(release_file) if release_file.is_file() else {}
    choices={r["id"]:r for r in release.get("rows",[])}
    current=('<p><b>12 月 6 日工厂确认十张图都对上了。</b> 六款各用一张主图，另有四张花色图。'
             '<a href="release.json">查看采用的文件和测量数</a>　'
             '<a href="media/green-release.jpg">看绿花方杯补回的小白点</a>。下方保留 12 月 5 日每一版的对照。</p>'
             if release else '<p>商品页沿用原图，等工厂审核。</p>')
    articles=[]
    for r in rows:
        k=r["id"];choice=r["best"]; model=choice["model"]
        extra=('<a href="media/round-rim-count.jpg">展开杯口，逐个对数</a>' if k=='02-04'
               else '<a href="media/green-front-print.jpg">看左前角的小白点</a>' if k=='04-03' else '')
        fold=r["foldActual"]; paper=r["printCheck"]
        accepted=choices.get(k)
        status=("工厂已选 · "+accepted["use"]) if accepted else r["status"]
        selection=""
        if accepted:
            detail=' <a href="media/green-release.jpg">看补回的小白点</a>。' if k=="04-03" else ''
            selection=(f'<p><b>12 月 6 日选用</b>　{esc(accepted["use"])}，与原照轮廓重合 {accepted["photoOverlap"]:.2f}%，'
                       f'最大颜色差值 {accepted["maxColorDifference"]:.2f}。{detail}</p>')
        patches="，".join(n+" "+("%.2f"%v["校正后"]) for n,v in choice["color"]["patches"].items())
        attempts="".join('<li>第 %d 版，颜色最大差值 %.2f%s。%s</li>'%(a["attempt"],a["maxColor"],"；模型重合 %.2f%%"%(a["model"]["iou"]*100) if a["model"] else "",esc(a["visualNote"])) for a in r["attempts"])
        articles.append(f'''<article id="p-{k}"><header><div><span>{esc(r["role"])}　{k}</span><h2>{esc(r["name"])}</h2></div><strong>{esc(status)}</strong></header>{selection}
<div class="cols"><section><h3>12 月 4 日原照</h3>{pic(k+"-ref.jpg","原照，截取这一只杯子附近的画面")}{pic(k+"-refs.jpg","这次使用的三张完整原照缩略图")}<p>参考编号　{"、".join(r["refs"])}</p></section>
<section><h3>新图 · 第 {choice["attempt"]} 版</h3>{pic(k+"-ai.webp",r["name"]+"产品图")}<p>点图看 2048 × 2048 全图。杯子占画面 {choice["widthPercent"]:.0f}%。</p></section>
<section><h3>杯形核对</h3>{pic(k+"-outline.jpg","杯形两条轮廓叠在一起")}<p>{esc(r["shapeShort"])}。{("蓝线是新图，红线是同规格模型。" if model else "蓝线是原照，红线是新图。此图只能比较外观，不能量实物尺寸。")}{esc(r["spec"])}</p></section>
<section class="details"><h3>100% 局部</h3><p>左边原照，右边新图。点开查看原大小。</p><h4>杯口</h4>{pic(k+"-rim.png","原照与新图的杯口局部","pixel")}<h4>杯脚</h4>{pic(k+"-foot.png","原照与新图的杯脚局部","pixel")}</section></div>
<div class="checks"><p><b>完整性</b>　{esc(r["integrity"])}</p><p><b>原照褶数</b>　{esc(r["expected"])}</p><p><b>新图褶数</b>　{esc(fold)} {extra}</p><p><b>印花</b>　{esc(paper)}</p><p><b>颜色</b>　{esc(patches)}。12 月 5 日检查线为 5。</p><p><b>12 月 5 日记录 · {esc(r["status"])}</b>　{esc(r["reason"])}</p></div>
<details><summary>查看各次出图的结果</summary><ol>{attempts}</ol></details></article>''')
    nav=" ".join('<a href="#p-'+r["id"]+'">'+esc(r["name"])+'</a>' for r in rows)
    return '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="description" content="工厂查看六款淋膜纸杯的新图、原照、杯口杯脚细节，以及每组的检查结果。"><title>淋膜纸杯新图审核 · M32.2</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f2ee;color:#242c28;font:16px/1.55 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1580px;margin:auto;padding:26px clamp(12px,2vw,32px)}h1,h2,h3,h4,p{margin:0 0 .55em}h1{font-size:clamp(27px,4vw,46px);line-height:1.1}h2{line-height:1.2;font-size:1.45rem}h3{font-size:1rem}h4,header span{font-size:.85rem}h4{margin:8px 0 2px}small,header span{color:#4b5550}nav{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}a{color:#265748;text-underline-offset:3px}nav a{padding:3px 9px;border:1px solid #b9c8c1;border-radius:3px}article{scroll-margin-top:10px;margin:20px 0;background:#fff;border:1px solid #d7dbd5;padding:clamp(12px,2vw,22px)}header{display:flex;justify-content:space-between;gap:12px;align-items:center;border-bottom:1px solid #d7dbd5;margin-bottom:15px}header strong{background:#f7ede1;color:#70502d;padding:4px 10px;white-space:nowrap;font-size:.88rem}.cols{display:grid;grid-template-columns:1fr 1.15fr 1fr 1.1fr;gap:18px}section{min-width:0}section img{display:block;width:100%;height:auto;object-fit:contain;margin:0 0 5px}section p,.checks p,details{font-size:.88rem}section img.pixel{width:368px;max-width:100%}.checks{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 24px;border-top:1px solid #ddd;margin-top:12px;padding-top:12px}summary{cursor:pointer;text-decoration:underline;text-underline-offset:3px}@media(max-width:800px){.cols,.checks{grid-template-columns:1fr 1fr}}@media(max-width:500px){.checks{grid-template-columns:minmax(0,1fr)}.cols{gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}.cols section:nth-child(n+3){grid-column:1/-1}.cols section:nth-child(-n+2) h3{font-size:.9rem}header{align-items:flex-start}header strong{white-space:normal}main{padding:18px 10px}nav{gap:5px}}
</style></head><body><main><h1>淋膜纸杯新图审核</h1><p>6 款杯子，10 组花色和大小。每组使用同一只杯子的三张工厂原照，用内置图片工具重新出图。旧的 9 张抠图已撤下。</p>
<p>先看杯口与杯脚是否完整，再看褶数、印花和尺寸。原照无法认准规格的单独标出。</p>'''+current+'''<p><a href="overview.png">看 12 月 5 日的审核长图</a>　<a href="checks.json">查看每次出图的测量记录和取色位置</a></p><nav>'''+nav+"</nav>"+"".join(articles)+"</main></body></html>\n"

def main():
    decisions=load(Path(__file__).with_name("ai-photo-decisions.json"))
    index={r["id"]:r for r in load(ROOT/"data-import/local/M32/index.json")}
    MEDIA.mkdir(parents=True,exist_ok=True)
    results=[]; registry=[]
    for r in decisions:
        key=r["id"]; ids=r["refs"]
        r["attempts"]=get_attempts(key,ids,index)
        for a,note in zip(r["attempts"],r["attemptNotes"],strict=True):
            a["visualNote"]=note
        selected=next(a for a in r["attempts"] if a["attempt"]==r["selected"])
        r["best"]=selected; stem=key+"-r"+str(r["selected"])
        # A product without a verified model may pass once the physical ratios
        # have a positively identified specification and measured endpoints.
        ratio=r.get("confirmedRatios")
        model=selected["model"]
        shape_ok=(model["iou"]>=.92 if model else
                  bool(ratio and ratio.get("sourceRow") and ratio.get("measurements")
                       and 0<=ratio["maxDifferencePercent"]<=5))
        if r["status"]=="可交工厂审图" and (not r["foldOK"] or not r["printOK"] or selected["maxColor"]>5 or not shape_ok):
            raise ValueError("不满足已列检查的图片被误标合格 "+key)
        if model:
            r["shapeShort"]="同规格模型重合 %.2f%%"%(model["iou"]*100)
        elif ratio:
            r["shapeShort"]="同规格尺寸比例差 %.2f%%"%ratio["maxDifferencePercent"]
        else:
            r["shapeShort"]="同规格比例待确认"
        def projected_ratio(box):
            left,top,right,bottom=box
            return (bottom-top)/(right-left)
        ai_ratio=projected_ratio(selected["imageBox"])
        ref_ratio=projected_ratio(selected["sourceBox"])
        r["photoRatios"]={"referenceHeightOverWidth":round(ref_ratio,4),
                          "generatedHeightOverWidth":round(ai_ratio,4),
                          "differencePercent":round(abs(ai_ratio/ref_ratio-1)*100,2),
                          "unit":"照片投影比例，不能代替确认表上的底、口和高"}
        reference_strip(ids,index,selected["sourceBox"],key)
        shutil.copyfile(WORK/(stem+".webp"),MEDIA/(key+"-ai.webp"))
        proof="-model.jpg" if selected["model"] else "-outline.jpg"
        shutil.copyfile(WORK/(stem+proof),MEDIA/(key+"-outline.jpg"))
        original=photo(index[ids[0]])
        ai=Image.open(MEDIA/(key+"-ai.webp")).convert("RGB")
        if key=="04-03":
            green_print(original,ai,[selected["sourceBox"],selected["imageBox"]])
        crops={}
        for name in ["rim","foot"]:
            crops[name]=crop_pair(original,ai,[selected["sourceBox"],selected["imageBox"]],r["cropPositions"][name],key+"-"+name+".png")
        r["detailsPixels"]=crops
        r["references"]=[{"id":idx,"sha256":index[idx]["sha256"],"file":Path(index[idx]["source"]).name} for idx in ids]
        r["exportSHA256"]=hashlib.sha256((MEDIA/(key+"-ai.webp")).read_bytes()).hexdigest()
        audit= r["shapeShort"]+"；最大颜色差值 %.2f；"%selected["maxColor"]+r["reason"]
        registry.append([clean_path((MEDIA/(key+"-ai.webp")).relative_to(ROOT)), "pet-coated-"+GROUP[key[:2]]+"-cups", " | ".join(index[i]["source"] for i in ids),"AI 依据工厂实拍重新生成","审核页 checks.json / "+key+" / 第 "+str(r["selected"])+" 版",audit,str(len(r["attempts"])-1),"三张原照一起生成；全画面等比排版为 2048 方图，白底、WebP。",r["status"]+"；仅工厂预览。",material_basis("pet-coated-"+GROUP[key[:2]]+"-cups")])
        results.append(r)
    source_extra=load(WORK/"bounds.json")["source07_26"]
    save_json(REVIEW/"checks.json",{"version":"M32.2","generator":"Codex 内置图片工具，未返回具体模型版本","sourceOutline07_26":source_extra,"rows":results})
    (REVIEW/"index.html").write_text(make_html(results),encoding="utf-8")
    overview(results)
    manifest=ROOT/"data-import/image-manifest.csv"
    with manifest.open(encoding="utf-8-sig",newline="") as f: buf=list(csv.reader(f))
    buf=[r for r in buf if not (r[0].startswith("docs/reviews/M32/main-photos/media/") and r[3]=="AI 依据工厂实拍重新生成")]
    bom=manifest.read_bytes().startswith(b"\xef\xbb\xbf")
    with manifest.open("w",encoding="utf-8-sig" if bom else "utf-8",newline="") as f:
        csv.writer(f,lineterminator="\n").writerow(buf[0])
        csv.writer(f,lineterminator="\n",quoting=csv.QUOTE_ALL).writerows(buf[1:]+registry)
    print(len(results),"组，",sum(len(r["attempts"]) for r in results),"次出图；",len(list(MEDIA.iterdir())),"个展示文件")

if __name__=="__main__":
    main()
