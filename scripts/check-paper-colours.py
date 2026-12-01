"""核对浏览器截图的杯壁和平纸片。用法见 docs/reviews/M20.1.md。"""

import argparse
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont, ImageStat

sys.path.insert(0, str(Path(__file__).resolve().parent / "blender"))
from m21_color_check import de00, lab


# 坐标是各画布宽、高的比例。固定后对三个杯型、两张纸使用同一组位置。
WINDOWS = {
    "front": [(0.38, 0.53), (0.50, 0.56), (0.62, 0.54)],
    "working": [(0.38, 0.63), (0.50, 0.65), (0.62, 0.63)],
    "flat": [(0.50, 0.50)],
}


def read_windows(image, points):
    centres = [(round(x * (image.width - 1)), round(y * (image.height - 1))) for x, y in points]
    colours = [tuple(map(int, ImageStat.Stat(image.crop((x-6, y-6, x+7, y+7))).median)) for x, y in centres]
    return centres, colours


def ink_comparison(samples, directory):
    names = ["白色原纸", "本色原纸 · 白墨关", "本色原纸 · 白墨开"]
    products = ["5039 圆杯", "方杯"]
    try:
        face = ImageFont.truetype("msyh.ttc", 24)
        caption = ImageFont.truetype("msyh.ttc", 17)
    except OSError:
        face = ImageFont.load_default(size=24)
        caption = ImageFont.load_default(size=17)
        names = ["White paper", "Kraft | No white ink", "Kraft | White underlay"]
        products = ["5039 round cup", "Square cup"]
    board = Image.new("RGB", (990, 726), "#faf7f1")
    pen = ImageDraw.Draw(board)
    for i, name in enumerate(names):
        pen.text((165+i*330, 13), name, fill="#30271f", font=face, anchor="mt")
    for row, product in enumerate(["round", "square"]):
        y = 62+row*330
        for col, state in enumerate(["white-colour", "natural-off", "natural-on"]):
            x = col*330+6
            prefix = samples / f"{product}-{state}"
            cup = Image.open(f"{prefix}-ink.png").convert("RGB")
            w, h = cup.size
            cup = cup.crop((int(.05*w), int(.20*h), int(.95*w), int(.82*h)))
            cup.thumbnail((318, 218))
            board.paste(cup, (x+(318-cup.width)//2, y))
            flat = Image.open(f"{prefix}-art.png").convert("RGB")
            size = flat.width
            # 两款的单标都放前壁中央。裁下原截图的纸面局部，保留真实墨色和分区线。
            centre = .5 - (45.07/153 if product == "round" else 49/171)
            flat = flat.crop((round(size*.36), round(size*(centre-.09)),
                              round(size*.64), round(size*(centre+.09))))
            flat.thumbnail((120, 70))
            board.paste(flat, (x+318-flat.width, y+225))
            pen.text((x+10, y+245), products[row], font=caption, fill="#50453b")
    board.save(directory / "ink-comparison.jpg", quality=95)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("samples", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    font = ImageFont.load_default(size=19)
    board = Image.new("RGB", (1040, 6*167 + 63), "white")
    draw = ImageDraw.Draw(board)
    draw.text((16, 16), "Paper proof | front, working view and flat sheet | 13 x 13 px medians, CIEDE2000", fill="#30271f", font=font)
    worst = 0
    row = 0
    for product in ("round", "square", "rectangle"):
        for paper in ("natural", "white"):
            colours = {}
            y = 59 + row*167
            for i, (pose, points) in enumerate(WINDOWS.items()):
                img = Image.open(args.samples / f"{product}-{paper}-{pose}.png").convert("RGB")
                centres, colours[pose] = read_windows(img, points)
                pen = ImageDraw.Draw(img)
                for x, py in centres:
                    pen.rectangle((x-7, py-7, x+7, py+7), outline="#231e1b", width=2)
                    pen.rectangle((x-9, py-9, x+9, py+9), outline="white", width=1)
                img.thumbnail((158, 158))
                board.paste(img, (10 + i*165, y))
            flat = colours["flat"][0]
            errors = [de00(lab(rgb), lab(flat)) for pose in ("front", "working") for rgb in colours[pose]]
            worst = max(worst, *errors)
            print(f"{product} {paper}: flat {flat}; front {colours['front']}; working {colours['working']}; " +
                  "DE00 " + ", ".join(f"{v:.2f}" for v in errors))
            draw.text((518, y+12), f"{product.capitalize()} | {paper}", fill="#30271f", font=font)
            for i, (name, rgb) in enumerate([("Front", colours["front"][1]), ("Working", colours["working"][1]), ("Sheet", flat)]):
                x = 519 + i*165
                draw.rectangle((x, y+46, x+24, y+70), fill=rgb, outline="#75685a")
                draw.text((x+33, y+47), name, font=font, fill="#30271f")
                draw.text((x, y+79), ", ".join(map(str, rgb)), font=font, fill="#50453b")
            draw.text((518, y+118), f"Six windows | max DE00 {max(errors):.2f}", fill="#30271f", font=font)
            row += 1
    board.save(args.output / "paper-colour-check.jpg", quality=93)
    if worst > 5:
        raise SystemExit(f"有色块超出要求，最大色差 {worst:.2f}")
    ink_comparison(args.samples, args.output)


if __name__ == "__main__":
    main()
