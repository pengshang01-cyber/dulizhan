import { posix } from "node:path";
import { strFromU8, strToU8, type Unzipped } from "fflate";

function attribute(tag: string, name: string) {
  const match = new RegExp("\\s" + name + "\\s*=\\s*([\"'])(.*?)\\1").exec(tag);
  return match?.[2]?.replace(
    /&(?:amp|quot|apos|lt|gt);/g,
    (s) =>
      ({
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&apos;": "'",
      })[s] ?? s,
  );
}

export function sheetParts(files: Unzipped) {
  const links = new Map<string, string>();
  for (const [tag] of strFromU8(files["xl/_rels/workbook.xml.rels"]).matchAll(
    /<(?:[\w.-]+:)?Relationship\b[^>]*>/g,
  )) {
    const id = attribute(tag, "Id"),
      target = attribute(tag, "Target");
    if (id && target && attribute(tag, "Type")?.endsWith("/worksheet")) {
      links.set(
        id,
        target.startsWith("/")
          ? target.slice(1)
          : posix.normalize(posix.join("xl", target)),
      );
    }
  }
  const parts = new Map<string, string>();
  for (const [tag] of strFromU8(files["xl/workbook.xml"]).matchAll(
    /<(?:[\w.-]+:)?sheet\b[^>]*>/g,
  )) {
    const name = attribute(tag, "name"),
      id = attribute(tag, "[\\w.-]+:id"),
      part = id && links.get(id);
    if (name && part && files[part]) parts.set(name, part);
  }
  return parts;
}

function columnIndex(column: string) {
  return [...column].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0);
}
export function columnLetter(index: number) {
  let value = index + 1,
    label = "";
  while (value > 0) {
    value--;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }
  return label;
}

// Change only status cells. Excel and WPS may use different namespace prefixes
// and omit a cell entirely after the operator clears it.
export function replaceStatuses(
  files: Unzipped,
  part: string,
  column: string,
  updates: Map<number, string>,
) {
  let written = 0;
  const sheet = strFromU8(files[part]).replace(
    /<((?:[\w.-]+:)?row)\b([^>]*?)(?<!\/)>([\s\S]*?)<\/\1>/g,
    (whole, tag: string, attrs: string, body: string) => {
      const row = Number(attribute(" " + attrs, "r")),
        text = updates.get(row);
      if (text === undefined) return whole;
      const target = column + row,
        pre = tag.slice(0, -3);
      const safe = text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      const value =
        "<" +
        pre +
        "is><" +
        pre +
        't xml:space="preserve">' +
        safe +
        "</" +
        pre +
        "t></" +
        pre +
        "is>";
      const cell = (a: string) =>
        "<" + pre + "c" + a + ' t="inlineStr">' + value + "</" + pre + "c>";
      let found = false,
        at = body.length;
      const changed = body.replace(
        /<((?:[\w.-]+:)?c)\b([^>]*?)(?:\s*\/>|>([\s\S]*?)<\/\1>)/g,
        (
          item: string,
          _tag: string,
          a: string,
          _contents: string,
          offset: number,
        ) => {
          const address = attribute(" " + a, "r") ?? "";
          if (address !== target) {
            if (columnIndex(address.replace(/\d+$/, "")) > columnIndex(column))
              at = Math.min(at, offset);
            return item;
          }
          found = true;
          return cell(a.replace(/\s+t\s*=\s*(["']).*?\1/, ""));
        },
      );
      written++;
      const added = found
        ? changed
        : body.slice(0, at) + cell(' r="' + target + '"') + body.slice(at);
      return "<" + tag + attrs + ">" + added + "</" + tag + ">";
    },
  );
  if (written !== updates.size)
    throw new Error("找不到要更新的行，请核对清单。");
  files[part] = strToU8(sheet);
}
