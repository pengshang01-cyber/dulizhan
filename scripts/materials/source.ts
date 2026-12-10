import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, stat, mkdir, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import readWorkbook from "read-excel-file/node";
import { unzipSync, strFromU8 } from "fflate";
import { parseFragment } from "parse5";

const factoryPath = String.raw`D:\独立站资料\材料与产品关联表.xlsx`;
type Source = {
  file: string;
  sourceName: string;
  sourceModified: string;
  sha256: string;
};
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
type XmlNode = {
  nodeName: string;
  attrs?: { name: string; value: string }[];
  childNodes?: XmlNode[];
};
function nodes(node: XmlNode, tag: string): XmlNode[] {
  return (node.childNodes ?? []).flatMap((child) =>
    child.nodeName === tag ? [child] : nodes(child, tag),
  );
}
function attr(node: XmlNode, name: string) {
  return node.attrs?.find((a) => a.name === name)?.value;
}
// 黄色克重沿用工厂的批注。2026-12-10 书面确认的四款 280 克单列在检查里。
function yellowCells(bytes: Uint8Array, tab: string) {
  const archive = unzipSync(bytes, {
    filter: (e) =>
      /^xl\/(worksheets\/sheet\d+\.xml|styles\.xml|workbook\.xml|_rels\/workbook\.xml\.rels)$/.test(
        e.name,
      ),
  });
  const xml = (file: string) => {
    const part = archive[file];
    if (!part) throw Error("表格缺少 " + file);
    return parseFragment(strFromU8(part));
  };
  const book = xml("xl/workbook.xml");
  const entry = nodes(book, "sheet").find((s) => attr(s, "name") === tab);
  const rel = nodes(xml("xl/_rels/workbook.xml.rels"), "relationship").find(
    (r) => entry && attr(r, "id") === attr(entry, "r:id"),
  );
  if (!rel) throw Error("找不到工作表 " + tab);
  const target = attr(rel, "target")!;
  const roots = xml(target.startsWith("/") ? target.slice(1) : "xl/" + target);
  const styles = xml("xl/styles.xml");
  const fills = nodes(styles, "fill").map((f) => nodes(f, "fgcolor")[0]);
  const xfs = nodes(nodes(styles, "cellxfs")[0]!, "xf");
  const yellow = new Set(
    xfs.flatMap((x, i) => {
      const fg = fills[Number(attr(x, "fillid"))];
      if (!fg) return [];
      return /^(FFF4CC|FFFF00|FFF2CC)$/i.test(
        (attr(fg, "rgb") || "").slice(-6),
      ) || attr(fg, "indexed") === "13"
        ? [String(i)]
        : [];
    }),
  );
  return new Set(
    nodes(roots, "c")
      .filter((cell) => yellow.has(attr(cell, "s") ?? ""))
      .map((cell) => attr(cell, "r")),
  );
}

export async function readMaterialBook(bytes: Buffer) {
  const sheets = await readWorkbook(bytes);
  function rows(tab: string, fields: string[]) {
    const sheet = sheets.find((s) => s.sheet === tab);
    if (!sheet) throw Error("缺少工厂工作表 " + tab);
    const header = sheet.data[0]?.map((c) => String(c ?? "").trim()) ?? [];
    const indices = fields.map((field) => {
      const col = header.findIndex(
        (h) =>
          h === field || (field === "克重 g / 厚度" && h.startsWith(field)),
      );
      if (col < 0) throw Error(tab + "缺少列 " + field);
      return col;
    });
    return {
      indices,
      rows: sheet.data
        .slice(1)
        .map((r, i) => ({
          row: i + 2,
          values: indices.map((col) => String(r[col] ?? "").trim()),
        }))
        .filter((r) => r.values.some(Boolean)),
    };
  }
  const spec = rows("产品规格", [
    "分类",
    "产品",
    "规格",
    "尺寸（mm）",
    "材料",
    "克重 g / 厚度",
    "现有颜色 / 花色",
    "备注",
    "形状",
    "状态",
    "已有 3D 模型",
  ]);
  const lib = rows("材料库", [
    "材料",
    "已确认的克重 / 厚度",
    "能否印刷",
    "印刷方式 / 印刷面",
    "备注",
  ]);
  const palette = rows("颜色花色", [
    "材料",
    "颜色 / 花色",
    "分组（克重 · 用在哪些产品）",
    "Pantone 色号（U 卡，印在纸面的颜色）",
    "备注",
  ]);
  if (!spec.rows.length || !lib.rows.length || !palette.rows.length)
    throw Error("工厂表缺少资料行");
  const pending = yellowCells(bytes, "产品规格");
  // Excel 列号可超过 Z。
  function column(n: number): string {
    return n > 26
      ? column(Math.floor((n - 1) / 26)) +
          String.fromCharCode(65 + ((n - 1) % 26))
      : String.fromCharCode(64 + n);
  }
  return {
    specs: spec.rows.map(
      ({
        row,
        values: [
          category,
          name,
          size,
          dimensions,
          material,
          weight,
          colours,
          note,
          shape,
          status,
          existing,
        ],
      }) => ({
        row,
        category: category!,
        name: name!,
        size: size!,
        dimensions: dimensions!,
        material: material!,
        weight: weight!,
        colours: colours!,
        note: note!,
        shape: shape!,
        status: status!,
        existing: existing!,
        yellow: pending.has(column(spec.indices[5]! + 1) + row),
      }),
    ),
    materials: lib.rows.map(
      ({ row, values: [name, weight, printable, face, note] }) => ({
        row,
        name,
        weight,
        printable,
        face,
        note,
      }),
    ),
    colours: palette.rows.map(
      ({ row, values: [material, name, scope, pantone, note] }) => ({
        row,
        material,
        name,
        scope,
        pantone,
        note,
      }),
    ),
  };
}

async function atomicWrite(path: string, data: string | Uint8Array) {
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(tmp, data, { flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}
export async function loadMaterials(root: string, explicitPath?: string) {
  const override = explicitPath ?? process.env.FACTORY_MATERIALS_PATH;
  const sourcePath =
    override ?? (process.platform === "win32" ? factoryPath : "");
  const dir = join(root, "data-import"),
    configPath = join(dir, "materials-source.json");
  const config = JSON.parse(await readFile(configPath, "utf8")) as Source;
  let sourceInfo;
  if (sourcePath) {
    try {
      sourceInfo = await stat(sourcePath);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" || override) throw e;
    }
  }
  if (sourceInfo) {
    const bytes = await readFile(sourcePath),
      sha256 = digest(bytes),
      sourceModified = sourceInfo.mtime.toISOString();
    if (config.sha256 !== sha256 || config.sourceModified !== sourceModified) {
      const book = await readMaterialBook(bytes);
      const date = new Date(sourceInfo.mtimeMs + 8 * 3600000)
        .toISOString()
        .slice(0, 10);
      if (sourceInfo.mtimeMs < Date.parse(config.sourceModified))
        throw Error("工厂文件比仓库副本旧，请核对版本。");
      let file = "factory-materials-" + date + ".xlsx";
      try {
        if (digest(await readFile(join(dir, file))) !== sha256)
          file =
            "factory-materials-" + date + "-" + sha256.slice(0, 12) + ".xlsx";
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      const source = {
        file,
        sourceName: basename(sourcePath),
        sourceModified,
        sha256,
      };
      await mkdir(dir, { recursive: true });
      await atomicWrite(join(dir, file), bytes);
      await atomicWrite(configPath, JSON.stringify(source, null, 2) + "\n");
      return { source, book };
    }
  }
  if (
    !/^factory-materials-\d{4}-\d{2}-\d{2}(?:-[a-f0-9]{12})?\.xlsx$/.test(
      config.file,
    )
  )
    throw Error("副本文件名有误");
  const bytes = await readFile(join(dir, config.file));
  if (digest(bytes) !== config.sha256)
    throw Error("材料表副本与登记不符，请用工厂原表重新导入。");
  return { source: config, book: await readMaterialBook(bytes) };
}
export type FactorySpec = Awaited<
  ReturnType<typeof readMaterialBook>
>["specs"][number];
export const confirmed280 = new Set([
  "八角纸碗",
  "烧烤纸盘",
  "船形纸盒",
  "纸质戚风蛋糕模",
]);
export const approvedWeight = (r: FactorySpec) =>
  !r.yellow ||
  (confirmed280.has(r.name) &&
    r.material === "PE 淋膜纸" &&
    r.weight === "280");
const currentNames: Record<string, string> = {
  圆形淋膜纸杯: "PET 淋膜圆形纸杯",
  船型淋膜纸杯: "PET 淋膜船型纸杯",
  纸质甜品杯: "纸质甜品杯（泡芙杯）",
};
export const currentName = (name: string) => currentNames[name] ?? name;
export function sizeKey(s: string) {
  return s
    .replace(/^\d+(?:\.\d+)?\s*cm\s*·\s*/i, "")
    .replace(/[\s×xX]/g, (c) => (c.trim() ? "×" : ""))
    .toLowerCase();
}
