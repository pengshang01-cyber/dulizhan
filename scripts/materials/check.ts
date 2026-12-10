import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadMaterials,
  currentName,
  sizeKey,
  approvedWeight,
  type FactorySpec,
} from "./source.ts";

type Text = { zh?: string; en?: string };
type Size = {
  name: Text;
  diameterMm?: number;
  material?: Text;
  paperWeight?: number | string;
  thickness?: Text;
  colors?: Text[];
};
type Product = {
  slug: string;
  title: Text;
  material: Text;
  gsm?: number | string;
  sizes: Size[];
  colors?: Text[];
  patterns?: Text[];
  styleGallery?: { styles: { name: Text }[] };
};
type Variant = {
  row: number;
  label: Text;
  grammageGsm?: number | string | null;
  thickness?: Text | null;
};
type Catalog = { material: Text; variants: Variant[] };
type Difference = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
export function ranges(nums: number[]) {
  const vals = [...new Set(nums)].sort((a, b) => a - b),
    result: string[] = [];
  for (let i = 0; i < vals.length; i++) {
    const first = vals[i]!;
    let last = first;
    while (vals[i + 1] === last + 1) last = vals[++i]!;
    result.push(first === last ? String(first) : first + "–" + last);
  }
  return result.join("、");
}
const csv = (row: (string | number)[]) =>
  row
    .map(
      (v) =>
        '"' +
        String(v)
          .replace(/^[=+@-]/, "'$&")
          .replaceAll('"', '""') +
        '"',
    )
    .join(",");
const clean = (v: unknown) =>
  String(v ?? "")
    .replace(/\s+/g, "")
    .replaceAll("／", "/")
    .replaceAll("，", ",");
const mat = (v: string) =>
  clean(v)
    .replace("蛋糕纸/防油纸（不带淋膜）", "蛋糕纸/防油纸（两种都有）")
    .replaceAll("防油纸,不带淋膜", "防油纸")
    .replace("硅油纸/防油纸（不带淋膜）", "硅油纸/防油纸（两种都能做）");
const split = (s: string) =>
  s
    .split(/[、，,]/u)
    .map((v) => v.trim())
    .filter(Boolean);
function colour(s: string, row: FactorySpec) {
  let c = clean(s);
  if (row.material === "防油纸" && row.weight === "80") {
    if (c === "深棕色") c = "咖色";
    if (c === "炭灰色") c = "黑色";
  }
  return c.replace(/（外红内金）$/, "").replace(/色$/, "");
}
function differenceOf(source: string[], site: string[], row: FactorySpec) {
  const a = new Set(source.map((s) => colour(s, row))),
    b = new Set(site.map((s) => colour(s, row)));
  return [
    source.filter((v) => !b.has(colour(v, row))),
    site.filter((v) => !a.has(colour(v, row))),
  ];
}
async function loadJson<T>(p: string): Promise<T> {
  return JSON.parse(await readFile(p, "utf8")) as T;
}
export async function audit(root: string, slugFilter?: string) {
  const { book, source } = await loadMaterials(root);
  const diffs: Difference[] = [],
    evidence: string[][] = [],
    tallied = new Set<number>();
  const sourceGroups = Map.groupBy(book.specs, (r) => currentName(r.name));
  let products = 0;
  for (const file of (await readdir(join(root, "src/content/products")))
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const p = await loadJson<Product>(join(root, "src/content/products", file));
    if (slugFilter && p.slug !== slugFilter) continue;
    products++;
    const group = sourceGroups.get(p.title.zh ?? "") ?? [];
    const issue = (
      where: string,
      field: string,
      rows: FactorySpec[],
      expected: string,
      actual: string,
      note = "请工厂核对",
    ) =>
      diffs.push([
        p.title.zh ?? "",
        p.slug,
        where,
        field,
        ranges(rows.map((r) => r.row)) || "—",
        expected || "（空）",
        actual || "（空）",
        note,
      ]);
    if (!group.length) {
      issue(
        "产品",
        "对应关系",
        [],
        "表中未列",
        "网站保留原资料",
        "请补表或确认对应品名",
      );
      continue;
    }
    group.forEach((r) => tallied.add(r.row));
    let catalog: Catalog | undefined;
    try {
      catalog = await loadJson<Catalog>(
        join(root, "data/product-specs/catalog", file),
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const techPath = join(root, "data/product-specs", file);
    type Measured = {
      variants: {
        label: Text;
        body?: {
          material?: { value?: Text };
          grammageGsm?: { value?: number | null };
        };
      }[];
      colors?: { name?: { value?: Text } }[];
    };
    let tech: Measured | undefined;
    try {
      tech = await loadJson<Measured>(techPath);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const first = group[0]!,
      allowed = [...new Set(group.flatMap((r) => split(r.colours)))];
    const palette = [
      ...new Set(
        [...(p.colors ?? []), ...(p.patterns ?? [])]
          .map((x) => x.zh ?? "")
          .filter((x) => x && !/TODO/i.test(x)),
      ),
    ];
    if (!allowed.length && palette.length)
      issue(
        "产品",
        "颜色和花色",
        group,
        "表中未填",
        palette.join("、"),
        "请补表；保留原记录供核对",
      );
    else if (allowed.length) {
      let listed = allowed,
        actual = palette;
      if (
        p.slug === "foil-stamped-molded-baking-cups" &&
        first.colours === "白色杯、彩色杯、印花杯上烫金"
      )
        listed = ["白色杯上烫金", "彩色杯上烫金", "印花杯上烫金"];
      if (
        p.slug === "rose-gold-round-rolled-rim-cups" &&
        first.material === "单面玫瑰金 PET 淋膜纸" &&
        palette.includes("白色外壁") &&
        book.materials.some(
          (m) => m.name === first.material && (m.note ?? "").includes("玫瑰金"),
        )
      )
        actual = palette
          .filter((c) => c !== "白色外壁")
          .map((c) => (c === "玫瑰金内壁" ? "玫瑰金" : c));
      const [missing = [], extra = []] = differenceOf(listed, actual, first);
      if (missing.length || extra.length)
        issue(
          "产品",
          "颜色和花色",
          group,
          allowed.join("、"),
          palette.join("、"),
          [
            missing.length ? "网页少列 " + missing.join("、") : "",
            extra.length ? "网页另列 " + extra.join("、") : "",
          ]
            .filter(Boolean)
            .join("；"),
        );
      if (p.styleGallery) {
        const names = p.styleGallery.styles
          .map((v) => v.name.zh ?? "")
          .filter(Boolean);
        const extra = names.filter(
          (c) => !allowed.some((a) => colour(c, first) === colour(a, first)),
        );
        if (extra.length)
          issue(
            "款式集",
            "款式名称",
            group,
            allowed.join("、"),
            extra.join("、"),
            "名称尚未逐一对应；印花名称须人工核对",
          );
      }
      if (tech?.colors) {
        const names = tech.colors
          .map((c) => c.name?.value?.zh ?? "")
          .filter(Boolean);
        if (
          names.length &&
          differenceOf(allowed, names, first).some((x) => x.length)
        )
          issue(
            "规格数据",
            "颜色",
            group,
            allowed.join("、"),
            names.join("、"),
          );
      }
    }
    const matched = new Set<Size>();
    for (const row of group) {
      const lib = book.materials.find((m) => m.name === row.material);
      const allowedOnRow = split(row.colours);
      const colourRows = book.colours.filter(
        (c) =>
          c.material === row.material &&
          allowedOnRow.some(
            (n) => colour(n, row) === colour(c.name ?? "", row),
          ),
      );
      evidence.push([
        p.slug,
        row.name,
        String(row.row),
        row.size,
        row.dimensions,
        row.material,
        row.weight,
        approvedWeight(row) ? "已确认" : "黄色待核",
        row.colours,
        String(lib?.row ?? ""),
        lib?.printable ?? "",
        lib?.face ?? "",
        lib?.note ?? "",
        ranges(colourRows.map((c) => c.row)),
        row.note,
      ]);
      if (!lib)
        issue(row.size, "材料库对应", [row], row.material, "材料库缺这行");
      const diameter =
        !row.size && /^直径\s*(\d+(?:\.\d+)?)/.exec(row.dimensions);
      const hits = p.sizes.filter((s) =>
        diameter
          ? s.diameterMm === Number(diameter[1])
          : sizeKey(s.name.zh ?? "") === sizeKey(row.size),
      );
      // 旧表个别无规格名的单规格产品，仅匹配唯一的实物；多规格须分别对上。
      const size =
        hits.length === 1
          ? hits[0]
          : !row.size && p.sizes.length === 1
            ? p.sizes[0]
            : undefined;
      if (!size) {
        issue(
          row.size || "未命名规格",
          "规格对应",
          [row],
          row.size,
          "网站未能唯一对应",
        );
        continue;
      }
      matched.add(size);
      const variant = catalog?.variants.find(
        (v) =>
          sizeKey(v.label.zh ?? "") ===
          sizeKey(diameter ? "直径" + diameter[1] : (size.name.zh ?? "")),
      );
      const body = tech?.variants.find(
        (v) => sizeKey(v.label.zh ?? "") === sizeKey(size.name.zh ?? ""),
      )?.body;
      const where = row.size || size.name.zh || row.dimensions || "未命名规格";
      if (
        size.colors?.length &&
        differenceOf(
          allowedOnRow,
          size.colors.map((c) => c.zh ?? ""),
          row,
        ).some((d) => d.length)
      )
        issue(
          where,
          "该规格颜色",
          [row],
          row.colours,
          size.colors.map((c) => c.zh).join("、"),
        );
      const compare = (
        label: string,
        field: string,
        expected: string,
        actual: unknown,
        norm: (v: string) => string = clean,
      ) => {
        if (norm(expected) !== norm(String(actual ?? "")))
          issue(
            where + " · " + label,
            field,
            [row],
            expected,
            String(actual ?? ""),
          );
      };
      compare("产品页", "材料", row.material, p.material?.zh, mat);
      if (size.material)
        compare("该规格", "材料", row.material, size.material.zh, mat);
      if (catalog)
        compare("建模资料", "材料", row.material, catalog.material?.zh, mat);
      if (body)
        compare(
          "公开规格数据",
          "材料",
          row.material,
          body.material?.value?.zh,
          mat,
        );
      if (!approvedWeight(row)) {
        issue(
          where,
          "克重或厚度待核",
          [row],
          row.weight,
          String(size.paperWeight ?? p.gsm ?? size.thickness?.zh ?? ""),
          "原表以黄色标记，未获书面确认",
        );
        continue;
      }
      const thickness = row.weight === "3 丝" || row.weight.startsWith("厚 ");
      if (thickness) {
        const norm = (s: string) =>
          clean(s)
            .replace(/（3丝）/, "")
            .replace(/^3丝$/, "0.03mm")
            .replace(/^厚/, "")
            .replace(/[–—]/g, "-");
        compare("产品页", "厚度", row.weight, size.thickness?.zh, norm);
        if (variant)
          compare("建模资料", "厚度", row.weight, variant.thickness?.zh, norm);
      } else {
        const weight = row.weight === "不写厚度" ? "" : row.weight;
        compare("产品页", "克重", weight, size.paperWeight ?? p.gsm);
        if (p.gsm != null && size.paperWeight != null)
          compare("产品共用", "克重", weight, p.gsm);
        if (variant) compare("建模资料", "克重", weight, variant.grammageGsm);
        if (body)
          compare("公开规格数据", "克重", weight, body.grammageGsm?.value);
      }
    }
    for (const size of p.sizes)
      if (!matched.has(size))
        issue(
          size.name.zh ?? "",
          "规格对应",
          [],
          "未能唯一对应",
          "网站有此规格",
        );
  }
  if (!slugFilter)
    for (const r of book.specs)
      if (!tallied.has(r.row))
        diffs.push([
          r.name,
          "—",
          r.size,
          "网站缺对应产品",
          String(r.row),
          r.material,
          "",
          "请工厂核对",
        ]);
  if (slugFilter) {
    if (!products) throw Error("没有这个网站产品 " + slugFilter);
    console.log(source.file);
    for (const line of evidence) console.log(line.join(" | "));
    const used = new Set(evidence.map((r) => r[5]));
    for (const c of book.colours.filter((c) => used.has(c.material)))
      console.log(
        "颜色花色 " +
          c.row +
          " | " +
          [c.material, c.name, c.scope, c.pantone, c.note]
            .filter(Boolean)
            .join(" | "),
      );
    if (!evidence.length) console.log("表里没有对应行，先记入工厂问题清单。");
    return;
  }
  const out = join(root, "docs/reviews/M52");
  await mkdir(out, { recursive: true });
  async function report(name: string, headers: string[], rows: string[][]) {
    await writeFile(
      join(out, name),
      "\uFEFF" + [csv(headers), ...rows.map(csv)].join("\r\n") + "\r\n",
    );
  }
  await report(
    "网站资料差异.csv",
    [
      "产品",
      "网址名",
      "位置或规格",
      "核对项",
      "产品规格行号",
      "工厂表",
      "网站",
      "处理",
    ],
    diffs,
  );
  await report(
    "逐行依据.csv",
    [
      "网址名",
      "表里品名",
      "产品规格行号",
      "规格",
      "尺寸（mm）",
      "材料",
      "克重或厚度",
      "核实情况",
      "现有颜色花色",
      "材料库行号",
      "能否印刷",
      "印刷面",
      "材料备注",
      "颜色花色中同名行（按克重及用途再选）",
      "本规格备注",
    ],
    evidence,
  );
  console.log(
    source.file,
    book.specs.length +
      " 条规格，" +
      products +
      " 款网站产品，" +
      diffs.length +
      " 条待核记录。",
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 2 && args[0] === "--product"))
    throw Error("用法：npm run materials:check [-- --product 产品网址名]");
  await audit(fileURLToPath(new URL("../../", import.meta.url)), args[1]);
}
