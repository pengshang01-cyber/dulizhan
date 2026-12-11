import type { GetStaticPaths } from "astro";
import { getProducts, getVisibleCategories } from "./products";
import { relatedProducts } from "./related-products";
export const getCategoryPaths = (async () => {
  const products = await getProducts();
  return (await getVisibleCategories()).map((category) => ({
    params: { category: category.id },
    props: {
      category,
      products: products.filter(({ data }) => data.category === category.id),
    },
  }));
}) satisfies GetStaticPaths;
export const getProductPaths = (async () => {
  const products = await getProducts();
  return products.map((product) => ({
    params: { category: product.data.category, slug: product.data.slug },
    props: {
      product,
      related: relatedProducts(product, products),
      matchingLid: products.find(
        (item) =>
          item !== product && item.data.slug === product.data.matchingLid,
      ),
      matchingCups: products.filter(
        (item) =>
          item !== product && item.data.matchingLid === product.data.slug,
      ),
    },
  }));
}) satisfies GetStaticPaths;
