import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { APIRoute } from "astro";
import { reviewBuild } from "../../../../lib/catalog-models";

const folder = "docs/reviews/M32/main-photos";

export async function getStaticPaths() {
  if (!reviewBuild(process.env)) return [];
  const files = await readdir(join(folder, "media"));
  return ["index.html", ...files.map((name) => "media/" + name)].map(
    (file) => ({
      params: { file },
      props: { file },
    }),
  );
}

export const GET: APIRoute = async ({ props }) => {
  const file = props.file as string;
  const contentType = file.endsWith(".html")
    ? "text/html; charset=utf-8"
    : file.endsWith(".jpg")
      ? "image/jpeg"
      : file.endsWith(".png")
        ? "image/png"
        : "image/webp";
  return new Response(new Uint8Array(await readFile(join(folder, file))), {
    headers: {
      "Content-Type": contentType,
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
