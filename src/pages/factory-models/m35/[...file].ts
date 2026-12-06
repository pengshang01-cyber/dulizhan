import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { APIRoute } from "astro";

const folder = "docs/reviews/M35";
const contentTypes: Record<string, string> = {
  html: "text/html; charset=utf-8",
  json: "application/json; charset=utf-8",
  jpg: "image/jpeg",
  webp: "image/webp",
};

export async function getStaticPaths() {
  const preview =
    process.env.WORKERS_CI_BRANCH === "m35-earlier-photos-mainimages";
  const local =
    process.env.MODEL_REVIEW_BUILD === "1" && !process.env.WORKERS_CI;
  if (!preview && !local) return [];
  return (await readdir(folder))
    .filter(
      (file) =>
        file === "review.html" ||
        file === "measurements.json" ||
        file.endsWith(".webp"),
    )
    .map((file) => ({
      params: { file: file === "review.html" ? "index.html" : file },
      props: { file },
    }));
}

export const GET: APIRoute = async ({ props }) => {
  const file = props.file as string;
  const content = await readFile(join(folder, file));
  return new Response(new Uint8Array(content), {
    headers: {
      "Content-Type": contentTypes[file.split(".").at(-1)!]!,
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
