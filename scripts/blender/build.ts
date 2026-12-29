import { spawnSync } from "node:child_process";
import {
  mkdir,
  readFile,
  readdir,
  writeFile,
  mkdtemp,
  rm,
  rename,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseProductTechnicalSpec } from "../../src/lib/product-technical-schema.ts";
import { compressModel } from "./compress.ts";
import { loadMaterials, currentName } from "../materials/source.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const work = join(root, ".astro", "model-studio-blender");
const input = join(root, "data", "product-specs");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
if (only && !/^[a-z0-9-]+$/.test(only)) throw new Error("产品标识无效");
function hasSeparateLid(doc: {
  scene: number;
  scenes: { nodes: number[] }[];
  nodes: { name?: string; mesh?: number; children?: number[] }[];
  meshes: { primitives: unknown[] }[];
}) {
  const roots = doc.scenes[doc.scene]?.nodes ?? [];
  function hasMesh(i: number): boolean {
    const node = doc.nodes[i];
    return (
      (node.mesh !== undefined &&
        doc.meshes[node.mesh].primitives.length > 0) ||
      (node.children ?? []).some(hasMesh)
    );
  }
  return roots.some((i) => doc.nodes[i].name === "Lid" && hasMesh(i));
}

async function blenderExecutable() {
  if (process.env.BLENDER_PATH) return process.env.BLENDER_PATH;
  if (process.platform === "win32") {
    const dir = join(
      process.env.ProgramFiles ?? "C:/Program Files",
      "Blender Foundation",
    );
    if (existsSync(dir)) {
      const versions = (await readdir(dir)).sort((a, b) =>
        b.localeCompare(a, "en", { numeric: true }),
      );
      for (const version of versions) {
        const file = join(dir, version, "blender.exe");
        if (/^Blender [\d.]+$/.test(version) && existsSync(file)) return file;
      }
    }
  }
  return "blender";
}
await mkdir(work, { recursive: true });
const config = join(work, "settings");
await mkdir(config, { recursive: true });
const { book, source } = await loadMaterials(root);
const basis = [];
for (const name of (await readdir(input)).filter(
  (p) =>
    p.endsWith(".json") &&
    p !== "schema.json" &&
    (!only || p === only + ".json"),
)) {
  const product = JSON.parse(
    await readFile(join(root, "src/content/products", name), "utf8"),
  ) as { title: { zh: string } };
  const rows = book.specs.filter(
    (r) => currentName(r.name) === product.title.zh,
  );
  if (!rows.length) throw Error("请先在材料表找到 " + product.title.zh);
  for (const spec of rows) {
    const material = book.materials.find((m) => m.name === spec.material);
    if (!material) throw Error("材料库缺少 " + spec.material);
    basis.push({
      product: name,
      source: source.file,
      spec,
      material,
      colours: book.colours.filter((c) => c.material === spec.material),
    });
  }
}
await writeFile(
  join(work, "material-evidence.json"),
  JSON.stringify(basis, null, 2),
);
const executable = await blenderExecutable();
const env = {
  ...process.env,
  PYTHONHASHSEED: "0",
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONUTF8: "1",
  BLENDER_USER_RESOURCES: config,
};
const modelScript = join(root, "scripts", "blender", "model.py");
const stage = await mkdtemp(join(work, "bake-"));
try {
  // Adjacent UV islands share bake padding. A single bake worker gives those edge pixels a stable order.
  const args = [
    "--background",
    "--factory-startup",
    "--disable-autoexec",
    "--threads",
    "1",
    "--python-exit-code",
    "1",
    "--python",
    modelScript,
    "--",
    "--specs",
    input,
    "--output",
    stage,
    ...(only ? ["--only", only] : []),
  ];
  console.log("Blender:", executable);
  const run = spawnSync(executable, args, {
    cwd: root,
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (run.error || run.status !== 0)
    throw new Error("Blender 后台建模失败，请检查 BLENDER_PATH 和构建日志。", {
      cause: run.error,
    });
  const verified: { from: string; to: string }[] = [];
  for (const name of (await readdir(input)).sort()) {
    if (name === "schema.json" || !name.endsWith(".json")) continue;
    if (only && name !== only + ".json") continue;
    const spec = parseProductTechnicalSpec(
      JSON.parse(await readFile(join(input, name), "utf8")),
    );
    if (!spec.modelAppearance) continue;
    // M61 工厂逐款看过的文件必须保留。定制器模型在独立目录，不经过 catalog-build。
    const record = join(input, "catalog", name);
    const reviewed: { url: string; factoryModelApprovedOn?: string }[] =
      existsSync(record)
        ? JSON.parse(await readFile(record, "utf8")).variants
        : [];
    for (const v of spec.variants) {
      const output = join(spec.slug, v.id + ".glb"),
        from = join(stage, output);
      const url = `/models/${spec.slug}/${v.id}.glb`;
      if (reviewed.some((m) => m.url === url && m.factoryModelApprovedOn)) {
        if (!existsSync(join(root, "public", "models", output)))
          throw new Error("缺少工厂确认的模型：" + url);
        console.log("保留确认稿", url);
        continue;
      }
      const bytes = await compressModel(await readFile(from));
      if (
        bytes.toString("ascii", 0, 4) !== "glTF" ||
        bytes.readUInt32LE(8) !== bytes.length
      )
        throw new Error("GLB 格式或体积不符合要求：" + output);
      const gltf = JSON.parse(
        bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
      );
      if (bytes.length > (hasSeparateLid(gltf) ? 4_000_000 : 3_000_000))
        throw new Error("GLB 体积不符合要求：" + output);
      if (
        !gltf.extensionsRequired?.includes("EXT_meshopt_compression") ||
        !gltf.materials.some(
          (m: { normalTexture?: { texCoord: number } }) =>
            m.normalTexture?.texCoord === 1,
        )
      )
        throw new Error("缺少压缩网格或独立法线 UV：" + output);
      verified.push({ from, to: resolve(root, "public", "models", output) });
      await writeFile(from, bytes);
      console.log(output, bytes.length + " B");
    }
  }
  for (const { from, to } of verified) {
    await mkdir(dirname(to), { recursive: true });
    await rename(from, to);
  }
} finally {
  await rm(stage, { recursive: true, force: true });
}
