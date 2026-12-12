// 按同色的图片链接名配对，不依赖图库的顺序或翻译后的色名。
export function lidPhotosByCup<T extends { src: string }>(
  views: ReadonlyArray<{
    image: T;
    viewId?: string | null;
    lidView?: "without-lid" | "with-lid" | null;
  }>,
) {
  const lids = new Map<string, T>();
  const pairs = new Map<string, T>();
  for (const view of views) {
    if (view.lidView === "with-lid" && view.viewId)
      lids.set(view.viewId, view.image);
  }
  for (const view of views) {
    if (view.lidView !== "without-lid" || !view.viewId) continue;
    const lid = lids.get(view.viewId + "-with-lid");
    if (lid) pairs.set(view.image.src, lid);
  }
  return pairs;
}

/** A shared product URL can open a specific photographed size or finish. */
export function selectLinkedPhoto(gallery: HTMLElement) {
  const view = new URLSearchParams(window.location.search).get("view");
  if (!view) return;
  const button = Array.from(
    gallery.querySelectorAll<HTMLButtonElement>("[data-photo-view]"),
  ).find((item) => item.dataset.photoView === view);
  button?.click();
}
