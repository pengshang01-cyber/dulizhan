import { isPrintProduct, PRINT_CATEGORY, SQUARE } from "../lib/print-products";
import { CUP, layoutFields, type Design } from "../lib/blank-design";
import {
  DesignFileError,
  MAX_ATTACHMENTS,
  proofNames,
  checkBytes,
  validatePackage,
  type Files,
  type Role,
} from "../lib/design-files";
import type { InquiryPayload } from "../lib/inquiry-payload";
const MAX_BODY = MAX_ATTACHMENTS + 130_000;
export async function readDesignForm(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_BODY)
    throw new DesignFileError("payload_too_large");
  let bytes = 0,
    large = false;
  const limited = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BODY) {
          large = true;
          throw new Error("limit");
        }
        controller.enqueue(chunk);
      },
    }),
  );
  let form: FormData;
  try {
    form = await new Response(limited, {
      headers: { "Content-Type": request.headers.get("content-type")! },
    }).formData();
  } catch {
    throw new DesignFileError(large ? "payload_too_large" : "invalid_design");
  }
  const fields = form.getAll("payload");
  if (
    fields.length !== 1 ||
    typeof fields[0] !== "string" ||
    new TextEncoder().encode(fields[0]).length > 100_000
  )
    throw new DesignFileError();
  const input: unknown = JSON.parse(fields[0]);
  const groups = new Map<string, Files>();
  for (const [field, f] of form) {
    if (field === "payload") continue;
    const parts = field.split(":");
    if (parts.length > 2 || (parts.length === 2 && !isPrintProduct(parts[0]!)))
      throw new DesignFileError();
    const product = parts.length === 2 ? parts[0]! : "",
      key = parts.at(-1)!;
    const files = groups.get(product) ?? {};
    groups.set(product, files);
    if (
      !["logo", "production", ...Object.keys(proofNames)].includes(key) ||
      typeof f === "string" ||
      Object.hasOwn(files, key)
    )
      throw new DesignFileError();
    files[key as Role] = f;
  }
  if (!groups.size || (groups.size > 1 && groups.has("")))
    throw new DesignFileError();
  checkBytes([...groups.values()]);
  return { input, files: groups };
}
const modeNames: Record<Design["layout"], string> = {
  wall: "杯壁单标",
  base: "杯底单标",
  wrap: "横排环绕",
  vertical: "竖排",
  diagonal: "斜向满版",
  free: "自由摆放",
};
export function designRows(d: Design): [string, string][] {
  const fields = layoutFields(d);
  const rows: [string, string][] = [
    [
      "产品",
      d.product === CUP
        ? "PET 淋膜圆形卷口杯"
        : d.product === SQUARE
          ? "PET 淋膜正方形卷口杯"
          : "PET 淋膜长方形卷口杯",
    ],
    ["规格", d.variant],
    ["原纸", d.basePaper === "white" ? "白色原纸" : "本色原纸"],
  ];
  if (d.basePaper === "natural")
    rows.push(["白墨打底", d.whiteInk ? "开" : "关"]);
  rows.push(
    [
      "原稿格式",
      d.format?.toUpperCase() ??
        (d.logo ?? d.production)?.name.split(".").pop()?.toUpperCase() ??
        "",
    ],
    ["印刷面", d.printSide === "outside" ? "外侧" : "内侧"],
  );
  if (d.page !== null && (d.format === "pdf" || d.format === "ai"))
    rows.push(["所选页码", String(d.page)]);
  if (d.renderDpi !== null) rows.push(["预览分辨率", d.renderDpi + " dpi"]);
  // 旧版圆杯的图片稿没有记录分辨率，仍保留当时使用的排版。
  if (
    d.renderDpi !== null ||
    (d.logo && /\.(?:png|jpe?g|svg)$/i.test(d.logo.name))
  ) {
    rows.push(
      ["排版", modeNames[d.layout]],
      ["标志宽度", d.widthMm + " mm"],
      ["旋转", d.rotationDeg + "°"],
      ["偏移 X / Y", d.offsetXmm + " / " + d.offsetYmm + " mm"],
    );
    if (fields.spacing) rows.push(["间距", d.spacingMm + " mm"]);
    if (fields.count)
      rows.push(["数量", d.count === null ? "自动" : String(d.count)]);
    if (fields.diagonal) rows.push(["斜向角度", d.diagonalDeg + "°"]);
    rows.push(["颜色模式", d.colorMode === "mono" ? "单色 " + d.ink : "原色"]);
    if (d.product === CUP)
      rows.push(["环向拉宽补偿", d.compensate ? "开启" : "关闭"]);
    rows.push(["去白底", d.removeWhite ? "开启" : "关闭"]);
  } else rows.push(["稿件预览", "仅附原文件"]);
  if (d.logo) rows.push(["Logo 原稿", d.logo.name]);
  if (d.production) rows.push(["制作附件", d.production.name]);
  return rows;
}
export async function prepareDesign(
  groups: Map<string, Files>,
  inquiry: InquiryPayload,
  expected: string[] = [],
) {
  const designs: Design[] = [];
  const attachments: { filename: string; file: File }[] = [];
  for (const [key, files] of groups) {
    const design = await validatePackage(files);
    if (
      (key && key !== design.product) ||
      !inquiry.items.some(
        (i) => i.slug === design.product && i.category === PRINT_CATEGORY,
      )
    )
      throw new DesignFileError();
    designs.push(design);
    for (const f of Object.values(files)) {
      attachments.push({
        filename: groups.size > 1 ? design.variant + "-" + f.name : f.name,
        file: f,
      });
    }
  }
  if (expected.some((slug) => !designs.some((d) => d.product === slug)))
    throw new DesignFileError("missing_design");
  return { designs, attachments };
}

/** Split on complete Base64 triples. Resend receives one JSON document without
 * keeping another 33 MB string and its encoded copy in Worker memory. */
export function emailBody(
  fields: Record<string, unknown>,
  files?: { filename: string; file: File }[],
): BodyInit {
  if (!files?.length) return JSON.stringify(fields);
  async function* chunks() {
    yield JSON.stringify(fields).slice(0, -1) + ',"attachments":[';
    for (const [index, { filename, file }] of files!.entries()) {
      yield (
        (index ? "," : "") +
        '{"filename":' +
        JSON.stringify(filename) +
        ',"content":"'
      );
      for (let pos = 0; pos < file.size; pos += 24_576) {
        const bytes = new Uint8Array(
          await file.slice(pos, pos + 24_576).arrayBuffer(),
        );
        yield btoa(String.fromCharCode(...bytes));
      }
      yield '"}';
    }
    yield "]}";
  }
  const iterator = chunks(),
    encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const result = await iterator.next();
      if (result.done) controller.close();
      else controller.enqueue(encoder.encode(result.value));
    },
    async cancel() {
      await iterator.return();
    },
  });
}
