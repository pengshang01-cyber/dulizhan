import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { unzipSync, strFromU8, strToU8 } from "fflate";
import readWorkbook from "read-excel-file/node";
import {
  checkProduct,
  checkWorkbook,
  photoWarnings,
} from "./check-shooting.ts";
import { replaceStatuses, sheetParts } from "./shooting-workbook.ts";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "junbeili-shoot-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
const pattern = "卷口杯\\样杯-〈规格〉\\〈颜色〉",
  plans = [
    { code: "01", optional: false },
    { code: "09", optional: true },
    { code: "10-平视", optional: false },
    { code: "10-斜俯视", optional: false },
  ];
const camera = Buffer.from(
  '<svg width="2048" height="2048" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="stripes" width="36" height="36" patternUnits="userSpaceOnUse"><rect width="18" height="36" fill="black"/></pattern></defs><rect width="2048" height="2048" fill="white"/><rect x="128" y="128" width="1792" height="1792" fill="url(#stripes)"/></svg>',
);
it("recognizes separate videos and accepts a clear photo at its original size", async () => {
  const path = join(root, "卷口杯", "样杯-5039", "白色");
  await mkdir(path, { recursive: true });
  await sharp(camera).png().toFile(join(path, "01-斜俯视.png"));
  await writeFile(join(path, "10-转台平视.mp4"), "video");
  const check = () =>
    checkProduct(root, pattern, ["5039"], "全套：白色", plans);
  const partial = await check();
  expect(partial.complete).toBe(false);
  expect(partial.text).toContain("缺 10-斜俯视");
  expect(partial.text).not.toContain("09");
  await writeFile(join(path, "10-转台斜俯视.mov"), "video");
  expect((await check()).complete).toBe(true);
});
it("reports undersized, blurred and unreadable images without touching the photos", async () => {
  const tiny = join(root, "01-小.jpg"),
    blurry = join(root, "09-糊.png"),
    broken = join(root, "08-坏.jpg");
  await sharp(camera).resize(320, 320).jpeg().toFile(tiny);
  await sharp(camera).blur(22).png().toFile(blurry);
  const original = await readFile(blurry);
  await writeFile(broken, "broken");
  expect((await photoWarnings(tiny)).join()).toContain("短边 320 像素");
  expect((await photoWarnings(blurry)).join()).toContain("疑似模糊");
  expect((await photoWarnings(broken)).join()).toContain("不能读取");
  expect(await readFile(blurry)).toEqual(original);
});
it("scopes colors to sizes and requests just the angle and two videos for a second color", async () => {
  const result = await checkProduct(
    root,
    pattern,
    ["5039", "4435"],
    "全套：现场主推色\n5039｜全套：白色\n5039｜只拍斜俯视 + 转台：红色",
    [
      { code: "05", optional: false },
      { code: "09", optional: true },
    ],
  );
  expect(result.text).toContain("4435");
  expect(result.text).toContain("先填写实物颜色");
  expect(result.text).toContain("5039 / 红色");
  expect(result.text).toContain("缺 01、10-平视、10-斜俯视");
  expect(result.text).not.toContain("4435 / 红色");
  expect(
    (await checkProduct(root, pattern, ["5039"], "全套：../别处", plans)).text,
  ).toContain("文件夹名有误");
});
it("preserves formatting and all other cells, and a second scan does not rewrite the file", async () => {
  const template = await readFile("data-import/shooting-list.xlsx"),
    file = join(root, "拍摄清单.xlsx");
  await writeFile(file, template);
  const dir = join(root, "卷口杯", "PET 淋膜圆形卷口杯-5039", "白色");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "01-斜俯视.jpg"), "bad");
  const first = await checkWorkbook(root, file, () => {});
  expect(first.count).toBe(122);
  expect(first.changed).toBeGreaterThan(0);
  const updated = await readFile(file),
    lhs = unzipSync(template),
    rhs = unzipSync(updated),
    part = sheetParts(lhs).get("卷口杯")!;
  expect(strFromU8(rhs[part])).toContain("不能读取");
  expect(strFromU8(rhs[part])).toContain("dataValidation");
  for (const path of Object.keys(lhs).filter(
    (x) => !x.match(/worksheets\/sheet\d+\.xml$/),
  ))
    expect(Buffer.from(lhs[path]).equals(Buffer.from(rhs[path]))).toBe(true);
  const books = await Promise.all([
    readWorkbook(template),
    readWorkbook(updated),
  ]);
  for (let n = 0; n < books[0].length; n++) {
    const a = books[0][n],
      b = books[1][n];
    expect(a.sheet).toBe(b.sheet);
    expect(a.data.map((r) => r.slice(0, 19))).toEqual(
      b.data.map((r) => r.slice(0, 19)),
    );
  }
  expect((await checkWorkbook(root, file, () => {})).changed).toBe(0);
  expect(await readFile(file)).toEqual(updated);
});
it("counts partial deliveries in a newly named size and color while asking for the lead color", async () => {
  const dir = join(root, "卷口杯", "样杯-小号", "粉色");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "10-转台斜俯视.mov"), "video");
  const result = await checkProduct(
    root,
    pattern,
    ["待填规格"],
    "全套：现场主推色",
    plans,
  );
  expect(result.complete).toBe(false);
  expect(result.text).toContain("收到 1/3");
  expect(result.text).toContain("小号 / 粉色 → 缺 01、10-平视");
});

it("handles an erased or self-closing status cell in a workbook saved by a spreadsheet editor", () => {
  const files = {
    sheet: strToU8(
      '<worksheet><sheetData><row r="6"><c r="S6"><v>note</v></c><c r="U6"/></row><row r="7"><c r="T7" s="9"/></row></sheetData></worksheet>',
    ),
  };
  replaceStatuses(
    files,
    "sheet",
    "T",
    new Map([
      [6, "甲 & 乙"],
      [7, "待拍"],
    ]),
  );
  const xml = strFromU8(files.sheet);
  expect(xml.indexOf('r="T6"')).toBeLessThan(xml.indexOf('r="U6"'));
  expect(xml).toContain("甲 &amp; 乙");
  expect(xml).toContain('r="T7" s="9" t="inlineStr"');
});
