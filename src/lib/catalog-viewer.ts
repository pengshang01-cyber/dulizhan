import type { ModelStudio } from "./model-studio";

// 只为工厂逐款通过的圆杯用看样时的侧光和起始角度。
const reviewedRims = new Set([
  "/models/catalog/pet-coated-round-rolled-rim-baking-cups/3830.glb",
  "/models/catalog/pet-coated-round-rolled-rim-baking-cups/4435.glb",
  "/models/catalog/pet-coated-round-rolled-rim-baking-cups/6040.glb",
  "/models/catalog/pet-coated-round-rolled-rim-baking-cups/8928.glb",
  "/models/catalog/greaseproof-round-rolled-rim-baking-cups/3830.glb",
  "/models/catalog/greaseproof-round-rolled-rim-baking-cups/4435.glb",
  "/models/catalog/greaseproof-round-rolled-rim-baking-cups/6040.glb",
  "/models/catalog/single-sided-gold-round-rolled-rim-cups/3830.glb",
  "/models/catalog/single-sided-gold-round-rolled-rim-cups/4435.glb",
  "/models/catalog/single-sided-gold-round-rolled-rim-cups/5039.glb",
  "/models/catalog/single-sided-gold-round-rolled-rim-cups/6040.glb",
  "/models/catalog/single-sided-gold-round-rolled-rim-cups/44x35-mm-top-58-mm.glb",
  "/models/catalog/single-sided-gold-round-rolled-rim-cups/50x39-mm-top-68-mm.glb",
  "/models/catalog/double-sided-gold-round-rolled-rim-cups/3830.glb",
  "/models/catalog/double-sided-gold-round-rolled-rim-cups/4435.glb",
  "/models/catalog/double-sided-gold-round-rolled-rim-cups/6040.glb",
]);

// 只为逐款通过的金色方杯调整初始角度和灯光。
const reviewedGoldSquares = new Set([
  "/models/catalog/single-sided-gold-square-rolled-rim-cups/65x65x35-mm.glb",
  "/models/catalog/double-sided-gold-square-rolled-rim-cups/65x65x35-mm.glb",
]);

export function setupCatalogViewer(root: HTMLElement) {
  const items = root.querySelector<HTMLSelectElement>("[data-model-choices]")!,
    open = root.querySelector<HTMLButtonElement>("[data-catalog-open]")!;
  const stage = root.querySelector<HTMLElement>("[data-catalog-stage]")!,
    canvas = stage.querySelector("canvas")!,
    status = root.querySelector<HTMLElement>("[data-model-status]")!,
    sizeNote = root.querySelector<HTMLElement>("[data-size-note-output]")!;
  const review = new URLSearchParams(location.search).get("model-review");
  if (review && root.dataset.reviewOptions) {
    const extra = JSON.parse(root.dataset.reviewOptions) as {
      id: string;
      url: string;
      label: string;
      note: string;
    }[];
    for (const v of extra) {
      const option = new Option(v.label, v.url, false, v.id === review);
      option.dataset.sizeNote = v.note;
      items.add(option);
    }
    root.hidden = false;
    root.querySelector<HTMLElement>("[data-review-label]")!.hidden = false;
  }
  function updateSizeNote() {
    const note = items.selectedOptions[0]?.dataset.sizeNote ?? "";
    sizeNote.textContent = note;
    sizeNote.hidden = !note;
  }
  updateSizeNote();
  let studio: ModelStudio | undefined,
    sequence = 0;
  async function show() {
    const request = ++sequence;
    open.disabled = true;
    root.dataset.catalogState = "loading";
    status.textContent = root.dataset.loading ?? "";
    try {
      const { createStudio } = await import("./model-studio");
      if (request !== sequence || !root.isConnected) return;
      stage.hidden = false;
      studio ??= createStudio(canvas);
      const finish = reviewedGoldSquares.has(items.value)
        ? "reviewed-gold-square"
        : reviewedRims.has(items.value)
          ? "reviewed-rim"
          : items.selectedOptions[0]?.dataset.whitePrint === "true"
            ? "white-print"
            : undefined;
      const [loaded, lid] = await Promise.all([
        studio.load(items.value, undefined, finish),
        items.value.startsWith("/models/catalog/rectangular-paper-box-lids/") ||
        items.value.startsWith("/models/catalog/square-paper-box-lids/")
          ? import("./clear-box-lid")
          : undefined,
      ]);
      if (!loaded || request !== sequence) return;
      lid?.lightClearLid(studio);
      open.hidden = true;
      status.textContent = "";
      root.dataset.catalogState = "ready";
      canvas.focus({ preventScroll: true });
    } catch {
      if (request !== sequence) return;
      studio?.dispose();
      studio = undefined;
      stage.hidden = true;
      open.hidden = false;
      root.dataset.catalogState = "error";
      status.textContent = root.dataset.error ?? "";
    } finally {
      if (request === sequence) open.disabled = false;
    }
  }
  open.addEventListener("click", () => void show());
  items.addEventListener("change", () => {
    updateSizeNote();
    if (studio || root.dataset.catalogState === "loading") void show();
  });
  stage.addEventListener("click", (e) => {
    const op = (e.target as Element).closest<HTMLButtonElement>("[data-action]")
      ?.dataset.action;
    if (op === "reset") studio?.reset();
    else if (op === "in" || op === "out")
      studio?.zoom(op === "in" ? 1 / 1.16 : 1.16);
  });
  window.addEventListener(
    "pagehide",
    (e) => {
      if (!e.persisted) {
        sequence++;
        studio?.dispose();
      }
    },
    { once: true },
  );
}
