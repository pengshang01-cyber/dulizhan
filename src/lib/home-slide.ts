import { getImage } from "astro:assets";
import type { ImageMetadata } from "astro";

// 手机首图提前请求，候选宽度和轮播使用同一组，避免重复下载。
export function mobileSlide(src: ImageMetadata) {
  const width = Math.min(src.width, 760);
  return getImage({
    src,
    width,
    widths: [384, 540, width].filter((n) => n <= width),
    format: "webp",
    quality: 68,
  });
}
