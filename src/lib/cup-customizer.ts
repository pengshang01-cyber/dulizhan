import { t, type Locale } from "../i18n/utils";
import {
  CUP,
  newDesign,
  layoutFields,
  parseDesign,
  designAlerts,
  type Sheet,
  type Design,
} from "./blank-design";
import {
  canvasOf,
  hasPaleInk,
  prepareInk,
  drawArtwork,
  flatProof,
  toBlob,
} from "./blank-canvas";
import {
  checkBytes,
  checkFile,
  digest,
  proofNames,
  type Files,
} from "./design-files";
import {
  loadDraft,
  saveDraft,
  saveQuote,
  releaseQuote,
} from "./design-storage";
import { isPrintProduct } from "./print-products";
import { completedTracking } from "./analytics";
import type { LidPosition } from "./model-lid";
import { artworkPicker } from "./artwork-picker";
import type { printModel } from "./blank-model";
import { addItem, getItems, type InquiryProduct } from "./inquiry";
export async function setup(dialog: HTMLDialogElement) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    dialog.querySelector<T>(selector)!;
  const locale = dialog.dataset.locale as Locale,
    copy = (s: string, vars: Record<string, string | number> = {}) =>
      t("customizer." + s, locale, vars);
  const sheet: Sheet = JSON.parse(dialog.dataset.sheet!),
    entry: InquiryProduct = JSON.parse(dialog.dataset.entry!);
  if (!isPrintProduct(entry.slug)) throw Error("product");
  const product = entry.slug;
  const papers = JSON.parse(dialog.dataset.papers!) as Record<
    "white" | "natural",
    string
  >;
  const pixelWidth = Math.ceil((sheet.radius * 2 * 300) / 25.4);
  const phoneRound =
    dialog.dataset.variant === "5039" &&
    matchMedia("(max-width: 600px)").matches;
  const initialWidth = phoneRound ? 512 : pixelWidth;
  const flat = get<HTMLCanvasElement>("[data-flat]"),
    art = canvasOf(
      initialWidth,
      phoneRound
        ? initialWidth
        : Math.ceil(((sheet.corner?.height ?? sheet.radius * 2) * 300) / 25.4),
    ),
    msg = get("[data-message]"),
    add = get<HTMLButtonElement>("[data-add]");
  const controls = [
    ...dialog.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "[data-key]",
    ),
  ];
  let design = newDesign(sheet.side, papers.white, product),
    logo: File | undefined,
    production: File | undefined;
  const picker = artworkPicker(dialog, copy, () => {
    cacheKey = "";
    change();
  });
  let pale = false;
  let sourcePreview: HTMLCanvasElement | undefined;
  const thumbnail = get<HTMLCanvasElement>("[data-source-preview]");
  const printWidth = () =>
    design.widthMm *
    (design.compensate && !sheet.corner ? sheet.wall / sheet.mouth : 1);
  const stem = (role: keyof typeof proofNames) =>
    proofNames[role].replace("5039", design.variant);
  let model: Awaited<ReturnType<typeof printModel>> | undefined = undefined;
  let cacheKey = "",
    ink: HTMLCanvasElement | undefined,
    frame = 0,
    lastSide = "",
    busy = false,
    storageOk = true;
  const revisions = { logo: 0, production: 0 },
    loadingFiles = new Set<"logo" | "production">();
  const name = (kind: "logo" | "production") => {
    get('[data-name="' + kind + '"]').textContent = design[kind]?.name ?? "";
    get('[data-clear="' + kind + '"]').hidden = !design[kind];
    if (kind === "production")
      get("[data-source-note]").hidden = !/\.(eps|psd|cdr)$/i.test(
        design.production?.name ?? "",
      );
  };
  function sync() {
    for (const e of controls) {
      const key = e.dataset.key as keyof Design,
        val = design[key];
      if (e instanceof HTMLInputElement && e.type === "checkbox")
        e.checked = val === true;
      else e.value = String(val ?? "");
    }
    name("logo");
    name("production");
  }
  function draw() {
    frame = 0;
    const original = picker.image;
    get("[data-logo-reference]").hidden = !original;
    if (sourcePreview !== original?.original) {
      sourcePreview = original?.original;
      const ctx = thumbnail.getContext("2d")!;
      ctx.clearRect(0, 0, thumbnail.width, thumbnail.height);
      if (sourcePreview) {
        const scale = Math.min(
          (thumbnail.width - 8) / sourcePreview.width,
          (thumbnail.height - 8) / sourcePreview.height,
        );
        const width = sourcePreview.width * scale,
          height = sourcePreview.height * scale;
        ctx.drawImage(
          sourcePreview,
          (thumbnail.width - width) / 2,
          (thumbnail.height - height) / 2,
          width,
          height,
        );
      }
    }
    design.background = papers[design.basePaper];
    if (logo && picker.source === logo) {
      design.format = picker.format;
      design.page = original ? picker.page : null;
      design.renderDpi = original
        ? Math.max(
            0.01,
            Math.round(
              ((original.original.width * 25.4) / printWidth()) * 100,
            ) / 100,
          )
        : null;
    } else if (!logo && production)
      design.format = production.name.split(".").pop()!.toLowerCase();
    get("[data-art-caption]").textContent =
      original && logo
        ? " · " +
          logo.name +
          (design.page ? " · " + copy("page", { n: design.page }) : "")
        : "";
    get("[data-white-ink]").hidden = design.basePaper !== "natural";
    get("[data-layout-summary]").textContent =
      copy(design.basePaper) +
      (design.basePaper === "natural"
        ? " · " + copy(design.whiteInk ? "inkOn" : "inkOff")
        : "") +
      " · " +
      copy(design.layout) +
      (sheet.corner
        ? ""
        : " · " + copy(design.compensate ? "compOn" : "compOff"));
    get("[data-side]").textContent =
      copy(design.printSide === "outside" ? "sideOutside" : "sideInside") +
      (sheet.sidePending ? " · " + copy("pending") : "");
    const fields = layoutFields(design);
    get('[data-for="diagonalDeg"]').hidden = !fields.diagonal;
    get('[data-for="count"]').hidden = !fields.count;
    get('[data-for="spacingMm"]').hidden = !fields.spacing;
    get('[data-for="ink"]').hidden = design.colorMode !== "mono";
    const key = [
      design.logo?.sha256,
      design.colorMode,
      design.ink,
      design.removeWhite,
    ].join("-");
    if (key !== cacheKey) {
      cacheKey = key;
      ink = original ? prepareInk(original.original, design) : undefined;
      pale = !!ink && hasPaleInk(ink);
    }
    if (phoneRound && (ink || busy) && art.width !== pixelWidth) {
      art.width = art.height = pixelWidth;
    }
    const { coverage, count, maxStretch } = drawArtwork(
      sheet,
      design,
      ink,
      art,
      flat,
      papers.white,
    );
    const dpi =
      original && !original.vector
        ? (original.nativeWidth * 25.4) / (design.widthMm * maxStretch)
        : original?.bitmapPixels
          ? (original.bitmapPixels * 25.4) / (design.widthMm * maxStretch)
          : null;
    const alerts = ink
      ? designAlerts(coverage, design.widthMm, dpi, !!sheet.corner)
      : [];
    if (pale && design.basePaper === "natural" && !design.whiteInk)
      alerts.push("pale");
    if (original?.printColors) alerts.push("press");
    get(".feedback").hidden = !ink && !logo && !production;
    get("[data-alerts]").replaceChildren(
      ...alerts.map((a) => {
        const li = document.createElement("li");
        li.textContent = copy(a);
        return li;
      }),
    );
    get("[data-coverage]").textContent = ink
      ? copy("coverage", { n: Math.round(coverage.hidden * 100) })
      : production || logo
        ? copy("sourceOnly")
        : "";
    get("[data-count]").textContent = ink
      ? copy("actualCount", { n: count })
      : "";
    updateModel();
  }
  function updateModel() {
    if (model) {
      const materialKey = design.printSide + design.background;
      if (lastSide !== materialKey) {
        model.printSide(design.printSide, design.basePaper, design.background);
        lastSide = materialKey;
      }
      model.refresh();
    }
  }
  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  let timer: number | undefined,
    chain = Promise.resolve();
  function persist() {
    clearTimeout(timer);
    if (frame) {
      cancelAnimationFrame(frame);
      draw();
    }
    const snapshot = { design: structuredClone(design), logo, production };
    chain = chain
      .then(() => saveDraft(snapshot))
      .then(() => {})
      .catch(() => {
        storageOk = false;
        msg.textContent = copy("storage");
      });
  }
  function change() {
    get("[data-next]").hidden = true;
    clearTimeout(timer);
    timer = window.setTimeout(persist, 200);
    redraw();
  }
  function error(e: unknown) {
    msg.textContent = copy(
      e instanceof Error && e.message === "payload_too_large"
        ? "large"
        : "fileError",
    );
  }
  const readyModel = import("./blank-model").then(({ printModel }) =>
    printModel(
      get<HTMLCanvasElement>("[data-formed]"),
      dialog.dataset.modelUrl!,
      art,
      dialog.dataset.shape,
    ),
  );
  // 先绑定失败处理，加载本地草稿和 GPU 模型可以独立完成。
  const modelResult = readyModel.then(
    (v) => v,
    () => undefined,
  );
  msg.textContent = copy("loading");
  try {
    const d = await loadDraft(product);
    if (d) {
      design = parseDesign(d.design);
      logo = d.logo;
      production = d.production;
      if (logo) await picker.open(logo, design.page, printWidth());
    }
  } catch {
    storageOk = false;
    msg.textContent = copy("storage");
  }
  sync();
  draw();
  for (const e of controls)
    e.addEventListener("input", () => {
      const k = e.dataset.key as keyof Design;
      const numeric = e instanceof HTMLInputElement && e.type === "number";
      if (numeric && !e.validity.valid) return;
      const v =
        e instanceof HTMLInputElement && e.type === "checkbox"
          ? e.checked
          : numeric
            ? e.value === ""
              ? null
              : Number(e.value)
            : e.value;
      try {
        design = parseDesign({ ...design, [k]: v });
        if (k === "widthMm" || k === "compensate")
          void picker.resize(printWidth());
        change();
      } catch {
        /* 输入过程中允许暂时留空。 */
      }
    });
  for (const e of controls)
    e.addEventListener("change", () => {
      sync();
    });
  let awaiting = {
    logo: !!design.logo && !logo,
    production: !!design.production && !production,
  };
  async function setFile(kind: "logo" | "production", f: File) {
    const rev = ++revisions[kind];
    loadingFiles.add(kind);
    try {
      await checkFile(f, kind);
      const meta = { name: f.name, sha256: await digest(f) };
      if (
        awaiting[kind] &&
        design[kind] &&
        (design[kind]!.sha256 !== meta.sha256 ||
          design[kind]!.name !== meta.name)
      ) {
        msg.textContent = copy("missing");
        return;
      }
      if (rev !== revisions[kind]) return;
      if (kind === "logo")
        await picker.open(f, awaiting.logo ? design.page : null, printWidth());
      if (rev !== revisions[kind]) return;
      if (kind === "logo") {
        logo = f;
        design.format = picker.format;
        design.page = picker.page;
      } else production = f;
      design = { ...design, [kind]: meta };
      awaiting[kind] = false;
      cacheKey = "";
      name(kind);
      change();
      msg.textContent = storageOk ? copy("ready") : copy("storage");
    } finally {
      if (rev === revisions[kind]) loadingFiles.delete(kind);
    }
  }
  for (const kind of ["logo", "production"] as const) {
    const input = get<HTMLInputElement>('[data-file="' + kind + '"]');
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (f)
        try {
          await setFile(kind, f);
        } catch (e) {
          error(e);
        }
      input.value = "";
    });
    get('[data-clear="' + kind + '"]').addEventListener("click", () => {
      revisions[kind]++;
      loadingFiles.delete(kind);
      if (kind === "logo") {
        logo = undefined;
        picker.clear();
        design.format = null;
        design.page = null;
        design.renderDpi = null;
      } else production = undefined;
      design[kind] = null;
      awaiting[kind] = false;
      cacheKey = "";
      name(kind);
      change();
    });
  }
  get("[data-sample]").addEventListener("click", async () => {
    const rev = ++revisions.logo;
    loadingFiles.add("logo");
    try {
      const res = await fetch("/product-media/" + CUP + "/5039-sample.svg");
      if (!res.ok) throw Error();
      const sample = await res.blob();
      if (rev !== revisions.logo) return;
      awaiting.logo = false;
      await setFile(
        "logo",
        new File([sample], "pivoque-39.svg", {
          type: "image/svg+xml",
        }),
      );
    } catch (e) {
      error(e);
    } finally {
      if (rev === revisions.logo) loadingFiles.delete("logo");
    }
  });
  const imp = get<HTMLInputElement>("[data-import]");
  get("[data-import-button]").addEventListener("click", () => imp.click());
  imp.addEventListener("change", async () => {
    try {
      const f = imp.files?.[0];
      if (!f || f.size > 8192) throw Error();
      const next = parseDesign(JSON.parse(await f.text()));
      if (next.product !== product) throw Error();
      next.background = papers[next.basePaper];
      if (
        logo?.name !== next.logo?.name ||
        design.logo?.sha256 !== next.logo?.sha256
      ) {
        logo = undefined;
        picker.clear();
        design.format = null;
        design.page = null;
        design.renderDpi = null;
      }
      if (
        production?.name !== next.production?.name ||
        design.production?.sha256 !== next.production?.sha256
      )
        production = undefined;
      revisions.logo++;
      revisions.production++;
      loadingFiles.clear();
      design = next;
      if (logo) {
        picker.choose(next.page);
        await picker.resize(printWidth());
      }
      awaiting = {
        logo: !!next.logo && !logo,
        production: !!next.production && !production,
      };
      cacheKey = "";
      sync();
      change();
      msg.textContent = copy(
        awaiting.logo || awaiting.production ? "restore" : "ready",
      );
    } catch (e) {
      error(e);
    }
    imp.value = "";
  });
  const params = () =>
    new File([JSON.stringify(design, null, 2)], stem("parameters"), {
      type: "application/json",
    });
  get("[data-export]").addEventListener("click", async () => {
    if (picker.busy || loadingFiles.size) {
      msg.textContent = copy("readingFiles");
      return;
    }
    await picker.resize(printWidth());
    draw();
    const url = URL.createObjectURL(params());
    const a = document.createElement("a");
    a.href = url;
    a.download = stem("parameters");
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
  function position(e: PointerEvent) {
    const r = flat.getBoundingClientRect(),
      width = 2 * sheet.radius + 10;
    const offset = (fraction: number) =>
      Math.max(
        -sheet.radius * 2,
        Math.min(
          sheet.radius * 2,
          Math.round((fraction - 0.5) * width * 10) / 10,
        ),
      );
    design.offsetXmm = offset((e.clientX - r.left) / r.width);
    design.offsetYmm = offset((e.clientY - r.top) / r.height);
    sync();
    change();
  }
  flat.addEventListener("pointerdown", (e) => {
    if (design.layout === "free") {
      flat.setPointerCapture(e.pointerId);
      position(e);
    }
  });
  flat.addEventListener("pointermove", (e) => {
    if (flat.hasPointerCapture(e.pointerId)) position(e);
  });
  function initialPose() {
    model?.setView(0, 0.42, 1);
  }
  const lid = dialog.querySelector<HTMLSelectElement>("[data-lid]");
  if (lid) lid.onchange = () => model?.lid(lid.value as LidPosition);
  get("[data-reset]").addEventListener("click", initialPose);
  for (const button of dialog.querySelectorAll<HTMLButtonElement>(
    "[data-pose]",
  ))
    button.addEventListener("click", () => {
      if (button.dataset.pose === "front") model?.setView(0, 0, 1);
      else if (button.dataset.pose === "bottom") model?.setView(0, -1, 0);
      else model?.setView(1, Math.SQRT2, 1);
    });
  add.addEventListener("click", async () => {
    if (busy) return;
    if (loadingFiles.size || picker.busy) {
      msg.textContent = copy("readingFiles");
      return;
    }
    if (!model) {
      msg.textContent = copy("unavailable");
      return;
    }
    if (
      awaiting.logo ||
      awaiting.production ||
      (design.logo && !logo) ||
      (design.production && !production)
    ) {
      msg.textContent = copy("restore");
      return;
    }
    if (!logo && !production) {
      msg.textContent = copy("need");
      return;
    }
    busy = true;
    add.disabled = true;
    const panel = get(".controls");
    panel.inert = true;
    msg.textContent = copy("busy");
    try {
      draw();
      const files: Files = { parameters: params() };
      if (picker.image && ink)
        files.preview = new File([await toBlob(ink)], stem("preview"), {
          type: "image/png",
        });
      if (logo) files.logo = logo;
      if (production) files.production = production;
      const proofs = await model.capture(
        design.printSide,
        design.basePaper,
        design.background,
      );
      const paper = flatProof(
        flat,
        design.variant + " · " + copy("proofTitle"),
        copy(sheet.corner ? "cornerGuide" : "guide"),
      );
      for (const [i, role] of (["front", "angle", "top"] as const).entries()) {
        files[role] = new File(
          [await toBlob(proofs[i]!, "image/jpeg")],
          stem(role),
          { type: "image/jpeg" },
        );
      }
      files.blank = new File([await toBlob(paper)], stem("blank"), {
        type: "image/png",
      });
      checkBytes(files);
      const id = crypto.randomUUID();
      const previous = getItems().find((item) => item.slug === product);
      await saveQuote(id, files, product);
      if (!addItem({ ...entry, designId: id })) {
        await releaseQuote({ slug: product, designId: id });
        throw Error("storage");
      }
      if (!previous) completedTracking(add, "add_to_inquiry");
      if (previous?.designId)
        await releaseQuote({
          slug: product,
          designId: previous.designId,
        }).catch(() => {});
      get("[data-next]").hidden = false;
      msg.textContent = copy("added");
    } catch (e) {
      msg.textContent = copy(
        e instanceof Error && e.message === "payload_too_large"
          ? "large"
          : "storage",
      );
    } finally {
      busy = false;
      add.disabled = false;
      panel.inert = false;
    }
  });
  dialog.addEventListener("close", () => {
    persist();
    model?.active(false);
  });
  new MutationObserver(() => model?.active(dialog.open)).observe(dialog, {
    attributes: true,
    attributeFilter: ["open"],
  });
  model = await modelResult;
  if (model) {
    initialPose();
    updateModel();
    await model.prepare();
    model.active(dialog.open);
    model.refresh();
    dialog.dataset.modelState = "ready";
    msg.textContent = copy(
      !storageOk
        ? "storage"
        : (design.logo && !logo) || (design.production && !production)
          ? "restore"
          : "ready",
    );
  } else {
    dialog.dataset.modelState = "unavailable";
    msg.textContent = copy("unavailable");
    add.disabled = true;
  }
}
