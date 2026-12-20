import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { markets, type Market } from "../../src/i18n/locales.ts";
import type { Entry } from "../../src/i18n/catalog.ts";
import { sources } from "./source.ts";

// Keep codes, quantities, currency and template variables exactly as supplied.
const literals =
  /\{\{site\.\w+\}\}|\{\w+\}|(?<![A-Za-z])(?:Junbeili|PE|PET|PFAS|FSC|SGS|FDA|LFGB|PDF|JPG|CMYK|PNG|SVG|3D|FOB|EXW|CIF|MOQ|USD|CNY|WeChat|WhatsApp|AI|ISO|EPS|PSD|CDR|OPP|Pantone|GB|WebGL|Illustrator|QR|ODM|OEM|Turnstile|DHL|FedEx|Google|GA4|RMB|YouTube)(?![A-Za-z])|\d+(?:[.,]\d+)*/g;
export const prohibited =
  /\bEUDR\b|FDA[- ]?(?:approved|certified|zertifiziert|aprobado|agréé|aprovado)|(?:certificaci[oó]n|certificad[ao]s?|certification|approuv[ée]s?|homologu[ée]s?|aprobado|certificação|aprovado|zugelassen|одобрен[оа]?|сертификаци[яи]|معتمد|شهادة)\s+(?:(?:por|de|par|pela|d[ae]|la|от|من|لدى)\s+){0,3}FDA\b|FDA\s*(?:认证|認證|批准)|PFAS(?:[- ]?free|[- ]?frei)|(?:all products|tous les produits|todos los productos|todos os produtos|alle produkte|все (?:продукты|товары|изделия)|جميع المنتجات|全系列|全部产品).{0,30}(?:FDA|PFAS|FSC)/iu;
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
export function validateLocales(selected: readonly Market[] = markets) {
  const original = sources();
  const issues: string[] = [];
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
  if (!selected.length) throw new Error("请选择要检查的语言");
  const issues = validateLocales(selected);
  issues.forEach((issue) => console.error(issue));
  console.log(
    selected.join(", ") +
      " · " +
      sources().size +
      " 条原文，" +
      issues.length +
      " 项待处理",
  );
  if (issues.length) process.exitCode = 1;
}
