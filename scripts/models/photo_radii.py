"""核对 M21 成型杯外圆角。依赖 Python 3、NumPy、Pillow；从仓库根目录运行。"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

SQUARE_PHOTOS = Path("D:/独立站资料/标准拍摄/PET 淋膜正方形卷口杯（方杯）")
RECT_FRAMES = Path("data-import/video-frames/长方形卷口杯本色")
# 手取四条直边的中段点，避免圆角/折痕。坐标以裁图、等比缩至指定尺寸后的左上角为原点。
TOP = {
    "file": "1c2206a871d3793e884bbf95ab765dbd.jpg", "crop": (1040, 755, 2700, 2420),
    "lines": [[(270, 32), (485, 31)], [(746, 265), (749, 485)],
              [(510, 751), (287, 752)], [(28, 487), (30, 263)]],
    "size": (85, 85), "search": (15, 32), "label": "方杯 · 卷口外沿", "source": "工厂 03 顶视",
}
BASE = {
    "file": "ca8368994bc398f8f016fa73f5125654.jpg", "crop": (1030, 1150, 2720, 2840),
    "lines": [[(275, 89), (495, 90)], [(675, 258), (678, 497)],
              [(504, 686), (268, 685)], [(84, 501), (88, 251)]],
    "size": (65, 65), "search": (7, 19), "label": "方杯 · 成型外底", "source": "工厂 04 反置外底",
}
GOLD = (243, 166, 75)
TEAL = (17, 222, 208)
INK = (42, 46, 45)


def tangent(points):
    """以正交最小二乘拟合图像平面中的直线 ax+by+c=0。"""
    points = np.asarray(points, dtype=float)
    center = points.mean(axis=0)
    _, _, vectors = np.linalg.svd(points - center, full_matrices=False)
    normal = np.array([vectors[0, 1], -vectors[0, 0]])
    return np.r_[normal, -normal @ center]


def project(points, homography):
    homogeneous = np.c_[points, np.ones(len(points))] @ homography.T
    return homogeneous[:, :2] / homogeneous[:, 2:]


def bounds(size):
    width, height = size
    return np.array([(0, 0), (width, 0), (width, height), (0, height)])


def register(lines, size):
    """以四条切线的虚交点对应实际外长宽，计算从成型面毫米坐标到图像像素的单应。"""
    rows, right = [], []
    for i, (x, y) in enumerate(bounds(size)):
        point = np.cross(lines[i - 1], lines[i])
        u, v = point[:2] / point[2]
        rows.extend([[x, y, 1, 0, 0, 0, -x*u, -y*u],
                     [0, 0, 0, x, y, 1, -x*v, -y*v]])
        right.extend([u, v])
    return np.append(np.linalg.solve(rows, right), 1).reshape(3, 3)


def bilinear(gray, points):
    ix, iy = points.astype(int).T
    fx, fy = (points - points.astype(int)).T
    return ((1-fx)*(1-fy)*gray[iy, ix] + fx*(1-fy)*gray[iy, ix+1] +
            (1-fx)*fy*gray[iy+1, ix] + fx*fy*gray[iy+1, ix+1])


def square_radii(image, config, shift=0, angles=(23, 68)):
    lines = [tangent(p) for p in config["lines"]]
    for line in lines:
        line[2] -= shift * np.sign(line @ [image.width/2, image.height/2, 1])
    size = config["size"]
    hom = register(lines, size)
    gray = np.asarray(image.convert("L"), dtype=float)
    radii = np.arange(*config["search"], .05)
    centers = radii[7:-7]
    values = []
    for i, (x, y) in enumerate(bounds(size)):
        responses = []
        for angle in np.deg2rad(np.arange(*angles)):
            c, s = np.cos(angle), np.sin(angle)
            # 与两条切线相切的四分之一圆。在从虚角出发的射线上解交点 t。
            t = radii / (c + s + np.sqrt(2*c*s))
            u = x + t*c*(1 if i in (0, 3) else -1)
            v = y + t*s*(1 if i in (0, 1) else -1)
            sample = bilinear(gray, project(np.c_[u, v], hom))
            # 从外向内跨过杯口外沿或进入反置杯底平面时亮度提升。负梯度属于折影或卷边内线。
            responses.append(sample[14:] - sample[:-14])
        score = np.convolve(np.median(responses, axis=0), np.ones(9)/9, mode="same")
        positive = np.flatnonzero(score > 3)
        runs = np.split(positive, np.flatnonzero(np.diff(positive) > 1) + 1)
        first_edge = next((run for run in runs if run.size and score[run].max() > 6), None)
        if first_edge is None:
            raise ValueError("未识别方杯角部的连续轮廓")
        values.append(centers[first_edge[np.argmax(score[first_edge])]])
    return hom, np.array(values)


def rectangular_radii(image, frame, threshold=17, front_shift=0):
    rgb = np.asarray(image, dtype=float)
    mask = rgb[:, :, 0] - rgb[:, :, 2] > threshold
    # 棕色原纸的外剪影与中性背景色分离。用侧边中段拟合，避开两端圆角。
    side_rows = range(158, 212) if frame == 24 else range(160, 265)
    top_cols = range(218, 627) if frame == 24 else range(346, 530)
    left, right = [], []
    for y in side_rows:
        xx = np.flatnonzero(mask[y])
        left.append((xx[0], y))
        right.append((xx[-1], y))
    top = [(x, np.flatnonzero(mask[:, x])[0]) for x in top_cols]
    # 正面卷边与杯壁同色，采用可见外沿中心线。在敏感性复核中向上、向下各移 6 px。
    front = [(230, 290), (630, 292)] if frame == 24 else [(350, 366), (535, 369)]
    front = [(x, y + front_shift) for x, y in front]
    size = (110, 65) if frame == 24 else (65, 110)
    hom = register([tangent(v) for v in (top, right, front, left)], size)
    border = np.array([(x, np.flatnonzero(mask[:, x])[0]) for x in range(mask.shape[1]) if mask[:, x].any()])
    plane = project(border, np.linalg.inv(hom))
    values = []
    for u in (plane[:, 0], size[0] - plane[:, 0]):
        v = plane[:, 1]
        angle = np.degrees(np.arctan2(v, u))
        keep = (u > 0) & (v > 0) & (u < 20) & (v < 20) & (angle >= 23) & (angle <= 67)
        if keep.sum() < 5:
            raise ValueError("长方杯可辨边缘点不足")
        # (u-R)²+(v-R)²=R²。保留比 u、v 均大的根。
        values.append(np.median(u[keep] + v[keep] + np.sqrt(2*u[keep]*v[keep])))
    return hom, np.array(values)


def paths(size, values):
    corners = bounds(size)
    for i, r in enumerate(values):
        dx = 1 if i in (0, 3) else -1
        dy = 1 if i in (0, 1) else -1
        a = np.linspace(0, np.pi/2, 80)
        yield corners[i] + np.c_[dx*r*(1-np.cos(a)), dy*r*(1-np.sin(a))]


def draw_path(draw, points, color, width=2):
    draw.line([tuple(v) for v in points], fill=color, width=width)


def annotate(image, hom, size, values):
    copy = image.copy()
    pen = ImageDraw.Draw(copy)
    quad = project(bounds(size), hom)
    draw_path(pen, np.vstack((quad, quad[0])), GOLD, 2)
    for arc in paths(size, values):
        draw_path(pen, project(arc, hom), TEAL, 3)
    return copy


def rectified(image, hom, size, values):
    width, height = size
    scale = min(292 / width, 228 / height)
    padding = 11
    transform = np.array([[1/scale, 0, -padding/scale], [0, 1/scale, -padding/scale], [0, 0, 1]])
    mapping = hom @ transform
    coeff = (mapping/mapping[2, 2]).ravel()[:8]
    frame = image.transform(
        (round(width*scale+2*padding), round(height*scale+2*padding)), Image.Transform.PERSPECTIVE,
        coeff.tolist(), Image.Resampling.BICUBIC, fillcolor=(224, 224, 218),
    )
    return annotate(frame, np.linalg.inv(transform), size, values)


def font(size):
    for path in ["C:/Windows/Fonts/msyh.ttc", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    raise OSError("生成中文审核图需要微软雅黑或 Noto Sans CJK")


def panel(sheet, position, image, config, hom, values, limits):
    x, y = position
    d = ImageDraw.Draw(sheet)
    d.rounded_rectangle((x, y, x+733, y+355), radius=8, fill="white", outline=(215, 212, 203))
    d.text((x+14, y+9), config["label"], font=font(23), fill=INK)
    width, height = config["size"]
    d.text((x+15, y+45), f'{config["source"]}  ·  同平面外框 {width} × {height} mm', font=font(16), fill=INK)
    # 方杯实拍全图偏灰，仅对证据图作线性拉伸增强可读性。计算在原有像素值上进行。
    base = ImageOps.autocontrast(image, cutoff=.2) if len(values) == 4 else image
    source = annotate(base, hom, config["size"], values)
    source.thumbnail((392, 232), Image.Resampling.LANCZOS)
    sheet.paste(source, (x+15+(392-source.width)//2, y+74+(232-source.height)//2))
    ortho = rectified(base, hom, config["size"], values)
    sheet.paste(ortho, (x+409+(310-ortho.width)//2, y+74+(232-ortho.height)//2))
    d.text((x+15, y+310), "各角 R   " + " / ".join(f"{r:.1f}" for r in values) + " mm", font=font(17), fill=INK)
    d.text((x+410, y+312), f"敏感性范围   {limits[0]:.1f} – {limits[1]:.1f} mm", font=font(15), fill=INK)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--square-dir", type=Path, default=SQUARE_PHOTOS)
    parser.add_argument("--frame-dir", type=Path, default=RECT_FRAMES)
    parser.add_argument("--output", type=Path, default=Path("docs/reviews/M21/radius-check.jpg"))
    args = parser.parse_args()
    sheet = Image.new("RGB", (1514, 902), "#f3f1e9")
    d = ImageDraw.Draw(sheet)
    d.text((18, 8), "M21 / 成型外圆角影像复核", font=font(32), fill=INK)
    d.text((21, 56), "每格左为原视角局部，右为平面透视校正。橙线为四边切线延长的外框，青弧为可观察角部的拟合圆弧。", font=font(18), fill=INK)
    for i, config in enumerate([TOP, BASE]):
        image = Image.open(args.square_dir/config["file"]).convert("RGB").crop(config["crop"])
        image.thumbnail((820, 780), Image.Resampling.LANCZOS)
        hom, values = square_radii(image, config)
        runs = [square_radii(image, config, shift, angular)[1] for shift in (-2, 0, 2)
                for angular in [(20, 65), (23, 68), (25, 71)]]
        limits = np.min(runs), np.max(runs)
        print(config["label"], "corners", values.round(2), "median", round(np.median(values), 3),
              "sensitivity", np.round(limits, 2))
        panel(sheet, (18+747*i, 99), image, config, hom, values, limits)
    rect_values, rect_runs = [], []
    for i, frame in enumerate([24, 192]):
        filename = {24: "f024-0p80s.jpg", 192: "f192-6p40s.jpg"}[frame]
        image = Image.open(args.frame_dir/filename).convert("RGB").crop((210, 72, 1080, 530))
        config = {"size": (110, 65) if frame == 24 else (65, 110),
                  "label": f"长方杯 · 本色 F{frame:03}", "source": f"原转台帧 {frame} / 30 fps"}
        hom, values = rectangular_radii(image, frame)
        runs = [rectangular_radii(image, frame, threshold, shift)[1] for threshold in (10, 17, 25)
                for shift in (-6, 0, 6)]
        rect_values.extend(values)
        rect_runs.extend(runs)
        limits = np.min(runs), np.max(runs)
        print(config["label"], "rear corners", values.round(2), "sensitivity", np.round(limits, 2))
        panel(sheet, (18+747*i, 465), image, config, hom, values, limits)
    print("长方口", "median", round(np.median(rect_values), 3),
          "sensitivity", np.round([np.min(rect_runs), np.max(rect_runs)], 2))
    d.text((22, 833), "方杯以各角中位数汇总。长方杯汇总两个姿态的后沿角；长方外底后侧轮廓被遮挡，无法量值。", font=font(18), fill=INK)
    d.text((22, 862), "范围包含角部差异与图像取点敏感性。无镜头标定、实物半径规或制造公差数据。尺寸单位均为 mm。", font=font(16), fill=INK)
    sheet.save(args.output, quality=91, optimize=True)


if __name__ == "__main__":
    main()
