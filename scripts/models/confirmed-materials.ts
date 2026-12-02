import readWorkbook from "read-excel-file/node";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";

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
  if (!sheet || JSON.stringify(sheet.data[0]) !== JSON.stringify(cells))
    throw Error("工厂表缺列或已改名");
  return sheet.data.slice(1).map((cells, i): FactoryRow => {
    const [
      category,
      name,
      size,
      dimensions,
      material,
      weightCell,
      shape,
      ,
      stock,
      refined,
    ] = cells.map((c) => String(c ?? "").trim());
    if (!name || !english[material!])
      throw Error("请核对材料或产品名，第 " + (i + 2) + " 行");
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
    return {
      row: i + 2,
      category: category!,
      name,
      size: size ?? "",
      dimensions: dimensions ?? "",
      material: { en: english[material!]!, zh: material! },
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
  seoDescription?: Text;
};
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
    used.add(p.title.zh);
    const material = group[0]!.material;
    if (group.some((r) => r.material.zh !== material.zh))
      throw Error("同款含不同材料，请按规格分别处理：" + p.slug);
    const old = p.material;
    p.material = material;
    for (const field of [p.summary, p.seoDescription])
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
