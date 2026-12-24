import { readFileSync, readdirSync } from "node:fs";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import {
  locales,
  markets,
  tags,
  alternateTags,
} from "../../src/i18n/locales.ts";
import { localePath, unlocalizedPath } from "../../src/i18n/routing.ts";
import { prohibited, validateLocales } from "./validate.ts";
import { traditionalIssue } from "./traditional.ts";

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
function extract(file: string, skipBowlGuide = false) {
  const text: string[] = [],
    attrs: string[] = [],
    labels: string[] = [],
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
      // 纸碗采购说明仅在中英文展示。繁简逐项对照，其他市场比较共同的页面内容。
      if (skipBowlGuide && "data-bowl-guide" in a) return;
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
      if (
        n.tagName === "meta" &&
        /^(?:description|(?:og|twitter):(title|description))$/.test(
          a.name ?? a.property,
        )
      )
        labels.push(a.content);
      if (a["aria-label"]) labels.push(a["aria-label"]);
      if (a.title) labels.push(a.title);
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
  return { text, attrs, all, labels, index, alts, links, lang, dir };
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
    !/^(?:zh-hant|zh|es|fr|de|pt|ru|ar|styleguide)\//.test(p) &&
    (!/^blog\/[^/]+/.test(p) ||
      /^blog\/(?:index\.html|page\/|exhibitions\/)/.test(p)),
);
for (const file of enFiles) {
  const original = extract(
    file,
    file === "products/paper-bowls-trays/index.html",
  );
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
      if (
        alternateTags(code).some(
          (tag) => target.alts.get(tag) !== localePath(path, code),
        )
      )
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
const simplified = html.filter((p) => p.startsWith("zh/"));
for (const file of simplified) {
  const route = canonicalName(file);
  const base = unlocalizedPath(route);
  const targetFile = "zh-hant/" + file.slice(3);
  if (!html.includes(targetFile)) {
    issues.push("缺少繁体页面 " + route);
    continue;
  }
  const hans = extract(file);
  const hant = extract(targetFile);
  const fail = (s: string) => issues.push(canonicalName(targetFile) + " " + s);
  if (hans.lang !== tags.zh || hant.lang !== tags["zh-hant"])
    fail("中文语言标记错误");
  if (
    hant.index !== hans.index ||
    hant.index !== urls.has(canonicalName(targetFile))
  )
    fail("网站地图或收录不符");
  for (const doc of [hans, hant, extract(file.slice(3))]) {
    for (const l of ["en", "zh", "zh-hant"] as const)
      for (const tag of alternateTags(l))
        if (doc.alts.get(tag) !== localePath(base, l))
          fail("缺少对应语言 " + tag);
    if (doc.alts.get("x-default") !== base) fail("默认网址错误");
  }
  const a = facts(hans.all),
    b = facts(hant.all);
  const lost = minus(a, b),
    added = minus(b, a);
  if (lost.length || added.length)
    fail(
      "数字或编号不符 -" +
        lost.slice(0, 5).join(" ") +
        " +" +
        added.slice(0, 5).join(" "),
    );
  // 繁体网页沿用海外版目录与设计模板，文章本身有繁体版。
  const expectedLinks = hans.links.map((path) =>
    path.replace(
      /^(\/(?:catalog|product-media)\/.+)-zh\.(pdf|svg)$/,
      "$1-en.$2",
    ),
  );
  if (
    minus(expectedLinks, hant.links).length ||
    minus(hant.links, expectedLinks).length
  )
    fail("站内链接不符");
  if (
    /\{\{(?:site|report)\.|\{(?:name|value|product|year|page|label|booth)\}/.test(
      hant.all,
    )
  )
    fail("变量未替换");
  for (const name of [
    "上海赛威认证有限公司",
    "精准通检测认证（广东）有限公司",
    "SAI Global",
    "SGS",
    "Soar Testing Certification (GuangDong)",
    "Junbeili",
  ]) {
    if (hans.all.includes(name) && !hant.all.includes(name))
      fail("品牌或机构名称不符 " + name);
  }
  const wording = traditionalIssue([hant.all, ...hant.labels].join("\n"));
  if (wording) fail(wording);
  if (base === "/" && !hant.all.includes("2012")) fail("开厂年份不符");
  const hasTemperature = /200\s*(?:°\s*C|℃)|392\s*°\s*F/.test(hant.all);
  const sixCups =
    /^\/products\/pet-coated-baking-cups\/(?:pet-coated-(?:boat|leaf|rectangular|round|square|triangular)-cups\/)?$/.test(
      base,
    );
  const comparison =
    base === "/blog/pet-coated-or-uncoated-baking-cups/" &&
    /僅適用於[\s\S]{0,40}圓形、正方形、長方形、三角形、樹葉形和船型六款/.test(
      hant.all,
    );
  if (
    hasTemperature !== (sixCups || comparison) ||
    (hasTemperature && !/30\s*分鐘/.test(hant.all))
  )
    fail("淋膜纸杯使用范围错误");
}
// 纸碗和餐盒统一用 PE 淋膜纸。其他产品仍可使用口杯纸。
const cupstock =
  /口杯[纸紙]|cupstock|cartulina para vasos|carton pour gobelets|Becherkarton|papel-cartão para copos|картон[а]? для стаканов|ورق أكواب مقوى/iu;
const bowlLink = "/products/paper-bowls-trays/round-paper-bowls/";
const bowlWeight = /\b280\s*(?:g\/m²|г\/м²|غ\/م²)/u;
for (const locale of locales) {
  for (const path of [
    bowlLink,
    "/products/paper-bowls-trays/octagonal-paper-bowls/",
    "/products/paper-bowls-trays/boat-shaped-paper-trays/",
    "/products/paper-bowls-trays/paper-barbecue-trays/",
    "/products/paper-bowls-trays/",
    "/faq/",
  ]) {
    const file = localePath(path, locale).slice(1) + "index.html";
    if (!html.includes(file)) {
      issues.push("找不到 " + file);
      continue;
    }
    const text = extract(file).all;
    if (cupstock.test(text)) issues.push(file + " 纸碗材料仍写作口杯纸");
    if (!bowlWeight.test(text) || /\b260\s*(?:g\/m²|г\/м²|غ\/م²)/u.test(text))
      issues.push(file + " 请核对圆形纸碗的克重");
  }
}
const bowlLine = read("llms.txt")
  .split("\n")
  .find((line) => line.includes(bowlLink));
if (
  !bowlLine ||
  !bowlWeight.test(bowlLine) ||
  !bowlLine.includes("PE-coated paper") ||
  !["4", "5", "6", "7", "8"].every((size) => bowlLine.includes(size + " in"))
)
  issues.push("llms.txt 请核对圆形纸碗五个规格、用纸和克重");
console.log("简繁逐页核对 " + simplified.length + " 对");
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
