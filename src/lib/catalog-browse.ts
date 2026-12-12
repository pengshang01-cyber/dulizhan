import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import source from "../../data-import/materials-source.json";
import {
  currentName,
  readMaterialBook,
} from "../../scripts/materials/source.ts";
import { getProducts } from "./products";
const materials: Record<string, string[]> = {
  greaseproof: [
    "防油纸",
    "进口本色防油纸",
    "彩色防油纸",
    "7 级防油纸",
    "蛋糕纸 / 防油纸（两种都有）",
    "硅油纸 / 防油纸（两种都能做）",
  ],
  silicone: ["硅油纸", "硅油纸 / 防油纸（两种都能做）"],
  pet: ["PET 淋膜纸", "双面 PET 淋膜纸"],
  metallic: ["单面金 PET 淋膜纸", "单面玫瑰金 PET 淋膜纸", "双面金 PET 淋膜纸"],
  foil: ["铝箔复合纸"],
  pe: [
    "PE 淋膜纸",
    "PE 淋膜口杯纸",
    "PE 淋膜口杯纸加外覆膜",
    "竹浆 / 牛皮 PE 淋膜纸",
  ],
};
export const browsePath = (key: string) => "/browse/" + key + "/";
async function collectBrowseGroups() {
  const [products, book] = await Promise.all([
    getProducts(),
    readFile(resolve("data-import", source.file)).then(readMaterialBook),
  ]);
  const rows = Map.groupBy(book.specs, (row) => currentName(row.name));
  const printable = new Set(
    book.materials
      .filter((row) => row.printable === "能印刷")
      .map((row) => row.name),
  );
  return [...Object.keys(materials), "printable", "lids", "accessories"]
    .map((id) => ({
      id,
      group: id in materials ? ("materials" as const) : ("uses" as const),
      products: products.filter(({ data }) => {
        const specs = rows.get(data.title.zh ?? "") ?? [];
        if (id === "printable")
          return specs.some((s) => printable.has(s.material));
        if (id === "lids") return data.sizes.some((s) => s.hasLid === true);
        if (id === "accessories")
          return specs.some((s) => /配套盖/.test(s.name));
        return specs.some((s) => materials[id]?.includes(s.material));
      }),
    }))
    .filter((group) => group.products.length);
}
let groups: ReturnType<typeof collectBrowseGroups> | undefined;
export function getBrowseGroups() {
  return (groups ??= collectBrowseGroups());
}
