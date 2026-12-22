const aliases = new Map([
  ["coated-round-cups", "pet-coated-round-cups"],
  ["coated-boat-cups", "pet-coated-boat-cups"],
]);

export function currentProductSlug(slug: string): string {
  return aliases.get(slug) ?? slug;
}

export function mergedProductPath(path: string): string | undefined {
  const retired =
    /^(\/(?:zh-hant|zh|es|fr|de|pt|ru|ar))?\/products\/cake-boxes\/window-cake-boxes\/?$/.exec(
      path,
    );
  if (retired) return (retired[1] ?? "") + "/products/cake-boxes/";
  const hit =
    /^(\/(?:zh-hant|zh|es|fr|de|pt|ru|ar))?\/products\/pet-coated-baking-cups\/([^/]+)\/?$/.exec(
      path,
    );
  if (!hit) return;
  const slug = aliases.get(hit[2]!);
  if (slug) return `${hit[1] ?? ""}/products/pet-coated-baking-cups/${slug}/`;
}
