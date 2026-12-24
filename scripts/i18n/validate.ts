import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { locales, markets, type Market } from "../../src/i18n/locales.ts";
import type { Entry } from "../../src/i18n/catalog.ts";
import { hantSources, sources } from "./source.ts";
import { traditionalIssue } from "./traditional.ts";

// Keep codes, quantities, currency and template variables exactly as supplied.
const literals =
  /\{\{site\.\w+\}\}|\{\w+\}|(?<![A-Za-z])(?:Junbeili|PE|PET|PFAS|FSC|SGS|FDA|LFGB|PDF|JPG|CMYK|PNG|SVG|3D|FOB|EXW|CIF|MOQ|USD|CNY|WeChat|WhatsApp|AI|ISO|EPS|PSD|CDR|OPP|Pantone|GB|WebGL|Illustrator|QR|ODM|OEM|Turnstile|DHL|FedEx|Google|GA4|RMB|YouTube)(?![A-Za-z])|\d+(?:[.,]\d+)*/g;
export const prohibited =
  /\bEUDR\b|(?:全部|所有|全系列)(?:產品|产品)(?:均|皆|全都|都)?(?:通過|通过)|不含\s*PFAS|FSC\s*(?:認證產品|认证产品)|全系列.{0,8}未檢出|FDA[- ]?(?:approved|certified|zertifiziert|aprobado|agréé|aprovado)|(?:certificaci[oó]n|certificad[ao]s?|certification|approuv[ée]s?|homologu[ée]s?|aprobado|certificação|aprovado|zugelassen|одобрен[оа]?|сертификаци[яи]|معتمد|شهادة)\s+(?:(?:por|de|par|pela|d[ae]|la|от|من|لدى)\s+){0,3}FDA\b|FDA\s*(?:认证|認證|批准)|PFAS(?:[- ]?free|[- ]?frei)|(?:all products|tous les produits|todos los productos|todos os produtos|alle produkte|все (?:продукты|товары|изделия)|جميع المنتجات|全系列|全部产品).{0,30}(?:FDA|PFAS|FSC)/iu;
function tokens(s: string) {
  return (s.replace(/\bpet-coat/g, "PET-coat").match(literals) ?? [])
    .sort()
    .join("|");
}
export function compare(row: Entry) {
  if (!row.text?.trim()) return "译文为空";
  if (tokens(row.en) !== tokens(row.text)) return "数字、代号或变量不符";
  if (prohibited.test(row.text)) return "请检查认证或检测范围";
  if (
    (row.en.match(/\b[a-z]{2,}\b/gi)?.length ?? 0) >= 7 &&
    row.en === row.text &&
    !row.en.includes("Junbeili Paper Products Co.")
  )
    return "整句仍是英文";
  return "";
}
function validateTraditional() {
  const issues: string[] = [];
  const source = hantSources();
  const { entries } = JSON.parse(
    readFileSync("src/i18n/zh-hant.json", "utf8"),
  ) as { entries: { zh: string; text: string }[] };
  const seen = new Set<string>();
  for (const { zh, text } of entries) {
    const reason = seen.has(zh)
      ? "重复"
      : !source.has(zh)
        ? "原文已改动"
        : !text?.trim()
          ? "缺译"
          : tokens(zh) !== tokens(text)
            ? "数字、代号或变量不符"
            : prohibited.test(text)
              ? "请检查认证范围"
              : traditionalIssue(text, zh);
    if (reason) issues.push("繁体 " + reason + " " + zh.slice(0, 60));
    seen.add(zh);
  }
  for (const s of source)
    if (!seen.has(s)) issues.push("繁体 缺译 " + s.slice(0, 60));
  // 额外的搜索文案和采购问答不经过界面词条，标题、说明和嵌套问答都要检查。
  for (const file of ["search-copy.json", "guide-copy.json"]) {
    const copy = JSON.parse(readFileSync("src/i18n/" + file, "utf8"))[
      "zh-hant"
    ];
    if (!copy) issues.push(file + " 缺少繁体文案");
    JSON.stringify(copy, (key, value) => {
      if (typeof value === "string") {
        const issue = traditionalIssue(value);
        if (issue) issues.push(file + " " + key + " " + issue);
      }
      return value;
    });
  }
  const marks = (s: string) =>
    JSON.stringify([tokens(s), s.match(/\{\{[^}]+\}\}|\]\([^)]+\)/g)]);
  for (const f of readdirSync("src/content/blog").filter((f) =>
    f.endsWith(".json"),
  )) {
    const post = JSON.parse(readFileSync("src/content/blog/" + f, "utf8"));
    if (post.draft) continue;
    const wording =
      traditionalIssue(post.bodyHant ?? "", post.bodyZh) ||
      traditionalIssue(post.coverAlt?.["zh-hant"] ?? "", post.coverAlt?.zh);
    if (wording) issues.push(f + " " + wording);
    if (
      post.bodyZh?.trim() &&
      (!post.bodyHant?.trim() ||
        marks(post.bodyZh) !== marks(post.bodyHant) ||
        prohibited.test(post.bodyHant))
    )
      issues.push("繁体 博客正文、链接或数字请核对 " + f);
    for (const l of locales)
      if (!post.coverAlt?.[l]?.trim() || post.coverAlt[l] === post.title[l])
        issues.push(l + " 请填写封面图说明 " + f);
  }
  return issues;
}
export function validateLocales(
  selected: readonly Market[] = markets,
  includeTraditional = true,
) {
  const original = sources();
  const issues: string[] = includeTraditional ? validateTraditional() : [];
  for (const lang of selected) {
    const { entries } = JSON.parse(
      readFileSync("src/i18n/markets/" + lang + ".json", "utf8"),
    ) as { entries: Entry[] };
    const seen = new Set<string>();
    for (const row of entries) {
      const key = row.id ? "@" + row.id : row.en;
      const source = original.get(key);
      const reason = seen.has(key)
        ? "翻译重复"
        : !source
          ? "旧原文已移除或改写"
          : source.en !== row.en || source.zh !== (row.zh ?? "")
            ? "原文已变、译文待核对"
            : compare(row);
      if (reason)
        issues.push([lang, reason, source?.file, key.slice(0, 110)].join(" "));
      seen.add(key);
    }
    for (const [key, source] of original)
      if (!seen.has(key))
        issues.push([lang, "缺译", source.file, key.slice(0, 110)].join(" "));
  }
  return issues;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const selected = markets.filter(
    (lang) => process.argv.length === 2 || process.argv.slice(2).includes(lang),
  );
  const includeTraditional =
    process.argv.length === 2 || process.argv.slice(2).includes("zh-hant");
  if (!selected.length && !includeTraditional)
    throw new Error("请选择要检查的语言");
  const issues = validateLocales(selected, includeTraditional);
  issues.forEach((issue) => console.error(issue));
  console.log(
    [...selected, ...(includeTraditional ? ["zh-hant"] : [])].join(", ") +
      " · " +
      (selected.length ? sources().size : 0) +
      " 条英文原文，" +
      (includeTraditional ? hantSources().size : 0) +
      " 条简体原文，" +
      issues.length +
      " 项待处理",
  );
  if (issues.length) process.exitCode = 1;
}
