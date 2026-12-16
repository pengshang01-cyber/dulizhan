import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import rawSite from "../data/site.json";
import { siteSchema } from "./site";

type Field = {
  name: string;
  label: string;
  description?: string;
  type: string;
  list?: boolean | object;
  fields?: Field[];
  options?: { values?: (string | { value: string; label: string })[] };
};
type Menu = { name: string; fields: Field[] };

const { content }: { content: Menu[] } = parse(
  readFileSync(new URL("../../.pages.yml", import.meta.url), "utf8"),
);
const settings = content.find((menu) => menu.name === "site")!;

function checkHelp(fields: Field[], parent: string) {
  for (const field of fields) {
    const path = `${parent}.${field.name}`;
    expect(field.description, path).toMatch(/\p{Script=Han}/u);
    if (field.type === "select") {
      const values = field.options?.values ?? [];
      expect(values.length, path).toBeGreaterThan(0);
      for (const value of values) {
        if (typeof value !== "string") {
          expect(value.value, path).toBeTypeOf("string");
          expect(value.label, path).toMatch(/\p{Script=Han}/u);
        }
      }
    }
    if (field.fields) checkHelp(field.fields, path);
  }
}

// Compare the types Pages CMS writes to JSON against the actual saved fields.
function checkSavedValues(fields: Field[], record: unknown, parent: string) {
  expect(record, parent).toBeTypeOf("object");
  expect(Array.isArray(record), parent).toBe(false);
  for (const [name, value] of Object.entries(
    record as Record<string, unknown>,
  )) {
    const path = `${parent}.${name}`;
    const field = fields.find((item) => item.name === name);
    if (!field) throw Error(`网站设置的字段没有出现在后台：${path}`);
    if (field.list) expect(value, path).toBeInstanceOf(Array);
    const entries: unknown[] = field.list ? (value as unknown[]) : [value];
    for (const entry of entries) {
      switch (field.type) {
        case "object":
          checkSavedValues(field.fields ?? [], entry, path);
          break;
        case "string":
        case "select":
        case "text":
        case "image":
          expect(entry, path).toBeTypeOf("string");
          break;
        case "number":
        case "boolean":
          expect(entry, path).toBeTypeOf(field.type);
          break;
        default:
          throw Error(`请核对新字段的保存格式：${path}（${field.type}）`);
      }
    }
  }
}

describe("Pages CMS configuration", () => {
  it.each(content)(
    "gives Chinese help and valid select choices in $name",
    (menu) => {
      checkHelp(menu.fields, menu.name);
    },
  );

  it("matches the website's editable keys and the JSON types stored in the repository", () => {
    expect(settings.fields.map((field) => field.name).sort()).toEqual(
      Object.keys(siteSchema.shape).sort(),
    );
    checkSavedValues(settings.fields, rawSite, "site");
  });

  it("preserves the confirmed founding year in both languages and saves counts as numbers", () => {
    const picture = {
      image: "../assets/images/site/example.webp",
      caption: { en: "Sample" },
    };
    const saved = {
      ...rawSite,
      factoryVideoPoster: "../assets/images/site/poster.webp",
      factoryProfile: {
        areaSqM: 1.5,
        employeeCount: 1,
        productionLineCount: 1,
        exportRegions: [{ en: "Example" }],
        qualityControl: { en: "Sample" },
        tradeShowPhotos: [picture],
        clientLogos: [picture],
      },
      certificates: rawSite.certificates,
    };
    checkSavedValues(settings.fields, saved, "site");
    const readBack = siteSchema.parse(JSON.parse(JSON.stringify(saved)));
    expect(readBack.stats).toEqual(saved.stats);
    const founded = readBack.stats.filter((stat) => stat.id === "founded");
    expect(founded).toHaveLength(1);
    expect(founded[0].value).toBe("2012");
    expect(founded[0].valueZh || founded[0].value).toBe("2012");
    expect(readBack.factoryProfile).toEqual(saved.factoryProfile);
    expect(readBack.certificates).toEqual(saved.certificates);
  });
});
