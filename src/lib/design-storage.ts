import type { PrintProduct } from "./print-products";
import { CUP, type Design } from "./blank-design";
import { checkBytes, DesignFileError, type Files } from "./design-files";
import { getItems } from "./inquiry";
interface Draft {
  design: Design;
  logo?: File;
  production?: File;
}
type Stored = { draft: Draft; quote: { id: string; files: Files } };
async function record<K extends keyof Stored>(
  key: K,
  action: "read" | "write" | "release",
  value?: Stored[K],
  releaseId?: string,
  product: PrintProduct = CUP,
  snapshotId?: string,
): Promise<Stored[K] | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("cup-print-studio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("5039");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
          "5039",
          action === "read" ? "readonly" : "readwrite",
        ),
        store = tx.objectStore("5039");
      const name = snapshotId
        ? key + ":" + product + ":" + snapshotId
        : product === CUP
          ? key
          : key + ":" + product;
      const req = action === "write" ? store.put(value, name) : store.get(name);
      if (action === "release")
        req.onsuccess = () => {
          if (req.result?.id === releaseId) store.delete(name);
        };
      tx.oncomplete = () => resolve(action === "read" ? req.result : undefined);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const loadDraft = (product: PrintProduct = CUP) =>
  record("draft", "read", undefined, undefined, product);
export const saveDraft = (d: Draft) =>
  record("draft", "write", d, undefined, d.design.product);
export const saveQuote = (
  id: string,
  files: Files,
  product: PrintProduct = CUP,
) => record("quote", "write", { id, files }, undefined, product, id);
export async function inquiryBody(
  payload: unknown,
  items: { slug: PrintProduct; designId: string }[],
) {
  const form = new FormData();
  form.set("payload", JSON.stringify(payload));
  const groups: Files[] = [];
  for (const { slug, designId } of items) {
    const saved =
      (await record(
        "quote",
        "read",
        undefined,
        undefined,
        slug,
        designId,
      ).catch(() => undefined)) ??
      (slug === CUP
        ? await record("quote", "read").catch(() => undefined)
        : undefined);
    if (
      !saved ||
      saved.id !== designId ||
      !getItems().some((i) => i.slug === slug && i.designId === designId)
    )
      throw new DesignFileError("missing_design");
    groups.push(saved.files);
    for (const [role, file] of Object.entries(saved.files))
      form.set(slug + ":" + role, file, file.name);
  }
  checkBytes(groups);
  return form;
}
export async function releaseQuote(item: {
  slug: PrintProduct;
  designId: string;
}) {
  await record(
    "quote",
    "release",
    undefined,
    item.designId,
    item.slug,
    item.designId,
  );
  if (item.slug === CUP)
    await record("quote", "release", undefined, item.designId, CUP);
}
