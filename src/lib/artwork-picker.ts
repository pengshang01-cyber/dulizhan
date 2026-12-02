import { readLogo, type LogoImage } from "./blank-canvas";
import type { openArtworkPdf } from "./pdf-artwork";

export function artworkPicker(
  dialog: HTMLDialogElement,
  label: (k: string, v?: Record<string, number>) => string,
  changed: () => void,
) {
  const wrapper = dialog.querySelector<HTMLElement>("[data-pages]")!,
    select = wrapper.querySelector("select")!,
    thumbs = wrapper.querySelector<HTMLElement>("[data-thumbs]")!;
  const note = dialog.querySelector<HTMLElement>("[data-file-note]")!;
  let pdf: Awaited<ReturnType<typeof openArtworkPdf>> | undefined,
    image: LogoImage | undefined,
    original: File | undefined;
  let version = 0,
    renderVersion = 0,
    thumbVersion = 0,
    working = false,
    pendingPixels = 0,
    selected: number | null = null,
    format: string | null = null;
  let task: Promise<void> = Promise.resolve();
  function clear() {
    version++;
    renderVersion++;
    thumbVersion++;
    working = false;
    pendingPixels = 0;
    if (pdf) void pdf.destroy().catch(() => {});
    pdf = undefined;
    image = undefined;
    original = undefined;
    selected = null;
    format = null;
    note.textContent = "";
    wrapper.hidden = true;
    thumbs.replaceChildren();
    select.replaceChildren();
    changed();
  }
  async function thumbnails() {
    const current = pdf,
      seq = ++thumbVersion;
    if (!current || wrapper.hidden) return;
    const first = Math.floor(((selected ?? 1) - 1) / 6) * 6 + 1;
    const buttons = document.createDocumentFragment();
    for (let n = first; n <= Math.min(first + 5, current.pages); n++) {
      const c = await current.thumbnail(n).catch(() => undefined);
      if (seq !== thumbVersion || current !== pdf) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.pageNumber = String(n);
      btn.setAttribute("aria-pressed", String(n === selected));
      btn.setAttribute("aria-label", label("page", { n }));
      if (c) btn.append(c);
      btn.append(String(n));
      btn.onclick = () => {
        select.value = String(n);
        select.dispatchEvent(new Event("change"));
      };
      buttons.append(btn);
    }
    const focused = document.activeElement;
    const page =
      focused instanceof HTMLButtonElement && thumbs.contains(focused)
        ? focused.dataset.pageNumber
        : undefined;
    thumbs.replaceChildren(buttons);
    if (page)
      thumbs
        .querySelector<HTMLButtonElement>(`[data-page-number="${page}"]`)
        ?.focus({ preventScroll: true });
  }
  function render(width: number, force = false) {
    const doc = pdf,
      n = selected;
    if (!doc || !n) return task;
    const pixels = Math.ceil((width * 300) / 25.4);
    if (
      !force &&
      (pendingPixels >= pixels || (image?.original.width ?? 0) >= pixels)
    )
      return task;
    const seq = ++renderVersion;
    pendingPixels = pixels;
    working = true;
    task = doc
      .image(n, width)
      .then((im) => {
        if (seq !== renderVersion || doc !== pdf) return;
        image = im;
        note.textContent = "";
        changed();
      })
      .catch(() => {
        if (seq === renderVersion) {
          image = undefined;
          note.textContent = label(format === "ai" ? "aiOnly" : "pdfError");
          changed();
        }
      })
      .finally(() => {
        if (seq === renderVersion) {
          pendingPixels = 0;
          working = false;
        }
      });
    return task;
  }
  let target = 18;
  select.onchange = () => {
    if (!pdf) return;
    selected = Number(select.value);
    image = undefined;
    changed();
    void thumbnails();
    void render(target, true);
  };
  async function open(f: File, n: number | null, width: number) {
    clear();
    const seq = version;
    working = true;
    const ext = f.name.split(".").pop()!.toLowerCase();
    format = ext;
    original = f;
    target = width;
    try {
      if (ext === "ai" || ext === "pdf") {
        if ((await f.slice(0, 5).text()) !== "%PDF-") {
          if (seq === version) note.textContent = label("aiOnly");
          return;
        }
        const { openArtworkPdf } = await import("./pdf-artwork");
        const doc = await openArtworkPdf(f);
        if (seq !== version) {
          await doc.destroy();
          return;
        }
        pdf = doc;
        selected = n && n >= 1 && n <= doc.pages ? n : 1;
        if (doc.pages > 1) {
          const options = document.createDocumentFragment();
          for (let i = 1; i <= doc.pages; i++)
            options.append(new Option(label("page", { n: i }), String(i)));
          select.append(options);
          select.value = String(selected);
          wrapper.hidden = false;
          void thumbnails();
        }
        await render(width, true);
      } else if (["eps", "psd", "cdr"].includes(ext)) {
        note.textContent = label("attachmentOnly");
      } else {
        const im = await readLogo(f);
        if (seq === version) image = im;
      }
    } catch (e) {
      if (seq !== version) return;
      if (ext !== "ai" && ext !== "pdf") throw e;
      note.textContent = label(ext === "ai" ? "aiOnly" : "pdfError");
    } finally {
      if (seq === version) {
        working = false;
        changed();
      }
    }
  }
  return {
    clear,
    open,
    resize(width: number) {
      target = width;
      return render(width);
    },
    choose(n: number | null) {
      if (pdf && n && n !== selected && n <= pdf.pages) {
        select.value = String(n);
        select.onchange?.call(select, new Event("change"));
      }
    },
    get image() {
      return image;
    },
    get source() {
      return original;
    },
    get format() {
      return format;
    },
    get page() {
      return selected;
    },
    get busy() {
      return working;
    },
  };
}
