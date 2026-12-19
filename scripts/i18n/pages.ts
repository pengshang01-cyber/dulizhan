import { readFileSync, readdirSync } from "node:fs";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { locales, markets, tags } from "../../src/i18n/locales.ts";
import { localePath, unlocalizedPath } from "../../src/i18n/routing.ts";
import { prohibited, validateLocales } from "./validate.ts";

type Node = DefaultTreeAdapterMap["node"];
const issues = validateLocales();
const read = (file: string) => readFileSync("dist/" + file, "utf8");
const urls = new Set(
  readdirSync("dist")
    .filter((f) => /^sitemap.*\.xml$/.test(f))
    .flatMap((f) =>
      Array.from(
        read(f).matchAll(/<loc>([^<]+)<\/loc>/g),
        (m) => new URL(m[1]).pathname,
      ),
    ),
);
const canonicalName = (file: string) => "/" + file.replace(/index\.html$/, "");
const numbers = (s: string) => s.match(/\d+(?:[.,]\d+)*/g) ?? [];
const code =
  /[A-Z][A-Z0-9-]*\d[A-Z0-9-]+|粤XK16-205-00583|0203042|ISO 9001:2015|FDA 21 CFR 176\.170|GB 4806\.8-2022|21A45/g;
function extract(file: string) {
  const text: string[] = [],
    attrs: string[] = [],
    links: string[] = [],
    json: string[] = [],
    alts = new Map<string, string>();
  const required = new Set<string>();
  let messages: Record<string, string> = {};
  let index = true,
    lang = "",
    dir = "";
  function visit(n: Node) {
    if ("value" in n) {
      const line = n.value.trim();
      if (line) text.push(line);
      return;
    }
    if ("tagName" in n) {
      const a = Object.fromEntries(n.attrs.map((v) => [v.name, v.value]));
      if ("data-inquiry-form" in a) {
        for (const key of [
          "form.selectedProduct",
          "form.verifyReady",
          "form.verifyError",
          "form.error.validation_error",
          "form.submit",
          "form.success",
          "inquiry.toDiscuss",
          "inquiry.quantityPcs",
          "customizer.designAttached",
        ])
          required.add(key);
      }
      if ("data-inquiry-items" in a) required.add("inquiry.quantityError");
      if ("data-sheet" in a && "data-papers" in a)
        required.add("customizer.choose");
      if (n.tagName === "script" && a.id === "page-messages") {
        messages = JSON.parse(
          n.childNodes.map((v) => ("value" in v ? v.value : "")).join(""),
        );
      }
      if (n.tagName === "html") {
        lang = a.lang;
        dir = a.dir;
      }
      if (n.tagName === "script" && a.type === "application/ld+json") {
        const value = JSON.parse(
          n.childNodes.map((v) => ("value" in v ? v.value : "")).join(""),
        );
        JSON.stringify(value, (_k, v) => {
          if (typeof v === "string" && !v.startsWith("http")) json.push(v);
          return v;
        });
      }
      if (["script", "style", "svg"].includes(n.tagName)) return;
      if (n.tagName === "time" && a.datetime) {
        text.push(a.datetime);
        return;
      }
      if (
        n.tagName === "meta" &&
        a.name === "robots" &&
        /noindex/.test(a.content)
      )
        index = false;
      if (n.tagName === "link" && a.hreflang)
        alts.set(a.hreflang, new URL(a.href).pathname);
      if (n.tagName === "a" && a.href?.startsWith("/"))
        links.push(unlocalizedPath(a.href));
      if (a.alt) attrs.push(a.alt);
      if (a.placeholder) attrs.push(a.placeholder);
    }
    if ("childNodes" in n) n.childNodes.forEach(visit);
  }
  visit(parse(read(file), { scriptingEnabled: false }));
  for (const key of required)
    if (!messages[key]?.trim())
      issues.push(canonicalName(file) + " 缺少表单或交互提示 " + key);
  const all = [...text, ...attrs, ...json]
    .join("\n")
    .replace(/[\u2066\u2069]/g, "");
  return { text, attrs, all, index, alts, links, lang, dir };
}
const facts = (s: string) => [...numbers(s), ...(s.match(code) ?? [])];
function minus(a: string[], b: string[]) {
  const counts = new Map<string, number>();
  for (const s of b) counts.set(s, 1 + (counts.get(s) ?? 0));
  return a.filter((s) => {
    const n = counts.get(s) ?? 0;
    if (n > 0) counts.set(s, n - 1);
    return !n;
  });
}
const html = readdirSync("dist", { recursive: true, encoding: "utf8" })
  .map((p) => p.replaceAll("\\", "/"))
  .filter((p) => p.endsWith(".html"));
for (const file of html) {
  if (
    !markets.some((l) => file.startsWith(l + "/")) &&
    prohibited.test(extract(file).all)
  )
    issues.push(canonicalName(file) + " 认证范围请复核");
}
const enFiles = html.filter(
  (p) =>
    !/^(?:zh|es|fr|de|pt|ru|ar|styleguide)\//.test(p) &&
    (!/^blog\/[^/]+/.test(p) ||
      /^blog\/(?:index\.html|page\/|exhibitions\/)/.test(p)),
);
for (const file of enFiles) {
  const original = extract(file);
  const path = canonicalName(file);
  const long = new Set(
    [...original.text, ...original.attrs].filter(
      (s) => (s.match(/\b[a-z]{2,}\b/gi)?.length ?? 0) >= 8,
    ),
  );
  for (const l of markets) {
    const route = localePath(path, l);
    const target = extract(l + "/" + file);
    const fail = (s: string) => issues.push(route + " " + s);
    if (target.lang !== tags[l] || (l === "ar" && target.dir !== "rtl"))
      fail("页面语言或方向不对");
    if (target.index !== original.index || target.index !== urls.has(route))
      fail("收录或网站地图不符");
    for (const code of locales)
      if (target.alts.get(tags[code]) !== localePath(path, code))
        fail("缺对应语言 " + code);
    if (target.alts.get("x-default") !== path) fail("缺英文默认网址");
    const lost = minus(original.links, target.links);
    if (lost.length) fail("缺链接 " + lost.slice(0, 3).join(" "));
    const aa = facts(original.all),
      bb = facts(target.all);
    const less = minus(aa, bb),
      more = minus(bb, aa);
    if (less.length || more.length)
      fail(
        "数字或编号不符 -" +
          less.slice(0, 8).join(" ") +
          " +" +
          more.slice(0, 8).join(" "),
      );
    const bakingGuidance =
      /^\/products\/pet-coated-baking-cups\/(?:pet-coated-(?:boat|leaf|rectangular|round|square|triangular)-cups\/)?$/.test(
        path,
      );
    const hasGuidance =
      /200\s*°\s*C/.test(target.all) &&
      /392\s*°\s*F/.test(target.all) &&
      /\b30\b/.test(target.all);
    if (
      bakingGuidance !== hasGuidance ||
      (!bakingGuidance && /(?:200\s*°\s*C|392\s*°\s*F)/.test(target.all))
    )
      fail("淋膜纸杯的使用范围有误");
    if (path === "/" && !target.all.includes("2012")) fail("开厂年份不符");
    if (prohibited.test(target.all)) fail("认证范围请复核");
    if (
      /\{\{site\.|\{(?:name|value|product|year|page|label|booth)\}/.test(
        target.all,
      )
    )
      fail("变量未替换");
    const copied = [...target.text, ...target.attrs].find(
      (s) => long.has(s) && !/^\/blog\/(?:page\/\d+\/)?$/.test(path),
    );
    if (copied) fail("未翻译 " + copied.slice(0, 100));
  }
}
console.log(
  "多语言逐页核对 " +
    enFiles.length +
    " × " +
    markets.length +
    "，发现 " +
    issues.length +
    " 项问题",
);
if (issues.length) {
  issues.forEach((v) => console.error(v));
  process.exitCode = 1;
}
