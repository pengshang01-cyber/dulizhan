export type CatalogVariant = {
  id: string;
  label: { en: string; zh: string };
  url: string;
  modelReviewHold?: string;
  pleatPlan?: {
    hasSizeEvidence: boolean;
    count: number;
    sourceKind: string;
    group: string;
  };
  printExample?: { basePaper: string; side: string };
  photoModel?: { photo: string; count: number; iou: number };
  rimWaves?: { count: number };
  form?: string;
  listedMm?: { topDiameter?: number };
  modelLevel: "rough" | "standard" | "refined";
};
export function catalogChoices(
  variants: CatalogVariant[],
  showRough = false,
  review = false,
) {
  return variants.filter(
    (v) =>
      (!v.modelReviewHold || review) &&
      ((v.modelLevel === "standard" &&
        (v.pleatPlan?.hasSizeEvidence !== false || review)) ||
        (v.modelLevel === "refined" && v.url.startsWith("/models/catalog/")) ||
        (v.modelLevel === "rough" && (showRough || review))),
  );
}
export function reviewBuild(env: Record<string, string | undefined>) {
  return (
    env.WORKERS_CI_BRANCH === "m31-all-3d-models" ||
    (env.MODEL_REVIEW_BUILD === "1" && !env.WORKERS_CI)
  );
}
