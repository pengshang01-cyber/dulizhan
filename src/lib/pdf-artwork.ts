import {
  getDocument,
  GlobalWorkerOptions,
  OPS,
  AnnotationMode,
  type PDFPageProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { canvasOf, type LogoImage } from "./blank-canvas";
GlobalWorkerOptions.workerSrc = workerUrl;

const dec = new TextDecoder("latin1");
const pressColor =
  /\/(?:DeviceCMYK|Separation|DeviceN)\b|\/N\s+4\b|(?:[-+.\d]+\s+){4}[kK](?=\s|$)/;
async function printColors(data: Uint8Array<ArrayBuffer>) {
  const raw = dec.decode(data);
  if (pressColor.test(raw)) return true;
  // PDF.js converts press colours to screen RGB. Read the original colour names
  // in compressed page/object streams too, with a shared expansion budget.
  const streams = /<<([^<>]{0,1800}\/FlateDecode[^<>]{0,500})>>\s*stream\r?\n/g;
  let remaining = 32_000_000;
  for (const match of raw.matchAll(streams)) {
    if (remaining <= 0) break;
    const start = match.index! + match[0].length;
    const size = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(match[1]!);
    const end = size
      ? start + Number(size[1])
      : raw.indexOf("endstream", start);
    if (end <= start || end > data.length) continue;
    const reader = new Blob([data.subarray(start, end)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    let tail = "";
    try {
      while (remaining > 0) {
        const { done, value } = await reader.read();
        if (done) break;
        remaining -= value.length;
        const part = tail + dec.decode(value);
        if (pressColor.test(part)) return true;
        tail = part.slice(-120);
      }
    } catch {
      /* An alternative filter may precede FlateDecode. */
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  return false;
}
interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}
function bounds(canvas: HTMLCanvasElement): Crop {
  const { width: w, height: h } = canvas;
  const pix = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const scan = (ignoreWhite: boolean) => {
    let l = w,
      r = -1,
      t = h,
      b = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x);
        if (
          pix[i + 3]! < 2 ||
          (ignoreWhite && Math.min(pix[i]!, pix[i + 1]!, pix[i + 2]!) >= 252)
        )
          continue;
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, y);
        b = Math.max(b, y);
      }
    return r < l ? undefined : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
  };
  const opaqueWhite = (x: number, y: number) => {
    const i = 4 * (y * w + x);
    return (
      pix[i + 3] === 255 && Math.min(pix[i]!, pix[i + 1]!, pix[i + 2]!) >= 252
    );
  };
  const whitePage = [
    [0, 0],
    [0, h - 1],
    [w - 1, 0],
    [w - 1, h - 1],
  ].every(([x, y]) => opaqueWhite(x!, y!));
  return (
    (whitePage ? scan(true) : undefined) ?? scan(false) ?? { x: 0, y: 0, w, h }
  );
}
async function render(page: PDFPageProxy, width: number, crop?: Crop) {
  const base = page.getViewport({ scale: 1 });
  const box = crop ?? { x: 0, y: 0, w: base.width, h: base.height };
  const scale = width / box.w,
    w = Math.ceil(box.w * scale),
    h = Math.ceil(box.h * scale);
  if (w * h > 24_000_000 || Math.max(w, h) > 16384) throw Error("artwork_tall");
  const out = canvasOf(w, h);
  await page.render({
    canvas: null,
    canvasContext: out.getContext("2d", { alpha: true })!,
    viewport: page.getViewport({ scale }),
    background: "rgba(0,0,0,0)",
    annotationMode: AnnotationMode.DISABLE,
    transform: [1, 0, 0, 1, -box.x * scale, -box.y * scale],
  }).promise;
  return out;
}
async function bitmapDensity(page: PDFPageProxy, crop: Crop) {
  const { fnArray, argsArray } = await page.getOperatorList({
    annotationMode: AnnotationMode.DISABLE,
  });
  let matrix = new DOMMatrix(),
    density = Infinity;
  const stack: DOMMatrix[] = [];
  const sample = (w: number, h: number, m: DOMMatrix) => {
    if (!(w > 0 && h > 0)) return;
    const view = page.getViewport({ scale: 1 }).transform;
    const transform = new DOMMatrix(view).multiply(m);
    const x = Math.hypot(transform.a, transform.b),
      y = Math.hypot(transform.c, transform.d);
    if (x && y) density = Math.min(density, w / x, h / y);
  };
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i],
      a = argsArray[i] ?? [];
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) {
      stack.push(matrix);
      if (op === OPS.paintFormXObjectBegin && a[0])
        matrix = matrix.multiply(new DOMMatrix(a[0]));
    } else if (op === OPS.restore || op === OPS.paintFormXObjectEnd)
      matrix = stack.pop() ?? matrix;
    else if (op === OPS.transform) matrix = matrix.multiply(new DOMMatrix(a));
    else if (op === OPS.paintImageXObject) {
      sample(a[1], a[2], matrix);
    } else if (
      op === OPS.paintInlineImageXObject ||
      op === OPS.paintImageMaskXObject
    ) {
      sample(a[0]?.width, a[0]?.height, matrix);
    } else if (op === OPS.paintImageXObjectRepeat) {
      const obj = (
        String(a[0]).startsWith("g_") ? page.commonObjs : page.objs
      ).get(a[0]);
      if (obj) sample(obj.width, obj.height, matrix.scale(a[1], a[2]));
    } else if (op === OPS.paintInlineImageXObjectGroup) {
      for (const piece of a[1] ?? [])
        sample(
          piece.w,
          piece.h,
          matrix.multiply(new DOMMatrix(piece.transform)),
        );
    }
  }
  return Number.isFinite(density) ? density * crop.w : undefined;
}
export async function openArtworkPdf(file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  const press = await printColors(data);
  const support = new URL("/artwork-support/", location.origin).href;
  const settings = {
    data,
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: false,
    stopAtErrors: true,
    useWorkerFetch: true,
    cMapUrl: support + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: support + "standard_fonts/",
    iccUrl: support + "iccs/",
    wasmUrl: support + "wasm/",
  };
  const task = getDocument(settings);
  try {
    const doc = await task.promise;
    const crops = new Map<number, { box: Crop; bitmapPixels?: number }>();
    return {
      pages: doc.numPages,
      destroy: () => task.destroy(),
      thumbnail: async (n: number) => {
        const page = await doc.getPage(n),
          v = page.getViewport({ scale: 1 });
        return render(page, Math.min(96, (96 * v.width) / v.height));
      },
      async image(n: number, widthMm: number): Promise<LogoImage> {
        const page = await doc.getPage(n);
        let info = crops.get(n);
        if (!info) {
          const v = page.getViewport({ scale: 1 }),
            probe = await render(
              page,
              Math.min(1024, (1024 * v.width) / v.height),
            );
          const b = bounds(probe),
            k = v.width / probe.width;
          const box = { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k };
          info = { box, bitmapPixels: await bitmapDensity(page, box) };
          crops.set(n, info);
        }
        const original = await render(
          page,
          Math.max(256, Math.ceil((widthMm * 300) / 25.4)),
          info.box,
        );
        return {
          original,
          nativeWidth: original.width,
          vector: true,
          bitmapPixels: info.bitmapPixels,
          printColors: press,
        };
      },
    };
  } catch (e) {
    await task.destroy();
    throw e;
  }
}
