export type CatalogVariant = {
  id: string;
  label: { en: string; zh: string };
  url: string;
  modelLevel: "rough" | "standard" | "refined";
};
export function catalogChoices(
  variants: CatalogVariant[],
  showRough = false,
  review = false,
) {
  return variants.filter(
    (v) =>
      v.modelLevel === "standard" ||
      (v.modelLevel === "rough" && (showRough || review)),
  );
}
export function reviewBuild(env: Record<string, string | undefined>) {
  return (
    env.WORKERS_CI_BRANCH === "m31-all-3d-models" ||
    (env.MODEL_REVIEW_BUILD === "1" && !env.WORKERS_CI)
  );
}
