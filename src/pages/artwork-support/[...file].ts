import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { APIRoute } from "astro";
const root = dirname(
  createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
);
export async function getStaticPaths() {
  const paths = [];
  for (const dir of ["cmaps", "standard_fonts", "iccs", "wasm"]) {
    for (const file of await readdir(join(root, dir))) {
      if (file.toLowerCase().includes("quickjs")) continue;
      if (
        /\.(bcmap|pfb|ttf|otf|icc|wasm|js)$/.test(file) ||
        file.startsWith("LICENSE")
      )
        paths.push({ params: { file: dir + "/" + file } });
    }
  }
  return paths;
}
export const GET: APIRoute = async ({ params }) => {
  const file = params.file!;
  const bytes = await readFile(join(root, file));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": file.endsWith(".wasm")
        ? "application/wasm"
        : file.endsWith(".js")
          ? "text/javascript"
          : "application/octet-stream",
    },
  });
};
