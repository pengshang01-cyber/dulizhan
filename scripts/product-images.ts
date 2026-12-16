import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

type Photo = string | { image: string };
type Product = {
  draft?: boolean;
  images: Photo[];
  styleGallery?: { styles?: Photo[] } | null;
};

// 只认可人工看过的文件和内容。改名、覆盖同名文件都需要重新核对。
export function checkProductImages(root: string) {
  const approved = new Map<string, string>();
  const list = readFileSync(
    join(root, "data-import/product-display.sha256"),
    "utf8",
  );
  for (const line of list.split(/\r?\n/)) {
    if (!line) continue;
    const entry = /^([a-f0-9]{64})  (src\/assets\/images\/products\/.+)$/.exec(
      line,
    );
    if (!entry || approved.has(entry[2]))
      throw new Error("产品图核对清单格式错误或路径重复：" + line);
    approved.set(entry[2], entry[1]);
  }
  const directory = join(root, "src/content/products");
  const verified = new Set<string>();
  const errors: string[] = [];
  for (const file of readdirSync(directory).filter((name) =>
    name.endsWith(".json"),
  )) {
    const product: Product = JSON.parse(
      readFileSync(join(directory, file), "utf8"),
    );
    if (product.draft) continue;
    function check(photo: Photo, position: string) {
      const src = typeof photo === "string" ? photo : photo.image;
      const path = relative(root, resolve(directory, src)).replaceAll(
        "\\",
        "/",
      );
      if (verified.has(path)) return;
      const expected = approved.get(path);
      if (
        !expected ||
        createHash("sha256")
          .update(readFileSync(join(root, path)))
          .digest("hex") !== expected
      ) {
        errors.push(
          `${file} · ${position} · ${path}（${expected ? "图片已被替换" : "未核准展示"}）`,
        );
        return;
      }
      verified.add(path);
    }
    product.images.forEach((photo, index) => {
      // 与详情页一致，历史留档的占位辅图不会渲染。
      const name = basename(typeof photo === "string" ? photo : photo.image);
      if (index && /-placeholder\.png$/i.test(name)) return;
      check(photo, index ? `图库第 ${index + 1} 张` : "主图");
    });
    product.styleGallery?.styles?.forEach((photo, i) =>
      check(photo, `款式集第 ${i + 1} 张`),
    );
  }
  if (errors.length)
    throw new Error(
      "产品页只能使用已核对的处理图。请先按 docs/CMS.md 复核，禁止使用原片。\n" +
        errors.join("\n"),
    );
  return verified.size;
}
