import type { printModel } from "./blank-model";
import type { ProofMessage, ProofReply } from "./phone-proof-messages";
type Proof = Pick<
  Awaited<ReturnType<typeof printModel>>,
  "setView" | "active" | "refresh" | "capture" | "prepare" | "lid" | "printSide"
>;
const regular = async () => (await import("./blank-model")).printModel;

export async function responsiveProof(
  canvas: HTMLCanvasElement,
  url: string,
  art: HTMLCanvasElement,
  shape?: string,
): Promise<Proof> {
  if (
    shape !== "round-rolled-rim" ||
    !url.endsWith("/5039.glb") ||
    !matchMedia("(max-width: 600px)").matches ||
    !canvas.transferControlToOffscreen ||
    typeof Worker === "undefined"
  ) {
    return (await regular())(canvas, url, art, shape);
  }
  let worker: Worker | undefined;
  let transferred = false;
  try {
    worker = new Worker(new URL("./mobile-proof.worker.ts", import.meta.url), {
      type: "module",
    });
    const activeWorker = worker;
    const post = (data: ProofMessage, transfers: Transferable[] = []) =>
      activeWorker.postMessage(data, transfers);
    const waitFor = (reply: ProofReply) =>
      new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timer);
          activeWorker.removeEventListener("message", message);
          activeWorker.removeEventListener("error", fail);
        };
        const fail = () => {
          cleanup();
          reject(Error("model"));
        };
        const message = (event: MessageEvent<ProofReply>) => {
          if (event.data === "unavailable") fail();
          else if (event.data === reply) {
            cleanup();
            resolve();
          }
        };
        const timer = setTimeout(fail, 20000);
        activeWorker.addEventListener("message", message);
        activeWorker.addEventListener("error", fail);
      });
    const { width, height } = canvas.getBoundingClientRect();
    const surface = canvas.transferControlToOffscreen();
    transferred = true;
    const started = waitFor("loaded");
    post(
      {
        type: "init",
        canvas: surface,
        url,
        shape,
        viewport: { width, height, pixelRatio: devicePixelRatio || 1 },
      },
      [surface],
    );
    await started;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width && entry.contentRect.height)
        post({
          type: "size",
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
    });
    observer.observe(canvas);
    const points = new Map<number, { x: number; y: number }>();
    const distance = () => {
      const [a, b] = [...points.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    canvas.style.touchAction = "none";
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    canvas.onpointermove = (e) => {
      const p = points.get(e.pointerId);
      if (!p) return;
      const previous = distance();
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const next = distance();
      if (previous && next) {
        post({ type: "zoom", factor: previous / next });
        return;
      }
      const unit = Math.PI / Math.max(1, canvas.clientHeight);
      post({
        type: "rotate",
        x: (p.x - e.clientX) * unit,
        y: (p.y - e.clientY) * unit,
      });
    };
    canvas.onlostpointercapture = (e) => {
      points.delete(e.pointerId);
    };
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        post({ type: "zoom", factor: Math.exp(Math.sign(e.deltaY) * 0.12) });
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (e) => {
      const step = Math.PI / 12;
      if (e.key === "Home") post({ type: "view", x: 0, y: 0.42, z: 1 });
      else if (["+", "=", "-"].includes(e.key))
        post({ type: "zoom", factor: e.key === "-" ? 1.16 : 1 / 1.16 });
      else if (e.key.startsWith("Arrow"))
        post({
          type: "rotate",
          x: e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
          y: e.key === "ArrowDown" ? -step : e.key === "ArrowUp" ? step : 0,
        });
      else return;
      e.preventDefault();
    });
    window.addEventListener(
      "pagehide",
      (event) => {
        if (!event.persisted) {
          observer.disconnect();
          activeWorker.terminate();
        }
      },
      { once: true },
    );
    let version = 0;
    let painting = Promise.resolve();
    return {
      printSide: (side, paper, hex) =>
        post({ type: "paper", side, paper, hex }),
      setView: (x, y, z) => post({ type: "view", x, y, z }),
      active: (value) => post({ type: "active", value }),
      lid: () => {},
      refresh: () => {
        const revision = ++version;
        painting = createImageBitmap(art).then((image) => {
          if (revision === version) post({ type: "ink", image }, [image]);
          else image.close();
        });
      },
      prepare: async () => {
        await painting;
        const ready = waitFor("prepared");
        post({ type: "prepare" });
        await ready;
      },
      capture: async (side, paper, hex) => {
        const proofCanvas = document.createElement("canvas");
        proofCanvas.style.cssText =
          "position:fixed;left:-2000px;top:0;width:760px;height:760px;pointer-events:none";
        document.body.append(proofCanvas);
        let full: Awaited<ReturnType<typeof printModel>> | undefined;
        try {
          full = await (
            await regular()
          )(proofCanvas, url, art, shape, undefined, true);
          full.printSide(side, paper, hex);
          await full.prepare();
          full.active(true);
          return await full.capture(side, paper, hex);
        } finally {
          full?.dispose();
          proofCanvas.remove();
        }
      },
    };
  } catch {
    worker?.terminate();
    if (transferred) {
      const replacement = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(replacement);
      canvas = replacement;
    }
    return (await regular())(canvas, url, art, shape);
  }
}
