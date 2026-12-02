import {
  access,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { unzipSync, zipSync } from "fflate";
import readWorkbook, { type Row } from "read-excel-file/node";
import sharp from "sharp";
import {
  columnLetter,
  replaceStatuses,
  sheetParts,
} from "./shooting-workbook.ts";

const factory = "D:/独立站资料";
const videos = ["10-平视", "10-斜俯视"];
const photos = /\.(jpg|jpeg|png|webp|tiff?|heic|heif|avif)$/i;
const movies = /\.(mp4|mov|m4v|avi|mkv)$/i;

async function entries(folder: string, kind: "files" | "folders") {
  try {
    return (await readdir(folder, { withFileTypes: true }))
      .filter((f) => (kind === "files" ? f.isFile() : f.isDirectory()))
      .map((f) => f.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function photoWarnings(file: string) {
  const name = basename(file);
  try {
    const pic = sharp(file, { failOn: "error" }),
      meta = await pic.metadata();
    const short = Math.min(meta.width, meta.height),
      issues: string[] = [];
    if (short < 2000) issues.push(name + " 短边 " + short + " 像素");
    const { data, info } = await pic
      .rotate()
      .resize({
        width: 768,
        height: 768,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "white" })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Sample local edges across the subject. Blank studio background and a
    // single dust speck should not decide whether the whole image is sharp.
    const w = info.width,
      h = info.height,
      scores: number[] = [];
    for (let y = 1; y + 32 < h - 1; y += 32)
      for (let x = 1; x + 32 < w - 1; x += 32) {
        let edge = 0,
          sharpness = 0;
        for (let yy = y; yy < y + 32; yy++)
          for (let xx = x; xx < x + 32; xx++) {
            const i = yy * w + xx,
              dx = data[i + 1] - data[i - 1],
              dy = data[i + w] - data[i - w];
            edge += dx * dx + dy * dy;
            const lap =
              4 * data[i] -
              data[i - 1] -
              data[i + 1] -
              data[i - w] -
              data[i + w];
            sharpness += lap * lap;
          }
        if (edge / 1024 > 12) scores.push(sharpness / edge);
      }
    scores.sort((a, b) => a - b);
    if (!scores.length || scores[Math.floor(scores.length * 0.8)] < 0.055)
      issues.push(name + " 疑似模糊，请看原片");
    return issues;
  } catch {
    return [name + " 不能读取，请检查原文件或用相册打开"];
  }
}

const splitList = (s: string) =>
  s
    .split(/[；;、，,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
function colorGroups(text: string, size: string) {
  const global = new Map<string, string[]>(),
    own = new Map<string, string[]>();
  let unknown = false;
  for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
    const m =
      /^(?:(.*?)\s*[｜|]\s*)?(全套|只拍斜俯视\s*\+\s*转台)\s*[：:]\s*(.*?)\s*$/.exec(
        line.trim(),
      );
    if (!m) {
      unknown = true;
      continue;
    }
    if (m[1] && m[1] !== size) continue;
    (m[1] ? own : global).set(
      m[2] === "全套" ? "full" : "extra",
      splitList(m[3]),
    );
  }
  // A size-specific entry is the complete instruction for that size.
  const chosen = own.size ? own : global,
    full = chosen.get("full") ?? [],
    extra = chosen.get("extra") ?? [];
  const pending =
    !full.length ||
    [...full, ...extra].some((c) => c.startsWith("现场")) ||
    unknown;
  return {
    full: full.filter((c) => !c.startsWith("现场")),
    extra: extra.filter((c) => !full.includes(c) && !c.startsWith("现场")),
    pending,
  };
}
function safePart(s: string) {
  return (
    s.length > 0 &&
    s !== "." &&
    s !== ".." &&
    !/[\\/:*?"<>|\x00-\x1f]/.test(s) &&
    !/[. ]$/.test(s)
  );
}
function folderFor(root: string, pattern: string, size: string, color: string) {
  const parts = pattern
    .replaceAll("〈规格〉", size)
    .replaceAll("〈颜色〉", color)
    .split(/[\\/]/);
  if (
    parts.length !== 3 ||
    !parts.every(safePart) ||
    !safePart(size) ||
    !safePart(color)
  )
    return;
  return join(root, ...parts);
}
function shotOf(name: string) {
  const num = /^(0[1-9]|10)(?:[-_ .、]|$)/.exec(
    basename(name, extname(name)),
  )?.[1];
  if (num === "10" && movies.test(name)) {
    if (/斜俯视|斜俯|斜拍/.test(name)) return videos[1];
    if (/平视/.test(name)) return videos[0];
    return;
  }
  return num !== "10" && photos.test(name) ? num : undefined;
}
type Shot = { code: string; optional: boolean };
// Many sizes share the same color range. Group them so the Excel status remains readable.
function describeMissing(who: string[]) {
  const perSize = new Map<string, string[]>();
  for (const entry of who) {
    const [size, color] = entry.split(" / ");
    if (!perSize.has(size)) perSize.set(size, []);
    if (color) perSize.get(size)!.push(color);
  }
  const perRange = new Map<string, string[]>();
  for (const [size, colors] of perSize) {
    const range = [...new Set(colors)].join("、");
    if (!perRange.has(range)) perRange.set(range, []);
    perRange.get(range)!.push(size);
  }
  return [...perRange]
    .map(([range, sizes]) => sizes.join("、") + (range ? " / " + range : ""))
    .join("；");
}
function plannedShots(row: Row, headers: Row): Shot[] {
  return headers.flatMap((name, i) => {
    const code = /^(0[1-9]|10)\s/.exec(String(name))?.[1];
    if (
      !code ||
      !row[i] ||
      ["—", "-", "不适用"].includes(String(row[i]).trim())
    )
      return [];
    return (code === "10" ? videos : [code]).map((code) => ({
      code,
      optional: row[i] === "有则拍",
    }));
  });
}
export async function checkProduct(
  root: string,
  pattern: string,
  sizes: string[],
  colorText: string,
  plan: Shot[],
) {
  const missing = new Map<string, string[]>(),
    issues: string[] = [];
  let received = 0,
    total = 0;
  const missingAt = (what: string, who: string) => {
    if (!missing.has(what)) missing.set(what, []);
    missing.get(what)!.push(who);
  };
  const fullCodes = plan
    .filter((s) => !s.optional)
    .map((s) => s.code)
    .join("、");
  const angleCodes = "01、10-平视、10-斜俯视";
  const unknownSize = (s: string) =>
    s === "待填规格" || /\d\s*[–~～]\s*\d.*英寸/.test(s);
  const toCheck = new Set(sizes.filter((s) => !unknownSize(s)));
  if (!sizes.length || sizes.some(unknownSize)) {
    missingAt(
      "先填写实物规格；主色需核 " + fullCodes + "，其他色需核 " + angleCodes,
      "本款",
    );
    const example = folderFor(root, pattern, "〈规格〉", "〈颜色〉");
    if (example) {
      const [before, after] = basename(dirname(example)).split("〈规格〉");
      if (after !== undefined) {
        for (const folder of await entries(
          dirname(dirname(example)),
          "folders",
        )) {
          if (folder.startsWith(before) && folder.endsWith(after)) {
            const actual = folder.slice(
              before.length,
              folder.length - after.length,
            );
            if (safePart(actual)) toCheck.add(actual);
          }
        }
      }
    }
  }
  for (const size of toCheck) {
    const colors = colorGroups(colorText, size);
    if (colors.pending) {
      missingAt(
        "先填写实物颜色；主色需核 " + fullCodes + "，其他色需核 " + angleCodes,
        size,
      );
      const example = folderFor(root, pattern, size, "〈颜色〉");
      if (example) {
        const found = await entries(dirname(example), "folders");
        // Until the factory names a lead color, only the three common shots are certain.
        colors.extra.push(
          ...found.filter(
            (c) =>
              safePart(c) &&
              !colors.full.includes(c) &&
              !colors.extra.includes(c),
          ),
        );
      }
    }
    for (const color of [...new Set([...colors.full, ...colors.extra])]) {
      const folder = folderFor(root, pattern, size, color),
        who = size + " / " + color;
      if (!folder) {
        missingAt("文件夹名有误", who);
        continue;
      }
      const shots = colors.full.includes(color)
        ? plan
        : [
            { code: "01", optional: false },
            ...videos.map((code) => ({ code, optional: false })),
          ];
      const files = await entries(folder, "files"),
        absent: string[] = [];
      for (const shot of shots) {
        const matching = files.filter((f) => shotOf(f) === shot.code);
        if (!shot.optional) {
          total++;
          if (matching.length) received++;
          else absent.push(shot.code);
        }
        for (const file of matching) {
          const full = join(folder, file);
          const warnings = photos.test(file)
            ? await photoWarnings(full)
            : (await stat(full)).size === 0
              ? [file + " 视频是空文件"]
              : [];
          issues.push(...warnings.map((x) => who + " · " + x));
        }
      }
      if (absent.length) missingAt("缺 " + absent.join("、"), who);
    }
  }
  const summary =
    (issues.length
      ? "待复看"
      : missing.size
        ? "待拍"
        : total
          ? "已齐"
          : "待填") +
    " · 收到 " +
    received +
    "/" +
    total +
    " 个必拍项目";
  const notes = [
    summary,
    ...[...missing].map(([what, who]) => describeMissing(who) + " → " + what),
    ...issues,
  ];
  return {
    text: notes.join("\n"),
    complete: total > 0 && !missing.size && !issues.length,
  };
}

export async function checkWorkbook(
  root: string,
  file: string,
  report: (text: string) => void = console.log,
) {
  const original = await readFile(file),
    files = unzipSync(original),
    parts = sheetParts(files);
  const sheets = await readWorkbook(original);
  let count = 0,
    complete = 0,
    changed = 0;
  for (const sheet of sheets) {
    if (sheet.sheet === "拍摄说明") continue;
    const rows = sheet.data,
      header = rows.findIndex(
        (r) => r.includes("完成情况") && r.includes("产品名"),
      );
    if (header < 0)
      throw new Error("找不到 " + sheet.sheet + " 的表头，未保存清单。");
    const heads = rows[header],
      col = (name: string) => {
        const i = heads.indexOf(name);
        if (i < 0) throw new Error("清单缺少列 " + name);
        return i;
      };
    const product = col("产品名"),
      folder = col("文件夹名"),
      sizes = col("规格"),
      colors = col("颜色"),
      status = col("完成情况");
    const updates = new Map<number, string>();
    for (let i = header + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row[product]) continue;
      const result = await checkProduct(
        root,
        String(row[folder] ?? ""),
        splitList(String(row[sizes] ?? "")),
        String(row[colors] ?? ""),
        plannedShots(row, heads),
      );
      count++;
      if (result.complete) complete++;
      report(sheet.sheet + " / " + row[product] + "\n" + result.text);
      const cell =
        result.text.length > 32000
          ? result.text.slice(0, 31940) + "\n其余明细见本次命令输出"
          : result.text;
      if (row[status] !== cell) updates.set(i + 1, cell);
    }
    if (updates.size) {
      const part = parts.get(sheet.sheet);
      if (!part)
        throw new Error("无法定位工作表 " + sheet.sheet + "，未保存。");
      replaceStatuses(files, part, columnLetter(status), updates);
      changed += updates.size;
    }
  }
  if (!count) throw new Error("清单里没有产品，未保存。");
  if (changed) {
    const temp = file + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temp, zipSync(files, { level: 6 }), { flag: "wx" });
      if (!(await readFile(file)).equals(original))
        throw new Error("清单刚被改过，请关闭表格后再检查。");
      await rename(temp, file);
    } finally {
      await unlink(temp).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
    }
  }
  report(
    "共 " +
      count +
      " 款，已齐 " +
      complete +
      " 款，本次更新 " +
      changed +
      " 行。",
  );
  return { count, complete, changed };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const { values } = parseArgs({
      options: { root: { type: "string" }, workbook: { type: "string" } },
    });
    const factoryFile = join(factory, "拍摄清单.xlsx");
    let workbook = values.workbook;
    if (!workbook) {
      try {
        await access(factoryFile);
        workbook = factoryFile;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        workbook = "data-import/shooting-list.xlsx";
      }
    }
    const root = resolve(values.root ?? join(factory, "拍摄"));
    console.log("照片目录 " + root + "\n更新清单 " + resolve(workbook));
    await checkWorkbook(root, resolve(workbook));
  } catch (e) {
    console.error(
      "检查未保存，请先关闭 Excel/WPS，并核对文件位置。",
      e instanceof Error ? e.message : e,
    );
    process.exitCode = 1;
  }
}
