"""对齐同一外露折缘，比较原片与前、后两份 Blender 图。坐标单位为 1280×720 原图像素。"""

import argparse
import json
from pathlib import Path
from statistics import median

from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
SAMPLES = {
    # F49 和 F122 用于登记弧面折缘。F48 和 F124 只在几何推导后独立检查。
    49: [(548, 553, 597), (570, 552, 595), (590, 551, 592)],
    122: [(485, 725, 763), (495, 724, 761), (510, 722, 758), (530, 720, 756),
          (550, 718, 750), (570, 715, 745)],
    48: [(548, 562, 606), (570, 561, 604), (590, 560, 601)],
    124: [(482, 722, 760), (492, 720, 758), (510, 718, 756), (530, 716, 754),
          (550, 714, 748), (570, 711, 743)],
}


def read_gray(path):
    with Image.open(path) as image:
        if image.size != (1280, 720):
            raise ValueError(f"需要原分辨率图像 {path}")
        return image.convert("L")


def ridge(image, y, center, radius):
    """沿同一图像行寻找两侧都比线心亮的纹路。上下各 2 px 平均，横向两侧各取 5–8 px。"""
    def intensity(x):
        return sum(image.getpixel((x, y+offset)) for offset in range(-2, 3))/5
    samples = []
    for x in range(center-radius, center+radius+1):
        flanks = [sum(intensity(x+side*i) for i in range(5, 9))/4 for side in (-1, 1)]
        samples.append((min(flanks)-intensity(x), x))
    return max(samples)


def compare(reference, candidate):
    folder = ROOT/"data-import/video-frames/正方形卷口杯本色"
    report = {}
    for frame, rows in SAMPLES.items():
        photo = read_gray(next(folder.glob(f"f{frame:04d}-*.jpg")))
        images = [read_gray(path/"square-natural"/f"f{frame}.png") for path in (reference, candidate)]
        traces = []
        for y, *centers in rows:
            for x in centers:
                contrast, at = ridge(photo, y, x, 6)
                if contrast < 3:
                    continue
                pairs = [ridge(im, y, at, 9) for im in images]
                traces.append(dict(y=y, photo=[at, round(contrast, 2)],
                                   reference=[pairs[0][1], round(pairs[0][0], 2)],
                                   candidate=[pairs[1][1], round(pairs[1][0], 2)]))
        metrics = {}
        for state in ("reference", "candidate"):
            visible = [p for p in traces if p[state][1] >= 3]
            metrics[state] = dict(
                visible=len(visible),
                visibleMedianErrorPx=median(abs(p["photo"][0]-p[state][0])
                                            for p in visible) if visible else None,
                medianGrayError=median(abs(p["photo"][1]-p[state][1]) for p in traces))
        record = dict(samples=traces, metrics=metrics)
        # 正确位置的折缘应能看见，实拍相邻角面较淡的折线也须保留相应光感。
        faint = {49: (497, 17, [548, 570, 590]), 122: (404, 54, [530, 550, 570])}.get(frame)
        if faint:
            x, radius, ys = faint
            record["faintPeakGray"] = {
                name: round(median(ridge(im, y, x, radius)[0] for y in ys), 2)
                for name, im in zip(("photo", "reference", "candidate"), [photo, *images])
            }
        report[frame] = record
    return report


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("reference", type=Path)
    args.add_argument("candidate", type=Path)
    settings = args.parse_args()
    print(json.dumps(compare(settings.reference, settings.candidate), ensure_ascii=False, indent=2))
