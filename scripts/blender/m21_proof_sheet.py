"""将两张平纸图和同一份网上模型的实渲排在一起，供工厂核对。"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".astro/m21-measured-proof"


def compose(font, bold):
    sheet = Image.new("RGB", (2000, 1160), "#f6f4ef")
    pen = ImageDraw.Draw(sheet)
    def label(x, y, text, size, color="#243a37", weight=False):
        pen.text((x, y), text, fill=color, font=ImageFont.truetype(str(bold if weight else font), size))
    label(46, 30, "一张纸压成杯，图案去了哪里？", 46, weight=True)
    label(48, 106, "每格 5 mm。蓝底白字是同一个示例标志，分别印在直边和转角。橙色是多出来、位置还没确定的纸。", 26)
    cols = [(46, 342), (404, 422), (842, 422), (1280, 319), (1615, 339)]
    for (x,_), title in zip(cols, ("平纸上的图案", "整杯效果", "转角放大", "卷边放大", "杯底")):
        label(x, 170, title, 24, "#54746a", True)
    for shape, name, line, top in (
        ("square", "方杯", "壁 33 mm，卷边纸宽 10 mm。每侧多出约 4.95 mm。", 230),
        ("rectangular", "长方杯", "长边正中：壁 40 mm，卷边纸宽 13 mm。短边正中：壁 40 mm，卷边纸宽 12 mm。", 663),
    ):
        label(46,top,name,33,weight=True)
        label(220,top+4,line,24)
        evidence = json.loads((WORK/shape/"layers.json").read_text(encoding="utf8"))
        for (x, width), view in zip(cols, ("ink", "whole", "corner", "roll", "base")):
            image = Image.open(WORK/(shape+"-ink.png") if view == "ink" else WORK/shape/(view+".png")).convert("RGBA")
            box = (x,top+68,x+width,top+68+238)
            pen.rounded_rectangle(box, 4, fill="#ffffff", outline="#d5dcd7", width=2)
            fit = ImageOps.contain(image,(width-12,226),Image.Resampling.LANCZOS)
            sheet.paste(fit,(x+(width-fit.width)//2,top+68+(238-fit.height)//2),fit)
        hit = evidence["hiddenLetter"]
        label(47,top+328,
              f'在转角离杯底 {hit["heightMm"]} mm 的位置，外层蓝色纸面挡住了里层的白色笔画。', 25)
        label(47,top+370,"方杯四角各 5 折。" if shape=="square" else "长方杯四角各 4 折，俯看顺时针叠压。",22,"#52645c")
    pen.line((46,1101,1954,1101),fill="#c6cfc7",width=2)
    label(46,1113,"工厂手量 · 按刀模原尺寸排版 · 转角位置供看效果，正式印刷以实物打样为准。",21,"#53665c")
    sheet.save(ROOT/"docs/reviews/M21/forming-test.jpg",quality=91,optimize=True,subsampling=0)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--font", type=Path, required=True)
    ap.add_argument("--bold", type=Path, required=True)
    args = ap.parse_args()
    compose(args.font, args.bold)
