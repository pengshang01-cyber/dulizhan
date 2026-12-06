"""用导出的模型真实转动截图制作工厂总览。历史材料对照固定在本里程碑起点。"""
from pathlib import Path
from collections import Counter
from html import escape
import argparse,base64,json,gzip,subprocess,io,textwrap
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[2]
WORK=ROOT/"data-import/local/series"
OUT=ROOT/"docs/reviews/M31"
HOST="https://m31-all-3d-models-dulizhan.pengshang01.workers.dev"
LEVELS={"rough":"粗模","standard":"标准","refined":"精修"}
def read(p):
    return json.loads(p.read_text(encoding="utf8"))
def b64(data):
    return base64.b64encode(data).decode()
def dimensions(v):
    return v["dimensionsText"] or "工厂表暂无尺寸"
def font(size,bold=False):
    paths=["C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc","/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]
    return ImageFont.truetype(next(p for p in paths if Path(p).exists()),size)
def wrapped(d,point,text,typ,color,length=310,lines=3):
    x,y=point
    s=""
    out=[]
    for ch in text:
        if d.textlength(s+ch,font=typ)>length:
            out.append(s)
            s=""
        s+=ch
    if s:
        out.append(s)
    for i,line in enumerate(out[:lines]):
        d.text((x,y+i*(typ.size+3)),line+(("…") if i==lines-1 and len(out)>lines else ""),font=typ,fill=color)

def main(base, overview_only=False):
    OUT.mkdir(parents=True,exist_ok=True)
    records=[read(path) for path in (ROOT/"data/product-specs/catalog").glob("*.json")]
    records.sort(key=lambda p:min(v["row"] for v in p["variants"]))
    labels={"liner":"带褶蛋糕纸托","coated":"圆形淋膜杯","rolled":"圆形卷口杯"}
    grouped={("m311-"+key,name):[] for key,name in labels.items()}
    for p in records:
        for v in p["variants"]:
            group=(v.get("pleatPlan") or {}).get("group")
            key=("m311-"+group,labels[group]) if group else (p["family"],p["familyName"])
            grouped.setdefault(key,[]).append((p,v))
    grouped={key:value for key,value in grouped.items() if value}
    levels=Counter(v["modelLevel"] for p in records for v in p["variants"])
    w,cols,cw,ch=1600,5,312,212
    h=120+sum(52+((len(items)+cols-1)//cols)*ch for items in grouped.values())
    im=Image.new("RGB",(w,h),"#F1F3EF")
    d=ImageDraw.Draw(im)
    regular=font(15)
    small=font(13)
    bold=font(17,True)
    d.rectangle((0,0,w,105),fill="#183E38")
    d.text((25,12),"俊焙利  /  全款模型审核",font=font(32,True),fill="white")
    d.text((27,63),f"{sum(levels.values())} 个规格   ·   精修 {levels['refined']}   /   标准 {levels['standard']}   /   粗模 {levels['rough']}    |    米黄色为待工厂核对",font=font(18),fill="#E0E9DF")
    pos=115
    parts=[]
    familyrows=[]
    scopeRows=[]
    for (_,name),items in grouped.items():
        d.text((22,pos+5),name+"   /   "+str(len(items))+" 个规格",font=font(22,True),fill="#1F4941")
        pos+=52
        parts.append('<section><h2>'+escape(name)+' <small>'+str(len(items))+' 个规格</small></h2><div class="grid">')
        familyrows.append("| "+name+" | "+str(len(items))+" | "+"、".join(dict.fromkeys(p["product"]["zh"] for p,v in items))+" |")
        for i,(p,v) in enumerate(items):
            row=v["row"]
            slug=p["slug"]
            kind=v["modelLevel"]
            level=LEVELS[kind]
            plan=v.get("pleatPlan") or {}
            source={"factory-spec":"工厂按型号数过","factory-family":"工厂给的常用数","nearest-base":"按相近底径估算","missing-base":"无底径，暂估"}.get(plan.get("sourceKind"),"")
            fold_label=f'{plan["count"]} 道褶 · {source}' if plan else ""
            color={"rough":"#F4DFB9","standard":"#D4E6EF","refined":"#CBE2D6"}[kind]
            jpg=(WORK/"thumbs"/(str(row)+".jpg")).read_bytes()
            x=16+i%cols*cw
            y=pos+i//cols*ch
            d.rounded_rectangle((x,y,x+cw-6,y+ch-6),radius=5,fill="#FFFFFF")
            photo=Image.open(io.BytesIO(jpg))
            photo.thumbnail((176,111))
            im.paste(photo,(x+3,y+3))
            d.rectangle((x+198,y+12,x+273,y+42),fill=color)
            d.text((x+214,y+15),level,font=bold,fill="#283A36")
            if plan:
                d.text((x+183,y+53),str(plan["count"])+" 道褶",font=bold,fill="#233D34")
                d.text((x+181,y+79),source,font=small,fill="#5A645A")
            d.text((x+12,y+115),p["product"]["zh"],font=bold,fill="#20332D")
            wrapped(d,(x+12,y+141),v["label"]["zh"]+"  ·  "+dimensions(v),regular,"#34483F",286,2)
            note="；".join(v["missing"])
            status=note or ("沿用工厂已审核模型" if not v["url"].startswith("/models/catalog/") else "按表中尺寸生成")
            if plan and not plan["hasSizeEvidence"]:
                status="暂无成杯尺寸，仅供工厂查看。" + status
            wrapped(d,(x+12,y+183),status,small,"#855A32" if note else "#4C655B",284,1)
            title=escape(p["product"]["zh"])
            desc=escape(v["label"]["zh"]+" · "+dimensions(v))
            img='<img loading="lazy" width="220" height="160" src="data:image/jpeg;base64,'+b64(jpg)+'" alt="'+title+'">'
            folds_html='<p>'+escape(fold_label)+'</p>' if fold_label else ''
            parts.append(f'<article id="r{row}" data-level="{kind}"><button type="button" data-url="{escape(v["url"])}" data-row="{row}" data-title="{title} · {escape(v["label"]["zh"])}" aria-label="转动查看{title}">{img}</button><span class="badge">{level}</span><h3>{title}</h3><p>{desc}</p>{folds_html}<p class="note">{escape(status)}</p></article>')
        pos+=((len(items)+cols-1)//cols)*ch
        parts.append('</div></section>')
    im.save(OUT/"models overview.png".replace(" ","-"),optimize=True)
    js=b64(gzip.compress((WORK/"review-studio.txt").read_bytes(),mtime=0))
    pre='''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>俊焙利工厂模型审核总览</title><meta name="description" content="逐规格核对产品外形、尺寸和仍需补充的资料，可转动查看每个模型。"><meta name="robots" content="noindex,nofollow"><link rel="canonical" href="HOST/factory-models/"><link rel="alternate" hreflang="zh-CN" href="HOST/factory-models/"><style>*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#243e37;background:#f2f4f0}header{background:#183e38;color:white;padding:2rem max(4vw,20px)}main{padding:0 4vw 3rem}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:12px}article{background:white;padding:12px;border:1px solid #ced8d0}article button{display:block;border:0;background:#f5f2ee;width:100%;cursor:pointer}img{max-width:100%;height:auto}h3{font-size:1rem;margin:6px 0}p{margin:5px 0}small,.note{font-size:.85rem}.badge{padding:.12rem .6rem;background:#d4e6ef}article[data-level=rough] .badge{background:#f4dfb9}article[data-level=refined] .badge{background:#cbe2d6}dialog{width:min(650px,95vw);border:1px solid #82988e}canvas{width:100%;height:auto;aspect-ratio:4/3;touch-action:none;display:block}dialog button,select{padding:.5rem 1rem}dialog::backdrop{background:#17352ec0}.bar{margin:1rem 0}button:focus-visible{outline:3px solid #946741}</style></head><body><header><h1>工厂模型审核总览</h1><p>TOTAL 个规格 · 点产品图可以转动、放大。米黄色的粗模待核对，默认对访客隐藏。</p></header><main><label class="bar">只看 <select id="filter"><option value="">全部档次</option><option value="rough">粗模</option><option value="standard">标准</option><option value="refined">精修</option></select></label>'''.replace("HOST",HOST).replace("TOTAL",str(sum(levels.values())))
    end='''</main><dialog id="viewer"><h2 id="caption">查看模型</h2><canvas tabindex="0" aria-label="拖动或按方向键旋转，滚轮或双指缩放"></canvas><p id="message" role="status"></p><button id="close" type="button">关闭</button></dialog><script id="studio" type="application/octet-stream">GZIP</script><script>
const dlg=document.querySelector('#viewer'),msg=document.querySelector('#message'),canvas=dlg.querySelector('canvas');let loaded,seq=0;
function library(){if(!loaded){loaded=(async()=>{const zip=Uint8Array.from(atob(document.querySelector('#studio').textContent),c=>c.charCodeAt(0));const code=await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).text();const url=URL.createObjectURL(new Blob([code+';export default FactoryStudio;'],{type:'text/javascript'}));try{return (await import(url)).default}finally{URL.revokeObjectURL(url)}})();}return loaded;}
async function show(button){if(location.protocol==='file:'){location.href='HOST/factory-models/#r'+button.dataset.row;return;}const id=++seq;if(!dlg.open)dlg.showModal();document.querySelector('#caption').textContent=button.dataset.title;msg.textContent='正在打开…';try{const api=await library();if(id!==seq)return;const base=location.pathname.includes('/docs/reviews/')?'../../../public':'';await api.view(canvas,base+button.dataset.url);if(id===seq)msg.textContent='拖动或按方向键旋转，滚轮或双指缩放。';}catch{msg.textContent='模型暂时没打开，请刷新再试。';}}
document.addEventListener('click',e=>{const b=e.target.closest('button[data-url]');if(b)show(b)});dlg.addEventListener('close',async()=>{seq++;if(loaded)(await loaded).clear();});document.querySelector('#close').onclick=()=>dlg.close();
document.querySelector('#filter').onchange=e=>{for(const p of document.querySelectorAll('article'))p.hidden=Boolean(e.target.value&&p.dataset.level!==e.target.value);for(const s of document.querySelectorAll('main section'))s.hidden=!s.querySelector('article:not([hidden])')};
if(/^#r[0-9]+$/.test(location.hash)){const b=document.querySelector(location.hash+' button');if(b)show(b);}
</script></body></html>'''.replace("HOST",HOST).replace("GZIP",js)
    (OUT/"models.html").write_text(pre+"\n".join(parts)+end,encoding="utf8")
    (OUT/"families.md").write_text("# 模型家族\n\n| 家族 | 规格数 | 所含产品 |\n| --- | ---: | --- |\n"+"\n".join(familyrows)+"\n",encoding="utf8")
    if overview_only:
        return
    oldpaths=[f"src/content/products/{p['slug']}.json" for p in records]
    git=["git","-c",f"safe.directory={ROOT.as_posix()}","-C",str(ROOT),"cat-file","--batch"]
    data=io.BytesIO(subprocess.run(git,input="".join(base+":"+p+"\n" for p in oldpaths).encode(),capture_output=True,check=True).stdout)
    lines=["# 工厂材料和克重逐行对照","",f"旧资料来自 `{base}`。纸张克重为 g/m²；毫米表示厚度。空项在网站隐藏。","","| 确认表行 | 产品与规格 | 旧材料 → 确认材料 | 旧克重 → 确认克重 | 确认厚度 |","| ---: | --- | --- | --- | --- |"]
    transferred={}
    if any(v["row"] in (76,77) for p in records for v in p["variants"]):
        old_round=json.loads(subprocess.run(git[:-2]+["show",base+":src/content/products/coated-round-cups.json"],capture_output=True,check=True).stdout)
        transferred={n:(old_round,old_round["sizes"][i]) for n,i in [(76,4),(77,5)]}
    for p in records:
        length=int(data.readline().split()[-1])
        old=json.loads(data.read(length))
        data.read(1)
        originals=iter(old["sizes"])
        for v in p["variants"]:
            if v["row"] in transferred: source,s=transferred[v["row"]]
            else: source,s=old,next(originals)
            before=s.get("paperWeight") or source.get("gsm")
            mat=(s.get("material") or source.get("material") or {}).get("zh","")
            lines.append(f"| {v['row']} | {p['product']['zh']} · {v['label']['zh']} | {mat or '空'} → {p['material']['zh']} | {before or '空'} → {v['grammageGsm'] or '空'} | {(v['thickness'] or {}).get('zh','—')} |")
    (OUT/"data-changes.md").write_text("\n".join(lines)+"\n",encoding="utf8")
if __name__=="__main__":
    arg=argparse.ArgumentParser()
    arg.add_argument("--base",default="07e41a1")
    arg.add_argument("--overview-only",action="store_true")
    args=arg.parse_args();main(args.base,args.overview_only)
