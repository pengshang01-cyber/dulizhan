// 本项目自制的小稿件，所有图形及文件内容均由此处生成。
import { deflateSync } from "node:zlib";
type Stream = string | Buffer;
function pdf(objects: Stream[]) {
  const chunks = [Buffer.from("%PDF-1.7\n", "ascii")],
    offsets = [0];
  let length = chunks[0]!.length;
  objects.forEach((obj, i) => {
    offsets.push(length);
    const bits = Buffer.concat([
      Buffer.from(i + 1 + " 0 obj\n"),
      Buffer.from(obj),
      Buffer.from("\nendobj\n"),
    ]);
    chunks.push(bits);
    length += bits.length;
  });
  const xref =
    "xref\n0 " +
    offsets.length +
    "\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Size " +
    offsets.length +
    " /Root 1 0 R >>\nstartxref\n" +
    length +
    "\n%%EOF";
  return Buffer.concat([...chunks, Buffer.from(xref)]);
}
function stream(content: string | Buffer, props = "") {
  const b = deflateSync(Buffer.from(content));
  return Buffer.concat([
    Buffer.from(
      "<< /Length " +
        b.length +
        " /Filter /FlateDecode " +
        props +
        ">>\nstream\n",
    ),
    b,
    Buffer.from("\nendstream"),
  ]);
}
export function samplePdf(
  kind: "multi" | "vector" | "whitepage" | "bitmap" | "cmyk" | "spot" = "multi",
) {
  const multi = kind === "multi",
    paint =
      "0.12 0.34 0.48 rg 40 60 m 78 122 l 116 60 l h f 0.8 0.26 0.12 rg 94 63 37 11 re f";
  const page = (content: number, resources = "") =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 180] /Resources << ${resources} >> /Contents ${content} 0 R >>`;
  const base = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    multi
      ? "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>"
      : "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  ];
  if (kind === "bitmap")
    return pdf([
      ...base,
      page(4, "/XObject << /Pic 5 0 R >>"),
      stream("q 90 0 0 60 45 60 cm /Pic Do Q"),
      stream(
        Buffer.from(
          Array.from({ length: 8 * 6 }, (_, i) => [
            i % 2 ? 94 : 169,
            65,
            28,
          ]).flat(),
        ),
        "/Type /XObject /Subtype /Image /Width 8 /Height 6 /ColorSpace /DeviceRGB /BitsPerComponent 8 ",
      ),
    ]);
  if (kind === "cmyk")
    return pdf([
      ...base,
      page(4),
      stream("0.65 0.22 0 0.1 k 45 55 90 62 re f"),
    ]);
  if (kind === "spot")
    return pdf([
      ...base,
      page(
        4,
        "/ColorSpace << /S [/Separation /ExampleInk /DeviceRGB << /FunctionType 2 /Domain [0 1] /C0 [1 1 1] /C1 [0.1 0.4 0.5] /N 1 >>] >>",
      ),
      stream("/S cs .8 scn 45 55 90 62 re f"),
    ]);
  return pdf([
    ...base,
    page(4),
    stream((kind === "whitepage" ? "1 1 1 rg 0 0 200 180 re f " : "") + paint),
    ...(multi
      ? [
          page(6),
          stream(
            "0.2 0.55 0.36 rg 50 78 98 21 re f 0.9 0.7 0.2 rg 62 103 58 13 re f",
          ),
        ]
      : []),
  ]);
}
export const sampleWhite = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="80" viewBox="0 0 144 80"><path fill="white" d="M12 69 42 11 72 69H58L42 37 27 69zM75 15h53v11H88v14h33v11H88v18H75z"/></svg>',
);
// 自制四色标记，白色花瓣有深蓝细边，方便对照同一块白色油墨。
export const fourColourLogo = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="144" viewBox="0 0 120 72">' +
    '<path fill="#e8414d" d="M2 4h35c17 0 23 13 23 32H25C9 36 2 25 2 4Z"/>' +
    '<path fill="#2379cf" d="M60 36V23C60 8 71 4 87 4h31c0 21-8 32-25 32Z"/>' +
    '<path fill="#ffc630" d="M2 68c0-21 7-32 24-32h34v11c0 14-8 21-23 21Z"/>' +
    '<path fill="#fff" stroke="#244f79" stroke-width="1.6" d="M61 37h32c16 0 23 9 24 30H85c-14 0-24-9-24-25Z"/></svg>',
);
// 一条长茎和两对叶片。放在角折上时，可以辨认长茎的消失和叶片的位置。
export const cornerLogo = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" viewBox="0 0 300 100">' +
    '<path fill="#bc283c" d="M0 47h300v6H0z"/>' +
    '<path fill="#176bc1" d="M60 50Q32 50 15 13q42 3 54 37Zm35 0Q81 81 45 91q12-37 42-42Z"/>' +
    '<path fill="#e33b40" d="M163 50q-43-3-63-46 52 3 72 46Z"/>' +
    '<path fill="#236ab1" d="M189 50q18 41 64 46-16-39-56-46Z"/>' +
    '<path fill="#ef9d0d" d="M234 50q16-40 60-45-12 37-51 45Z"/></svg>',
);
export const oldAi = Buffer.from(
  "%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator\n%%BoundingBox: 0 0 80 60\nnewpath 0 0 moveto 80 60 lineto stroke\n%%EOF",
);
export const sampleEps = Buffer.from(
  "%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 80 60\nnewpath 0 0 moveto 80 60 lineto stroke\n%%EOF",
);
