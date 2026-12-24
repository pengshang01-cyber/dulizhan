import readWorkbook from "read-excel-file/node";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";

import written from "../../data-import/factory-answers-2026-12-07.json" with { type: "json" };

import {
  loadMaterials,
  confirmed280,
  currentName,
} from "../materials/source.ts";

const revisedMaterials = new Map(
  written.materials.flatMap(({ products, material }) =>
    products.map((name) => [name, material] as const),
  ),
);

export const retired = new Set([
  "white-scalloped-cupcake-liners",
  "colored-scalloped-cupcake-liners",
  "muffin-rolled-rim-baking-cups",
]);
const english: Record<string, string> = {
  半透明纸: "Translucent paper",
  防油纸: "Greaseproof paper",
  蛋糕纸: "Baking paper",
  "蛋糕纸 / 防油纸（两种都有）": "Baking paper or greaseproof paper",
  铝箔复合纸: "Foil-laminated paper",
  "7 级防油纸": "Grade 7 greaseproof paper",
  彩色防油纸: "Colored greaseproof paper",
  "PET 淋膜纸": "PET-coated paper",
  "双面 PET 淋膜纸": "Double-sided PET-coated paper",
  "单面金 PET 淋膜纸": "Single-sided gold PET-coated paper",
  "双面金 PET 淋膜纸": "Double-sided gold PET-coated paper",
  "单面玫瑰金 PET 淋膜纸": "Single-sided rose-gold PET-coated paper",
  "PE 淋膜口杯纸": "PE-coated cupstock",
  "PET 透明片（塑料）": "Clear PET sheet",
  "硅油纸 / 防油纸（两种都能做）":
    "Silicone-coated parchment or greaseproof paper",
  硅油纸: "Silicone-coated parchment",
  "PE 淋膜口杯纸加外覆膜": "PE-coated cupstock with an outer film",
  口杯纸: "Cupstock",
  "口杯纸加 PET 覆膜": "PET-laminated cupstock",
  进口本色防油纸: "Imported natural greaseproof paper",
  "PE 淋膜纸": "PE-coated paper",
  食品级白卡: "Food-grade white card",
  灰板覆金膜: "Gold-film laminated greyboard",
  瓦楞纸: "Corrugated board",
  金卡纸: "Gold card",
  "竹浆 / 牛皮 PE 淋膜纸": "PE-coated bamboo-pulp or kraft paper",
};
export type Text = { en: string; zh: string };
export type FactoryRow = {
  row: number;
  category: string;
  name: string;
  size: string;
  dimensions: string;
  material: Text;
  stock: string;
  grade: number | string | null;
  thickness: Text | null;
  weightCell: string;
  shape: string;
  refined: boolean;
};
const cells = [
  "分类",
  "产品",
  "规格",
  "尺寸（mm）",
  "材料",
  "克重 g / 厚度",
  "形状",
  "现有颜色 / 花色",
  "状态",
  "已有精修 3D 模型",
];
export async function factoryRows(root: string) {
  const book = await readWorkbook(
    join(root, "data-import/confirmed-materials-2026-12.xlsx"),
  );
  const sheet = book.find((s) => s.sheet === "产品规格");
  const header = sheet?.data[0] ?? [];
  const hasIds = header.at(-1) === "原确认编号";
  if (
    !sheet ||
    JSON.stringify(hasIds ? header.slice(0, -1) : header) !==
      JSON.stringify(cells)
  )
    throw Error("工厂表缺列或已改名");
  const usedIds = new Set<number>();
  const { book: current } = await loadMaterials(root);
  return sheet.data.slice(1).map((cells, i): FactoryRow => {
    const row = hasIds ? Number(cells.at(-1)) : i + 2;
    if (!Number.isSafeInteger(row) || row < 2 || usedIds.has(row))
      throw Error("原确认编号缺失或重复：" + row);
    usedIds.add(row);
    const [
      category,
      name,
      size,
      dimensions,
      previousMaterial,
      previousWeight,
      shape,
      ,
      stock,
      refined,
    ] = cells.map((c) => String(c ?? "").trim());
    let material = previousMaterial;
    if (!name || !english[material!])
      throw Error("请核对材料或产品名，第 " + (i + 2) + " 行");
    let weightCell = previousWeight;
    // 旧表只保留原编号和已发布的值。12 月 21 日工厂单独确认了圆形纸碗的五个规格。
    if (name === "圆形纸碗") {
      const spec = current.specs.find(
        (r) => r.name === name && r.size === size,
      );
      if (spec?.material !== "PE 淋膜纸" || spec.weight !== "280")
        throw Error("请核对工厂表中圆形纸碗的材料和克重：" + size);
      material = spec.material;
      weightCell = spec.weight;
    }
    // 12 月 22 日工厂更正。树叶形金卡垫和其他材料不在这次范围内。
    if (
      material === "食品级白卡" &&
      /^(?:三角形|正方形|长方形|圆形)[金白]卡垫$|^细长条金卡垫$/.test(name)
    )
      weightCell = "650";
    let grade: number | string | null = null,
      thickness: Text | null = null;
    if (weightCell && weightCell !== "不写厚度") {
      if (/^\d+(?:\.\d+)?$/.test(weightCell)) grade = Number(weightCell);
      else if (/^\d+(?:\s*\/\s*\d+)+$/.test(weightCell))
        grade = weightCell
          .split("/")
          .map((v) => v.trim())
          .join(" / ");
      else if (weightCell === "3 丝")
        thickness = { en: "0.03 mm", zh: "0.03 mm（3 丝）" };
      else if (/^厚 [\d\s/–.-]+ mm$/.test(weightCell))
        thickness = { en: weightCell.slice(2), zh: weightCell.slice(2) };
      else throw Error("请核对克重或厚度，第 " + (i + 2) + " 行");
    }
    const approved =
      confirmed280.has(name) &&
      current.specs.find((r) => r.name === name && r.size === size);
    if (
      approved &&
      approved.material === "PE 淋膜纸" &&
      approved.weight === "280"
    )
      grade = 280;
    return {
      row,
      category: category!,
      name: currentName(name),
      size:
        name === written.roseGold.name ? written.roseGold.size : (size ?? ""),
      dimensions:
        name === written.roseGold.name
          ? written.roseGold.dimensions
          : (dimensions ?? ""),
      material: revisedMaterials.get(name) ?? {
        en: english[material!]!,
        zh: material!,
      },
      grade,
      thickness,
      weightCell: weightCell ?? "",
      shape: shape ?? "",
      stock: stock!,
      refined: refined === "有",
    };
  });
}
type Size = {
  name: Text;
  material?: Text;
  paperWeight?: number | string;
  thickness?: Text;
  specification?: Text;
  diameterMm?: number;
};
type Product = {
  slug: string;
  title: Text;
  material: Text;
  gsm?: number | string;
  sizes: Size[];
  summary: Text;
  buyerPoints?: Text[];
  seoDescription?: Text;
};
// 旧表按店铺品名排列。工厂合并这两款以后，按成品尺寸找到包装记录，再按确认表排。
function orderMergedCupSizes(sizes: Size[], rows: FactoryRow[]): Size[] {
  const dimensionKey = (name: string) =>
    name.replace(/^\d+(?:\.\d+)?\s*cm\s*·\s*/i, "").replace(/\s+/g, "");
  const bySize = new Map(sizes.map((s) => [dimensionKey(s.name.zh), s]));
  if (bySize.size !== sizes.length)
    throw Error("合并的杯子有两条相同尺寸，请检查包装和原料纸规格");
  return rows.map((row) => {
    const key = dimensionKey(row.size);
    const size = bySize.get(key);
    if (!size)
      throw Error("找不到原确认编号 " + row.row + " 的尺寸：" + row.size);
    bySize.delete(key);
    // 这些规格名只有数字和国际单位；保留表里的展开纸片直径。
    if (size.name.zh !== row.size) size.name = { en: row.size, zh: row.size };
    return size;
  });
}

export async function applyConfirmed(root: string, planOnly = false) {
  const rows = await factoryRows(root),
    folder = join(root, "src/content/products"),
    groups = Map.groupBy(rows, (r) => r.name);
  const used = new Set<string>();
  for (const file of (await readdir(folder)).filter((f) =>
    f.endsWith(".json"),
  )) {
    const path = join(folder, file),
      p = JSON.parse(await readFile(path, "utf8")) as Product,
      group = groups.get(p.title.zh);
    if (!group) continue;
    if (used.has(p.title.zh) || group.length !== p.sizes.length)
      throw Error("规格数量或中文品名不一致：" + p.slug);
    if (p.slug === "pet-coated-round-cups" || p.slug === "pet-coated-boat-cups")
      p.sizes = orderMergedCupSizes(p.sizes, group);
    used.add(p.title.zh);
    const material = group[0]!.material;
    if (group.some((r) => r.material.zh !== material.zh))
      throw Error("同款含不同材料，请按规格分别处理：" + p.slug);
    const old = p.material;
    p.material = material;
    // 只更新早期用材料名称自动拼出的介绍，保留已审核的中英文文案。
    for (const field of p.buyerPoints?.length
      ? []
      : [p.summary, p.seoDescription])
      if (field) {
        if (old.en && old.en !== material.en) {
          const at = field.en.toLowerCase().indexOf(old.en.toLowerCase());
          if (at >= 0)
            field.en =
              field.en.slice(0, at) +
              material.en.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) +
              field.en.slice(at + old.en.length);
        }
        if (old.zh && old.zh !== material.zh && old.zh !== "TODO_MATERIAL")
          field.zh = field.zh.replace(old.zh, material.zh);
      }
    const common = group.every((r) => r.grade === group[0]!.grade)
      ? group[0]!.grade
      : null;
    if (common === null) delete p.gsm;
    else p.gsm = common;
    for (const [i, s] of p.sizes.entries()) {
      const row = group[i]!;
      if (
        (s.name.zh || "") !== row.size ||
        (!row.size &&
          s.diameterMm &&
          !row.dimensions.includes("直径" + s.diameterMm))
      )
        throw Error("规格顺序不同：" + p.slug + "，第 " + row.row + " 行");
      if (s.material) s.material = material;
      if (
        (common === null || s.paperWeight !== undefined) &&
        row.grade !== null
      )
        s.paperWeight = row.grade;
      else delete s.paperWeight;
      if (row.thickness) s.thickness = row.thickness;
      else delete s.thickness;
      if (s.specification) {
        for (const key of ["en", "zh"] as const)
          s.specification[key] = s.specification[key]
            .replace(/[,，]\s*(?:thickness|厚度)\s*1[–-]12\s*mm/i, "")
            .replace(
              /\s*·\s*(?:paper weight|纸张克重)\s*[\d. /–-]+\s*g\/m²/i,
              "",
            );
      }
    }
    if (!planOnly)
      await writeFile(
        path,
        await format(JSON.stringify(p), {
          ...(await resolveConfig(path)),
          filepath: path,
        }),
      );
  }
  if (used.size !== groups.size) throw Error("工厂表里有产品尚未对应到网页");
  return rows;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const rows = await applyConfirmed(root);
  const output = process.argv[2];
  if (output) await writeFile(output, JSON.stringify(rows));
  console.log(rows.length + " 行资料已对应到产品。");
}
