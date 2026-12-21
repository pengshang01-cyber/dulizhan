import { readFileSync, readdirSync } from "node:fs";
import { hasPlaceholder } from "../../src/lib/placeholders.ts";

type Phrase = { en: string; zh: string; field: string; file: string };
export function sources() {
  const result = new Map<string, Phrase>();
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
  const ui = read("src/i18n/en.json"),
    zh = read("src/i18n/zh.json");
  for (const [key, value] of Object.entries(ui)) {
    if (typeof value === "string" && !key.startsWith("country."))
      result.set("@" + key, {
        en: value,
        zh: zh[key] ?? "",
        field: key,
        file: "src/i18n/en.json",
      });
  }
  function visit(node: unknown, file: string, field: string) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, file, field);
      return;
    }
    if ("en" in node && typeof node.en === "string") {
      const en = node.en;
      if (en.trim() && !hasPlaceholder(en) && !result.has(en))
        result.set(en, {
          en,
          zh: "zh" in node && typeof node.zh === "string" ? node.zh : "",
          field,
          file,
        });
      return;
    }
    for (const [key, value] of Object.entries(node)) visit(value, file, key);
  }
  const listed = new Set<string>();
  for (const dir of [
    "src/content/products",
    "src/content/categories",
    "src/data",
    "data/product-specs",
    "data/product-specs/catalog",
  ]) {
    for (const name of readdirSync(dir).sort()) {
      if (
        !name.endsWith(".json") ||
        name === "schema.json" ||
        (dir.startsWith("data/") && !listed.has(name))
      )
        continue;
      const file = dir + "/" + name,
        data = read(file);
      if (data.draft) continue;
      if (dir === "src/content/products") listed.add(name);
      visit(data, file, "");
    }
  }
  for (const stat of read("src/data/site.json").stats)
    if (stat.valueZh)
      result.set(stat.value, {
        en: stat.value,
        zh: stat.valueZh,
        file: "src/data/site.json",
        field: "stats",
      });
  return result;
}

// 繁体文案按简体原句去重，避免英文相同但中文不同的两条资料互相覆盖。
export function hantSources() {
  const source = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && v.trim() && !hasPlaceholder(v))
      source.add(v.trim());
  };
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
  for (const [key, value] of Object.entries(read("src/i18n/zh.json")))
    if (!key.startsWith("country.")) add(value);
  const visit = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    if ("zh" in v && "en" in v && !("zh-hant" in v)) add(v.zh);
    else for (const item of Object.values(v)) visit(item);
  };
  const hidden = new Set<string>();
  for (const dir of [
    "src/content/products",
    "src/content/categories",
    "src/content/blog",
    "src/data",
    "data/product-specs",
    "data/product-specs/catalog",
  ]) {
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith(".json") || name === "schema.json" || hidden.has(name))
        continue;
      const doc = read(dir + "/" + name);
      if (doc.draft) {
        if (dir === "src/content/products") hidden.add(name);
        continue;
      }
      visit(doc);
    }
  }
  for (const row of read("src/data/site.json").stats) add(row.valueZh);
  return source;
}
