import { printSizes } from "./print-products";
import { parseDesign, validFileName, type Design } from "./blank-design";
export const MAX_SOURCE = 20_000_000,
  MAX_ATTACHMENTS = 25_000_000;
export const proofNames = {
  front: "5039-front.jpg",
  angle: "5039-45deg.jpg",
  top: "5039-top.jpg",
  blank: "5039-blank.png",
  preview: "5039-artwork.png",
  parameters: "5039-design.json",
} as const;
export type Role = keyof typeof proofNames | "logo" | "production";
export type Files = Partial<Record<Role, File>>;
export class DesignFileError extends Error {
  code: "invalid_design" | "payload_too_large" | "missing_design";
  constructor(code: DesignFileError["code"] = "invalid_design") {
    super(code);
    this.code = code;
  }
}
export async function digest(blob: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
const types: Record<string, string[]> = {
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  svg: ["image/svg+xml"],
  pdf: ["application/pdf"],
  ai: [
    "application/pdf",
    "application/postscript",
    "application/illustrator",
    "application/vnd.adobe.illustrator",
  ],
  eps: [
    "application/postscript",
    "application/eps",
    "image/eps",
    "application/x-eps",
    "image/x-eps",
  ],
  psd: [
    "image/vnd.adobe.photoshop",
    "application/x-photoshop",
    "image/photoshop",
  ],
  cdr: [
    "application/vnd.corel-draw",
    "application/x-coreldraw",
    "image/x-coreldraw",
    "application/cdr",
    "image/cdr",
    "application/zip",
  ],
  json: ["application/json"],
};
export async function checkFile(f: File, role: Role) {
  if (!f.size || !validFileName(f.name)) throw new DesignFileError();
  if (
    f.size >
    (role === "logo" || role === "production"
      ? MAX_SOURCE
      : role === "parameters"
        ? 8192
        : MAX_ATTACHMENTS)
  )
    throw new DesignFileError("payload_too_large");
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  const allowed =
    role === "logo"
      ? ["png", "jpg", "jpeg", "svg", "pdf", "ai", "eps", "psd", "cdr"]
      : role === "production"
        ? ["pdf", "ai", "eps", "psd", "cdr"]
        : role === "parameters"
          ? ["json"]
          : role === "blank" || role === "preview"
            ? ["png"]
            : ["jpg"];
  if (
    !allowed.includes(ext) ||
    (role in proofNames &&
      !Object.values(printSizes).some(
        (v) =>
          f.name ===
          proofNames[role as keyof typeof proofNames].replace("5039", v),
      )) ||
    (f.type &&
      f.type !== "application/octet-stream" &&
      !types[ext]?.includes(f.type.toLowerCase()))
  )
    throw new DesignFileError();
  const b = new Uint8Array(await f.slice(0, 8192).arrayBuffer());
  const head = new TextDecoder().decode(b);
  let ok = false;
  if (ext === "png")
    ok =
      [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => b[i] === n) &&
      head.slice(12, 16) === "IHDR" &&
      b.length >= 24;
  else if (ext === "jpeg" || ext === "jpg")
    ok = b[0] === 255 && b[1] === 216 && b[2] === 255;
  else if (ext === "pdf" || ext === "ai")
    ok =
      /^%PDF-[12]\.\d/.test(head) ||
      (ext === "ai" &&
        head.startsWith("%!PS-Adobe-") &&
        /(?:%%Creator:[^\n]*Illustrator|%AI\d+_)/i.test(head));
  else if (ext === "eps") {
    ok = /^%!PS-Adobe-[^\r\n]*EPSF-/i.test(head);
    if (
      !ok &&
      b[0] === 0xc5 &&
      b[1] === 0xd0 &&
      b[2] === 0xd3 &&
      b[3] === 0xc6 &&
      b.length >= 30
    ) {
      const d = new DataView(b.buffer),
        offset = d.getUint32(4, true),
        len = d.getUint32(8, true);
      if (offset >= 30 && len > 0 && offset + len <= f.size)
        ok = /^%!PS-Adobe-[^\r\n]*EPSF-/i.test(
          await f.slice(offset, offset + 96).text(),
        );
    }
  } else if (ext === "psd")
    ok =
      head.startsWith("8BPS") &&
      b.length >= 26 &&
      b[4] === 0 &&
      b[5] === 1 &&
      b.slice(6, 12).every((x) => x === 0);
  else if (ext === "cdr") {
    ok =
      (head.startsWith("RIFF") || head.startsWith("RIFX")) &&
      /^CDR[0-9A-Z ]/.test(head.slice(8, 12));
    if (!ok && b[0] === 80 && b[1] === 75 && b[2] === 3 && b[3] === 4)
      ok = await corelArchive(f);
  } else if (ext === "json") ok = head.trimStart().startsWith("{");
  else if (ext === "svg") {
    const xml = (await f.text())
      .replace(/^\uFEFF/, "")
      .trim()
      .replace(/^<\?xml[^?]*\?>\s*/i, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .trim();
    const tags = Array.from(xml.matchAll(/<\/?([^\s/>]+)/g), (m) =>
      m[1]!.toLowerCase(),
    );
    const passive = new Set(
      "svg g path rect line circle ellipse polyline polygon text tspan title desc defs symbol use clippath mask lineargradient radialgradient stop pattern".split(
        " ",
      ),
    );
    ok =
      /^<svg(?:\s|>)/i.test(xml) &&
      /<\/svg\s*>$/i.test(xml) &&
      tags.every((t) => passive.has(t)) &&
      !/<[!?]|\s(?:on[\w:-]+|xml:base)\s*=|@import|javascript\s*:|expression\s*\(|\\|&#/i.test(
        xml,
      ) &&
      !/\b(?:href|src)\s*=\s*["'](?!#[\w.-]+["'])/i.test(xml) &&
      !/url\s*\(\s*['"]?(?!#[\w.-]+['"]?\s*\))/i.test(xml);
  }
  if (!ok) throw new DesignFileError();
}
// Recent CorelDRAW files can be ZIP containers. Inspect their directory rather than accepting every ZIP.
async function corelArchive(file: File) {
  const tail = new Uint8Array(
    await file.slice(Math.max(0, file.size - 65557)).arrayBuffer(),
  );
  const d = new DataView(tail.buffer);
  for (let i = tail.length - 22; i >= 0; i--) {
    if (d.getUint32(i, true) !== 0x06054b50) continue;
    const size = d.getUint32(i + 12, true),
      off = d.getUint32(i + 16, true);
    if (size > 2_000_000 || off + size > file.size) return false;
    const directory = new DataView(
      await file.slice(off, off + size).arrayBuffer(),
    );
    for (let at = 0; at + 46 <= size;) {
      if (directory.getUint32(at, true) !== 0x02014b50) return false;
      const n = directory.getUint16(at + 28, true),
        extra = directory.getUint16(at + 30, true),
        comment = directory.getUint16(at + 32, true);
      if (at + 46 + n + extra + comment > size) return false;
      const path = new TextDecoder().decode(
        new Uint8Array(directory.buffer, at + 46, n),
      );
      if (/^(?:content\/root\.dat|content\/riffData\.cdr)$/i.test(path))
        return true;
      at += 46 + n + extra + comment;
    }
    return false;
  }
  return false;
}
export function checkBytes(files: Files | Files[]) {
  if (
    (Array.isArray(files) ? files : [files])
      .flatMap((p) => Object.values(p))
      .reduce((n, f) => n + f.size, 0) > MAX_ATTACHMENTS
  )
    throw new DesignFileError("payload_too_large");
}
export async function validatePackage(files: Files): Promise<Design> {
  for (const role of Object.keys(proofNames) as (keyof typeof proofNames)[])
    if (role !== "preview" && !files[role]) throw new DesignFileError();
  checkBytes(files);
  for (const [role, file] of Object.entries(files))
    await checkFile(file, role as Role);
  let design: Design,
    legacy = false;
  try {
    const parsed = JSON.parse(await files.parameters!.text());
    legacy = parsed.version === 1;
    design = parseDesign(parsed);
  } catch {
    throw new DesignFileError();
  }
  for (const role of Object.keys(proofNames) as (keyof typeof proofNames)[]) {
    if (
      files[role] &&
      files[role]!.name !== proofNames[role].replace("5039", design.variant)
    )
      throw new DesignFileError();
  }
  if (!legacy) {
    const visibleSource =
      files.logo && /\.(svg|png|jpe?g)$/i.test(files.logo.name);
    if (
      !design.format ||
      Boolean(files.preview) !== (design.renderDpi !== null) ||
      (visibleSource && !files.preview)
    )
      throw new DesignFileError();
  }
  const source = files.logo ?? files.production;
  if (
    design.format &&
    source?.name.split(".").pop()?.toLowerCase() !== design.format
  )
    throw new DesignFileError();
  if (design.page !== null && !["pdf", "ai"].includes(design.format ?? ""))
    throw new DesignFileError();
  if (!design.logo && !design.production) throw new DesignFileError();
  for (const k of ["logo", "production"] as const) {
    const meta = design[k],
      f = files[k];
    if (
      Boolean(meta) !== Boolean(f) ||
      (meta && f && (meta.name !== f.name || (await digest(f)) !== meta.sha256))
    )
      throw new DesignFileError();
  }
  return design;
}
