export function modelPosterPaths(slug: string) {
  return ["m21", "m19"].map(
    (version) => `/src/assets/images/products/${version}/${slug}/poster.webp`,
  );
}
