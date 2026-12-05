"""沿素白大圆杯的杯口展开一圈，让工厂可逐道复查。所有点只画在单独的核对图上。"""
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks

ROOT = Path(__file__).resolve().parents[3]
MEDIA = ROOT / "docs/reviews/M32/main-photos/media"
WORK = ROOT / "data-import/local/M32.2"
FONT = next(p for p in [Path("C:/Windows/Fonts/msyh.ttc"),Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")] if p.exists())

# 根据每次生成的可见口沿定位椭圆。相位从右侧开始，第一半圈沿近侧走。
RIM_BANDS = [(0.355, 0.340), (0.363, 0.344), (0.361, 0.342), (0.344, 0.324)]


def main():
    sheet = Image.new("RGB", (1480, 4 * 196 + 65), "white")
    pen = ImageDraw.Draw(sheet)
    label = ImageFont.truetype(str(FONT),18)
    pen.text((14,9),"白色大圆杯　从右侧沿杯口展开一整圈。红线标记可见波峰，左右两端接回同一个位置。",fill="#283931",font=label)
    for attempt,(middle,radius) in enumerate(RIM_BANDS, 1):
        stem = f"02-04-r{attempt}"
        box = json.loads((WORK/(stem+"-checks.json")).read_text("utf8"))["box"]
        cup = Image.open(WORK/(stem+".webp")).convert("RGB").crop(box)
        angles = np.linspace(0,2*np.pi,1440,endpoint=False)
        distance = np.linspace(-.28,.14,120)[:,None]
        x = (.5 + (.482+distance*.45)*np.cos(angles))*cup.width
        y = (middle + (radius+distance*.33)*np.sin(angles))*cup.height
        strip = cv2.remap(np.asarray(cup),x.astype("float32"),y.astype("float32"),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
        signal = cv2.cvtColor(strip,cv2.COLOR_RGB2GRAY)[73:98].mean(axis=0)
        wave = gaussian_filter1d(signal,2,mode="wrap") - gaussian_filter1d(signal,16,mode="wrap")
        peaks = find_peaks(np.tile(wave,3),prominence=.72,distance=14)[0]
        peaks = peaks[(peaks>=1440)&(peaks<2880)] - 1440
        top = 60+(attempt-1)*196
        pen.text((14,top),f"第 {attempt} 版　约 {len(peaks)} 个可见波峰，原照大杯为 50 道",fill="#283931",font=label)
        sheet.paste(Image.fromarray(strip),(16,top+28))
        for i,v in enumerate(peaks,1):
            px=16+int(v)
            pen.line((px,top+150,px,top+156),fill="#aa391e")
            pen.text((px-3,top+157),str(i),fill="#2d2422")
    MEDIA.mkdir(exist_ok=True,parents=True)
    sheet.save(MEDIA/"round-rim-count.jpg",quality=94,subsampling=0)


if __name__=="__main__":
    main()
