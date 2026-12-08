/** A shared product URL can open a specific photographed size or finish. */
export function selectLinkedPhoto(gallery: HTMLElement) {
  const view = new URLSearchParams(window.location.search).get("view");
  if (!view) return;
  const button = Array.from(
    gallery.querySelectorAll<HTMLButtonElement>("[data-photo-view]"),
  ).find((item) => item.dataset.photoView === view);
  button?.click();
}
