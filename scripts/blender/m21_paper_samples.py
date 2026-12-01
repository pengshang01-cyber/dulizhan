"""从 1280×720 工作帧取屏幕材质色。源图只读；运行脚本可重算报告中的像素和显示值。"""
from pathlib import Path
from statistics import median

from PIL import Image, ImageStat


FRAMES = Path(__file__).resolve().parents[2] / "data-import/video-frames"
PATCH = 22
SAMPLES = {
    "square49": ("正方形卷口杯本色/f0049-01.633s.jpg",
                 [(342, 294), (380, 325), (675, 275)]),
    "square122": ("正方形卷口杯本色/f0122-04.067s.jpg",
                  [(431, 318), (505, 307), (680, 333)]),
    "rect168": ("长方形卷口杯本色/f168-5p60s.jpg",
                [(686, 270), (730, 300), (655, 310)]),
    "white153": ("长方形卷口杯白底印粉色/f153-5p10s.jpg",
                 [(693, 236), (780, 253), (745, 269)]),
    "pink153": ("长方形卷口杯白底印粉色/f153-5p10s.jpg",
                [(572, 410), (634, 432), (731, 465)]),
}


def sample(path, points):
    with Image.open(FRAMES / path) as im:
        if im.size != (1280, 720):
            raise ValueError(f"需要原分辨率工作帧：{path}")
        patches = [ImageStat.Stat(im.crop((x, y, x + PATCH, y + PATCH))).median
                   for x, y in points]
    return [median(channel) for channel in zip(*patches)]


def linear(value):
    x = value / 255
    return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4


def srgb(value):
    encoded = 12.92 * value if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
    return round(255 * min(1, max(0, encoded)))


def gains():
    # 白纸只提供中性色参考。保留白纸原有相对亮度，不用纸白指定曝光。
    white_path, white_points = SAMPLES["white153"]
    white = sample(white_path, white_points)
    channels = [linear(v) for v in white]
    y = sum(weight * value for weight,value in zip((.2126,.7152,.0722),channels))
    return [y/value for value in channels]


def corrected(key):
    return [linear(v) * g for v, g in zip(sample(*SAMPLES[key]), gains())]


if __name__ == "__main__":
    for label, keys in {"square": ["square49", "square122"], "rect": ["rect168"],
                        "pink": ["pink153"], "white": ["white153"]}.items():
        channels = zip(*(corrected(key) for key in keys))
        rgb = [srgb(median(channel)) for channel in channels]
        print(label, "#%02x%02x%02x" % tuple(rgb))
        for key in keys:
            print(" ", key, "median", sample(*SAMPLES[key]), "linear gains",
                  [round(v, 4) for v in gains()])
