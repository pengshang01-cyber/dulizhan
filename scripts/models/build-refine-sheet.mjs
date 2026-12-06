// 使用电脑表格工具提供的库；网站构建和访客无需安装。
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import { existsSync } from "node:fs";
import readWorkbook from "read-excel-file/node";
const output =
  process.env.REFINE_OUTPUT ?? "data-import/model-refine-list.xlsx";
const opinions = new Map();
for (const path of new Set([output, process.env.FACTORY_REFINE_INPUT])) {
  if (!path || !existsSync(path)) continue;
  const sheet = (await readWorkbook(path)).find(
    (s) => s.sheet === "逐规格精修",
  );
  if (!sheet || sheet.data[4]?.[11] !== "工厂意见")
    throw Error("旧精修表的列已改变，请保留原文件核对。");
  for (const row of sheet.data.slice(5)) {
    if (row[11] == null) continue;
    const values = opinions.get(row[12]) ?? new Set();
    values.add(String(row[11]));
    opinions.set(row[12], values);
  }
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
sheet.getRange("A1:O1").merge();
sheet.getRange("A1").values = [["模型精修清单  /  " + rows.length + " 个规格"]];
sheet.getRange("A2:O2").merge();
sheet.getRange("A2").values = [
  [
    "按优先级从上往下看。黄色栏留给工厂填。原确认编号与材料尺寸确认表最后一列对应，还可查看褶数和依据。",
  ],
];
sheet.getRange("A3:O3").merge();
sheet.getRange("A3").values = [
  [
    "P1 先做在售卷口杯，P2 再做可定制款较多的类别，P3 其他在售，P4 隐藏，P5 为已有的三款精修样板。收到实际询盘排序后可调整。",
  ],
];
sheet.getRange("A5:O5").values = [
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
    "原确认编号",
    "模型褶数",
    "褶数怎么来的",
  ],
];
sheet.getRange("A6:O" + last).values = rows.map((v) => [
  "P" + v.priority,
  v.status,
  v.category + " / " + v.family,
  v.name,
  v.size,
  v.level,
  v.dims,
  v.material + (v.grade ? " · " + v.grade : ""),
  v.estimated,
  [v.request, v.photoReview].filter(Boolean).join("\n"),
  v.shots,
  opinions.has(v.row) ? [...opinions.get(v.row)].join("\n") : null,
  v.row,
  v.pleats ?? null,
  v.pleatSource,
]);
const widths = [9, 13, 28, 34, 29, 10, 40, 31, 64, 52, 49, 40, 15, 12, 49];
widths.forEach((width, i) => {
  const col = String.fromCharCode(65 + i);
  sheet.getRange(col + "1:" + col + last).format.columnWidth = width;
});
sheet.getRange("A1:O" + last).format.font.name = "Microsoft YaHei";
sheet.getRange("A1:O3").format.fill = "#173B36";
sheet.getRange("A1:O3").format.font.color = "#FFFFFF";
sheet.getRange("A1:O1").format.font.size = 18;
sheet.getRange("A1:O1").format.font.bold = true;
sheet.getRange("A1:O1").format.rowHeight = 35;
sheet.getRange("A2:O3").format.rowHeight = 23;
sheet.getRange("A5:O5").format.fill = "#28584F";
sheet.getRange("A5:O5").format.font.color = "#FFFFFF";
sheet.getRange("A5:O5").format.font.bold = true;
sheet.getRange("A5:O5").format.rowHeight = 27;
const data = sheet.getRange("A6:O" + last);
data.format.wrapText = true;
data.format.verticalAlignment = "center";
data.format.rowHeight = 61;
for (let i = 0; i < rows.length; i++) {
  const row = i + 6;
  if (i % 2 === 0)
    sheet.getRange("A" + row + ":O" + row).format.fill = "#F2F6F4";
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
  range: "A1:O9",
  scale: 1,
  format: "png",
});
await writeFile(
  "data-import/local/series/refine-preview.png",
  new Uint8Array(await preview.arrayBuffer()),
);
