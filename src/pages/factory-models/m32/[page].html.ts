import type { APIRoute } from "astro";
import { readFile } from "node:fs/promises";
import { reviewBuild } from "../../../lib/catalog-models";

export function getStaticPaths() {
  return reviewBuild(process.env) ? [{ params: { page: "index" } }] : [];
}

export const GET: APIRoute = async () =>
  new Response(await readFile("docs/reviews/M32/review.html", "utf8"), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
