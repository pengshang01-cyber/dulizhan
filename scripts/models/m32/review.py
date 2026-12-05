"""把工厂带尺照、模型和逐规格结果排成离线审核页与长图。"""
import base64
import io
import json
from html import escape
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / "data-import/local/M32"
OUT = ROOT / "docs/reviews/M32"
LEVEL = {"refined": "精修", "standard": "标准", "rough": "粗模"}


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def font(size, bold=False):
    choices = ["C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
               "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]
    return ImageFont.truetype(next(p for p in choices if Path(p).exists()), size)


def lines(draw, text, face, width):
    result, line = [], ""
    for ch in str(text):
        if ch == "\n" or (line and draw.textlength(line + ch, font=face) > width):
            result.append(line)
            line = ""
        if ch != "\n":
            line += ch
    return result + [line]


def jpg(im):
    buffer = io.BytesIO()
    im.convert("RGB").save(buffer, "JPEG", quality=87, optimize=True)
    return buffer.getvalue()


def picture(path):
    with Image.open(path) as im:
        result = ImageOps.exif_transpose(im).convert("RGB")
    result.thumbnail((670, 500), Image.Resampling.LANCZOS)
    return result


def render():
    OUT.mkdir(parents=True, exist_ok=True)
    audits = read(ROOT / "data-import/m32-photo-review.json")
    sources = {r["id"]: r for r in read(WORK / "index.json")}
    image_data, cards, bands = {}, [], []
    label_font, body_font = font(19, True), font(17)
    width = 1470
    for group in audits:
        catalog = read(ROOT / "data/product-specs/catalog" / (group["slug"] + ".json"))
        product = catalog["product"]["zh"]
        variants = {v["row"]: v for v in catalog["variants"]}
        members = group["specs"]
        cards.append(f'<h2>{escape(product)} <small>{len(members)} 个规格</small></h2>')
        band = Image.new("RGB", (width, 47), "#e1e8e1")
        ImageDraw.Draw(band).text((18, 7), product, font=font(23, True), fill="#1c463d")
        bands.append(band)
        for spec in members:
            row = spec["row"]
            v = variants[row]
            matched = spec.get("photo") if spec.get("match") else None
            photo_id = matched or spec.get("reference") or spec.get("photo")
            comparison = WORK / "compare"
            exact = comparison / f"{row}-photo.png"
            photo = exact if exact.exists() else ROOT / sources[photo_id]["file"] if photo_id else None
            model = comparison / f"{row}-model.png"
            if not model.exists():
                model = ROOT / f"data-import/local/series/thumbs/{row}.jpg"
            overlay = comparison / f"{row}-overlay.png"
            native = spec.get("iou")
            value = f"{native:.1%}" if isinstance(native,(float,int)) else "无法核对"
            verdict = "达标 · 精修" if spec["passed"] else "待核 · 保留" + LEVEL[v["modelLevel"]]
            photo_label = ("对应照片 " if matched else "同款参考 ") + (photo_id or "暂无")
            model_label = "模型外形" if spec["passed"] else ("旧模型（候选对照）" if spec.get("comparisonOnly") else "核对用模型")
            overlay_label = ("轮廓重合 " + value) if matched else ("候选对照 " + value if overlay.exists() else "没有同规格轮廓")
            captions = [photo_label, model_label, overlay_label]
            paths = [photo, model, overlay if overlay.exists() else None]
            title = v["label"]["zh"] + "　·　确认表第 " + str(row) + " 行"
            notes = [spec["folds"], spec["comment"]]
            if spec.get("missing"):
                notes.append(spec["missing"])
            body_width = 495
            paragraphs = [lines(ImageDraw.Draw(band), s, body_font, body_width) for s in notes]
            h = max(226, 62 + sum(len(q)*24 + 7 for q in paragraphs))
            strip = Image.new("RGB", (width, h), "#ffffff")
            d = ImageDraw.Draw(strip)
            html_pics = []
            for i,(path, caption) in enumerate(zip(paths,captions)):
                x = 16 + i*310
                d.text((x, 9), caption, font=body_font, fill="#34463f")
                if path and path.exists():
                    im = picture(path)
                    key = str(path)
                    if key not in image_data:
                        image_data[key] = base64.b64encode(jpg(im)).decode()
                    html_pics.append('<figure><img loading="lazy" alt="'+escape(caption,quote=True)+'" src="data:image/jpeg;base64,' + image_data[key] + '"><figcaption>'+escape(caption)+'</figcaption></figure>')
                    im.thumbnail((297, h-50), Image.Resampling.LANCZOS)
                    strip.paste(im, (x+(297-im.width)//2, 38+(h-47-im.height)//2))
                else:
                    d.text((x+56,h//2), "没有可靠对照", font=body_font, fill="#746653")
                    html_pics.append('<figure><div class="absent">没有可靠对照</div><figcaption>'+escape(caption)+'</figcaption></figure>')
            x, y = 952, 8
            d.text((x,y), title, font=label_font, fill="#222d28")
            d.text((x,y+28), verdict, font=body_font, fill="#216145" if spec["passed"] else "#815324")
            y+=54
            for para in paragraphs:
                for line in para:
                    d.text((x,y),line,font=body_font,fill="#324039")
                    y+=24
                y+=6
            d.line((12,h-1,width-12,h-1),fill="#d7ded8",width=1)
            bands.append(strip)
            cards.append('<article id="r'+str(row)+'"><div class="photos">'+''.join(html_pics)+'</div><div class="details"><h3>'+escape(title)+'</h3><strong>'+verdict+'</strong>'+''.join('<p>'+escape(s)+'</p>' for s in notes)+'</div></article>')
    count = sum(len(g["specs"]) for g in audits)
    passed = sum(s["passed"] for g in audits for s in g["specs"])
    intro = f"6 款 · {count} 个规格 · {passed} 个达标。照片能认出规格、能数清褶子、轮廓重合至少 92% 才通过。"
    long = Image.new("RGB",(width,102+sum(b.height for b in bands)),"#1b4038")
    d = ImageDraw.Draw(long)
    d.text((18,8),"淋膜纸杯 · 工厂照片与模型核对",font=font(32,True),fill="white")
    d.text((20,60),intro,font=label_font,fill="#e7efe9")
    y=102
    for band in bands:
        long.paste(band,(0,y));y+=band.height
    long.save(OUT/"review.png",optimize=True)
    head = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>淋膜纸杯照片与模型核对</title><meta name="description" content="工厂逐个规格核对淋膜纸杯的照片、模型、褶数和外形。"><meta name="robots" content="noindex,nofollow"><link rel="canonical" href="https://m31-all-3d-models-dulizhan.pengshang01.workers.dev/factory-models/m32/"><link rel="alternate" hreflang="zh-CN" href="https://m31-all-3d-models-dulizhan.pengshang01.workers.dev/factory-models/m32/"><style>*{box-sizing:border-box}body{max-width:1580px;margin:auto;padding:20px;font:16px/1.55 system-ui,sans-serif;color:#213e35;background:#f7f8f5}h1{margin:.4em 0}h2{background:#dce6dd;padding:8px 14px}small,figcaption{font-size:.9rem}article{display:grid;grid-template-columns:3fr 1.6fr;gap:20px;margin:0 0 14px;padding:12px;background:white;border-bottom:1px solid #cad5ce}.photos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;align-content:start}figure{margin:0;text-align:center}img,.absent{width:100%;height:190px;object-fit:contain;background:#f7f8f5}.absent{display:grid;place-items:center;color:#746653}.details h3{margin:0}.details p{margin:.4em 0}strong{color:#6e4c1d}@media(max-width:850px){article{display:block}.details{margin-top:12px}img,.absent{height:115px}body{padding:10px}figcaption{font-size:12px}}</style></head><body>'''
    (OUT/"review.html").write_text(head+'<h1>淋膜纸杯 · 照片和模型</h1><p><a href="main-photos/index.html">查看白底主图候选与 100% 局部</a></p><p>'+intro+'</p><p>“同款参考”可以对照杯形。规格还没对上的分数只供找差别，不能用来通过审核。可放大图片查看细节。</p>'+''.join(cards)+'</body></html>',encoding="utf8")


if __name__ == "__main__":
    render()
