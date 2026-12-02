// 使用电脑表格工具提供的库；网站构建和访客无需安装。
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import { existsSync } from "node:fs";
import readWorkbook from "read-excel-file/node";
const output =
  process.env.REFINE_OUTPUT ?? "data-import/model-refine-list.xlsx";
const opinions = new Map();
if (existsSync(output)) {
  const sheet = (await readWorkbook(output)).find(
    (s) => s.sheet === "逐规格精修",
  );
  if (!sheet || sheet.data[4]?.[11] !== "工厂意见")
    throw Error("旧精修表的列已改变，请保留原文件核对。");
  for (const row of sheet.data.slice(5))
    if (row[11] != null)
      opinions.set(JSON.stringify([row[3], row[4]]), row[11]);
}
const { Workbook, SpreadsheetFile } = await import(
  process.env.ARTIFACT_TOOL_MODULE || "@oai/artifact-tool"
);
const rows = JSON.parse(
  await readFile("data-import/local/series/refine-rows.json", "utf8"),
);
const book = Workbook.create(),
  sheet = book.worksheets.add("逐规格精修");
sheet.showGridLines = false;
const last = rows.length + 5;
sheet.getRange("A1:M1").merge();
sheet.getRange("A1").values = [["模型精修清单  /  " + rows.length + " 个规格"]];
sheet.getRange("A2:M2").merge();
sheet.getRange("A2").values = [
  ["按优先级从上往下看。黄色栏留给工厂填，工厂确认表的行号在最后一栏。"],
];
sheet.getRange("A3:M3").merge();
sheet.getRange("A3").values = [
  [
    "P1 先做在售卷口杯，P2 再做可定制款较多的类别，P3 其他在售，P4 隐藏，P5 已精修。收到实际询盘排序后可调整。",
  ],
];
sheet.getRange("A5:M5").values = [
  [
    "顺序",
    "网站状态",
    "分类 / 家族",
    "产品",
    "规格",
    "档次",
    "已确认尺寸",
    "材料与克重 / 厚度",
    "暂时怎么画",
    "工厂可以帮忙做什么",
    "优先拍这几张",
    "工厂意见",
    "确认表行号",
  ],
];
sheet.getRange("A6:M" + last).values = rows.map((v) => [
  "P" + v.priority,
  v.status,
  v.category + " / " + v.family,
  v.name,
  v.size,
  v.level,
  v.dims,
  v.material + (v.grade ? " · " + v.grade : ""),
  v.estimated,
  v.request,
  v.shots,
  opinions.get(JSON.stringify([v.name, v.size])) ?? null,
  v.row,
]);
const widths = [9, 13, 28, 34, 29, 10, 40, 31, 64, 52, 49, 40, 15];
widths.forEach((width, i) => {
  const col = String.fromCharCode(65 + i);
  sheet.getRange(col + "1:" + col + last).format.columnWidth = width;
});
sheet.getRange("A1:M" + last).format.font.name = "Microsoft YaHei";
sheet.getRange("A1:M3").format.fill = "#173B36";
sheet.getRange("A1:M3").format.font.color = "#FFFFFF";
sheet.getRange("A1:M1").format.font.size = 18;
sheet.getRange("A1:M1").format.font.bold = true;
sheet.getRange("A1:M1").format.rowHeight = 35;
sheet.getRange("A2:M3").format.rowHeight = 23;
sheet.getRange("A5:M5").format.fill = "#28584F";
sheet.getRange("A5:M5").format.font.color = "#FFFFFF";
sheet.getRange("A5:M5").format.font.bold = true;
sheet.getRange("A5:M5").format.rowHeight = 27;
const data = sheet.getRange("A6:M" + last);
data.format.wrapText = true;
data.format.verticalAlignment = "center";
data.format.rowHeight = 61;
for (let i = 0; i < rows.length; i++) {
  const row = i + 6;
  if (i % 2 === 0)
    sheet.getRange("A" + row + ":M" + row).format.fill = "#F2F6F4";
  const cell = sheet.getRange("F" + row);
  cell.format.fill =
    rows[i].level === "粗模"
      ? "#F5DFBF"
      : rows[i].level === "精修"
        ? "#CFE6DD"
        : "#DAE8F3";
}
sheet.getRange("L6:L" + last).format.fill = "#FFF2BF";
sheet.freezePanes.freezeRows(5);
const file = await SpreadsheetFile.exportXlsx(book);
await file.save(output);
const preview = await book.render({
  sheetName: "逐规格精修",
  range: "A1:M9",
  scale: 1,
  format: "png",
});
await writeFile(
  "data-import/local/series/refine-preview.png",
  new Uint8Array(await preview.arrayBuffer()),
);
