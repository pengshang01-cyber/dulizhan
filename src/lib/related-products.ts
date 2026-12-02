type Candidate = {
  data: {
    slug: string;
    category: string;
    sizes: ReadonlyArray<{ shape?: string }>;
    draft?: boolean;
  };
};

function shapes({ data }: Candidate): Set<string> {
  const result = new Set<string>();
  for (const { shape } of data.sizes) {
    if (!shape) continue;
    if (shape === "shaped") {
      // “异形”包含多种完全不同的外形，只用款名中明确写出的杯型匹配。
      const outline =
        /(?:^|-)(boat|leaf|flame|hexagonal|tulip|scalloped|oblong)(?:-|$)/.exec(
          data.slug,
        );
      if (outline) result.add(outline[1]);
    } else {
      // 卷纸取用时也是平纸，可与同类纸张及平片比较。
      result.add(shape === "roll" ? "sheet" : shape);
    }
  }
  return result;
}

/** Keep the catalogue's order within each group. */
export function relatedProducts<T extends Candidate>(
  product: T,
  catalog: T[],
): T[] {
  const outlines = shapes(product);
  const peers = catalog.filter(
    ({ data }) => !data.draft && data.slug !== product.data.slug,
  );
  const sameCategory = peers.filter(
    ({ data }) => data.category === product.data.category,
  );
  if (sameCategory.length >= 4) return sameCategory.slice(0, 4);
  const sameShape = peers.filter(
    (candidate) =>
      candidate.data.category !== product.data.category &&
      [...shapes(candidate)].some((shape) => outlines.has(shape)),
  );
  return [...sameCategory, ...sameShape].slice(0, 4);
}
