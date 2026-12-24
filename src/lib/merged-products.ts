const aliases = new Map([
  [
    "greaseproof-tulip-baking-cups",
    { category: "tulip-shaped-baking-cups", slug: "tulip-baking-cups" },
  ],
  [
    "coated-round-cups",
    { category: "pet-coated-baking-cups", slug: "pet-coated-round-cups" },
  ],
  [
    "coated-boat-cups",
    { category: "pet-coated-baking-cups", slug: "pet-coated-boat-cups" },
  ],
]);

export function currentProductSlug(slug: string): string {
  return aliases.get(slug)?.slug ?? slug;
}

export function mergedProductPath(path: string): string | undefined {
  const hit =
    /^(\/(?:zh-hant|zh|es|fr|de|pt|ru|ar))?\/products\/([^/]+)\/([^/]+)\/?$/.exec(
      path,
    );
  if (!hit) return;
  const [, prefix = "", category, slug] = hit;
  const parent = prefix + "/products/" + category + "/";
  if (
    category === "cake-boxes" &&
    (slug === "window-cake-boxes" || slug === "mini-rectangular-paper-boxes")
  )
    return parent;
  const target = aliases.get(slug!);
  if (target && target.category === category) return parent + target.slug + "/";
}
