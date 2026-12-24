import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { loadMaterials, currentName, sizeKey } from "../materials/source.ts";
import { compressModel } from "../blender/compress.ts";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  work = join(root, "data-import/local/series");
const args = process.argv.slice(2);
const rowsArg = args.find((arg) => /^--rows=\d+(,\d+)*$/.test(arg));
const pleatsOnly = args.includes("--pleats");
const checkSource = args.includes("--check-source");
if (
  args.length &&
  !(args.length === 1 && (rowsArg || pleatsOnly || checkSource))
)
  throw Error("请选择 --rows=行号,行号 、--pleats 或 --check-source。");
const rows = rowsArg
  ? new Set(rowsArg.slice("--rows=".length).split(",").map(Number))
  : undefined;

await mkdir(work, { recursive: true });
// Always start with the reviewed geometry. Generating models must not reimport or publish old product descriptions.
const { book, source } = await loadMaterials(root);
{
  const dir = join(root, "data/product-specs/catalog");
  type Record = {
    slug: string;
    product: { zh: string };
    variants: {
      row: number;
      label: { zh: string };
      pleatPlan?: object;
      photoModel?: object;
    }[];
  };
  const index = await Promise.all(
    (await readdir(dir))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map(
        async (f) => JSON.parse(await readFile(join(dir, f), "utf8")) as Record,
      ),
  );
  const evidence = [];
  for (const product of index) {
    const group = book.specs.filter(
      (r) =>
        currentName(r.name) === product.product.zh ||
        currentName(r.name) === currentName(product.product.zh),
    );
    for (const v of product.variants) {
      if ((rows && !rows.has(v.row)) || (pleatsOnly && !v.pleatPlan)) continue;
      const hits = group.filter(
        (r) => sizeKey(r.size || r.dimensions) === sizeKey(v.label.zh),
      );
      const r =
        hits.length === 1
          ? hits[0]
          : (hits.find((r) => r.row === v.row) ??
            group.find(
              (r) =>
                r.row === v.row &&
                (!r.size ||
                  (/展开/.test(v.label.zh) &&
                    r.size === v.label.zh.replace(" 展开规格", ""))),
            ));
      const material = book.materials.find((m) => m.name === r?.material);
      if (!r || !material)
        throw Error(
          "请先核对产品和材料，再做模型：" +
            product.product.zh +
            " " +
            v.label.zh,
        );
      const palette = book.colours.filter((c) => c.material === r.material);
      evidence.push({
        product: product.slug,
        variant: v.label.zh,
        source: source.file,
        spec: r,
        material,
        palette,
      });
    }
  }
  await writeFile(
    join(work, "model-material-evidence.json"),
    JSON.stringify(evidence, null, 2),
  );
  const covered = new Set(
    index.flatMap((p) =>
      p.variants.filter((v) => !pleatsOnly || v.pleatPlan).map((v) => v.row),
    ),
  );
  if (!covered.size || (rows && [...rows].some((row) => !covered.has(row))))
    throw Error("请先按本轮褶数生成所选规格的数据，再生成模型。");
  await writeFile(join(work, "m31-index.json"), JSON.stringify(index));
}
if (checkSource) {
  console.log("建模用的产品行和材料已逐条核对。");
  process.exit(0);
}
let exe = process.env.BLENDER_PATH;
if (!exe && process.platform === "win32") {
  const dir = join(
    process.env.ProgramFiles ?? "C:/Program Files",
    "Blender Foundation",
  );
  if (existsSync(dir))
    for (const version of (await readdir(dir)).sort((a, b) =>
      b.localeCompare(a, "en", { numeric: true }),
    )) {
      const file = join(dir, version, "blender.exe");
      if (existsSync(file)) {
        exe = file;
        break;
      }
    }
}
const run = spawnSync(
  exe ?? "blender",
  [
    "--background",
    "--factory-startup",
    "--disable-autoexec",
    "--threads",
    "2",
    "--python-exit-code",
    "1",
    "--python",
    join(root, "scripts/blender/catalog_models.py"),
  ],
  {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      BLENDER_USER_RESOURCES: join(work, "blender-settings"),
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONUTF8: "1",
      M311_SELECTED_ROWS: rows ? [...rows].join(",") : "",
      M311_PLEATS_ONLY: pleatsOnly ? "1" : "",
    },
  },
);
if (run.error || run.status !== 0)
  throw Error("后台生成模型失败，请检查 BLENDER_PATH。", { cause: run.error });
const records = JSON.parse(
  await readFile(join(work, "m31-index.json"), "utf8"),
) as {
  slug: string;
  variants: {
    row: number;
    id: string;
    url: string;
    factoryModelApprovedOn?: string;
    pleatPlan?: { group: string };
    photoModel?: object;
  }[];
}[];
let count = 0,
  bytes = 0;
for (const p of records) {
  for (const v of p.variants) {
    if (
      (rows && !rows.has(v.row)) ||
      (pleatsOnly && !v.pleatPlan) ||
      !v.url.startsWith("/models/catalog/")
    )
      continue;
    const out = join(root, "public", v.url);
    // Keep the exact sample accepted by the factory across bulk rebuilds.
    if (v.factoryModelApprovedOn) {
      if (!existsSync(out)) throw Error("缺少工厂确认的模型：" + v.url);
      continue;
    }
    const raw = await readFile(join(work, "raw-models", p.slug, v.id + ".glb"));
    const data = await compressModel(raw);
    const limit = v.photoModel
      ? 1000000
      : v.pleatPlan
        ? v.pleatPlan.group === "liner"
          ? 1500000
          : 1000000
        : 400000;
    if (data.length > limit)
      throw Error(`模型超过 ${limit / 1000} KB：${p.slug}/${v.id}`);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, data);
    count++;
    bytes += data.length;
  }
}
console.log("新增模型", count, "合计字节", bytes);
