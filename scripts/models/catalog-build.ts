import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { format } from "prettier";
import { applyConfirmed } from "./confirmed-materials.ts";
import { compressModel } from "../blender/compress.ts";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  work = join(root, "data-import/local/series");
const args = process.argv.slice(2);
const rowsArg = args.find((arg) => /^--rows=\d+(,\d+)*$/.test(arg));
const pleatsOnly = args.includes("--pleats");
if (args.length && !(args.length === 1 && (rowsArg || pleatsOnly)))
  throw Error("请选择 --rows=行号,行号 或 --pleats。");
const rows = rowsArg
  ? new Set(rowsArg.slice("--rows=".length).split(",").map(Number))
  : undefined;
const subset = !!rows || pleatsOnly;
await mkdir(work, { recursive: true });
if (!subset)
  await writeFile(
    join(work, "catalog-rows.json"),
    JSON.stringify(await applyConfirmed(root)),
  );
if (subset) {
  const catalog = join(root, "data/product-specs/catalog");
  const index = await Promise.all(
    (await readdir(catalog))
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map(
        async (file) =>
          JSON.parse(await readFile(join(catalog, file), "utf8")) as {
            variants: {
              row: number;
              pleatPlan?: object;
              photoModel?: object;
            }[];
          },
      ),
  );
  const covered = new Set(
    index.flatMap((p) =>
      p.variants.filter((v) => v.pleatPlan || v.photoModel).map((v) => v.row),
    ),
  );
  if (!covered.size || (rows && [...rows].some((row) => !covered.has(row))))
    throw Error("请先按本轮褶数生成所选规格的数据，再生成模型。");
  await writeFile(join(work, "m31-index.json"), JSON.stringify(index));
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
    pleatPlan?: { group: string };
    photoModel?: object;
  }[];
}[];
let count = 0,
  bytes = 0;
for (const p of records) {
  if (!subset)
    for (const path of [
      join(root, "data/product-specs/catalog", p.slug + ".json"),
      join(root, "data/product-specs", p.slug + ".json"),
    ]) {
      if (existsSync(path))
        await writeFile(
          path,
          await format(await readFile(path, "utf8"), { filepath: path }),
        );
    }
  for (const v of p.variants) {
    if (
      (rows && !rows.has(v.row)) ||
      (pleatsOnly && !v.pleatPlan) ||
      !v.url.startsWith("/models/catalog/")
    )
      continue;
    const out = join(root, "public", v.url),
      raw = await readFile(join(work, "raw-models", p.slug, v.id + ".glb"));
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
