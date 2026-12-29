// 只推荐同一采购问题的下一步。已在正文提过的文章无需重复推荐。
const pairs = [
  ["air-fryer-liners-shapes-parchment-foil", "air-fryer-paper-liner-safety"],
  [
    "bakery-packaging-packs-and-carton-counts",
    "reduce-shipping-damage-to-bakery-packaging",
  ],
  [
    "baking-cup-papers-and-weights-explained",
    "baking-parchment-sheets-or-rolls",
  ],
  ["baking-cups-stock-or-made-to-order", "import-baking-packaging-from-china"],
  [
    "baking-parchment-sheets-or-rolls",
    "basque-cheesecake-liner-size-and-height",
  ],
  ["cake-boards-and-dessert-cards-buyers-guide", "how-to-choose-a-cake-box"],
  ["chiffon-paper-mould-size-and-use", "how-to-choose-a-cake-box"],
  [
    "choose-tulip-cup-paper-size-and-stock",
    "tulip-lotus-flame-or-scalloped-baking-cups",
  ],
  ["cupcake-liner-sizes-chart", "greaseproof-vs-standard-cupcake-liners"],
  [
    "cupcake-liners-rolled-rim-or-molded-cups",
    "molded-baking-cups-sizes-and-finishes",
  ],
  [
    "custom-printed-baking-cups-from-artwork-to-delivery",
    "printed-cupcake-liner-minimum-order-lead-time",
  ],
  [
    "how-rolled-rim-baking-cups-stand-up",
    "cupcake-liners-rolled-rim-or-molded-cups",
  ],
  ["how-to-choose-a-cake-box", "match-cake-boards-to-cake-boxes"],
  ["import-baking-packaging-from-china", "verify-a-baking-cup-factory"],
  [
    "pet-coated-or-uncoated-baking-cups",
    "pet-coated-baking-cup-shapes-and-sizes",
  ],
  [
    "printed-cupcake-liners-artwork-and-folds",
    "which-side-of-a-baking-cup-is-printed",
  ],
  ["read-food-contact-reports-for-paper-cups", "verify-a-baking-cup-factory"],
] as const;

export function relatedGuides<T extends { id: string }>(
  id: string,
  published: readonly T[],
  html: string,
  href: (slug: string) => string,
) {
  const topics = new Set<string>(
    pairs.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : [])),
  );
  return published.filter(
    (post) => topics.has(post.id) && !html.includes(`href="${href(post.id)}"`),
  );
}
