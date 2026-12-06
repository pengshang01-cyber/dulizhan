import { printModel } from "./blank-model";
import type {
  ProofMessage,
  ProofReply,
  SurfaceSize,
} from "./phone-proof-messages";

let view: Awaited<ReturnType<typeof printModel>>;
let size: SurfaceSize;
const paper = new OffscreenCanvas(512, 512);
const context = paper.getContext("2d")!;
function reply(message: ProofReply) {
  self.postMessage(message);
}
self.onmessage = async (event: MessageEvent<ProofMessage>) => {
  const item = event.data;
  try {
    switch (item.type) {
      case "init":
        size = item.viewport;
        view = await printModel(item.canvas, item.url, paper, item.shape, size);
        reply("loaded");
        break;
      case "size":
        size.width = item.width;
        size.height = item.height;
        view.resize();
        break;
      case "ink":
        if (
          paper.width !== item.image.width ||
          paper.height !== item.image.height
        ) {
          paper.width = item.image.width;
          paper.height = item.image.height;
        }
        context.drawImage(item.image, 0, 0);
        item.image.close();
        view.refresh();
        break;
      case "paper":
        view.printSide(item.side, item.paper, item.hex);
        break;
      case "view":
        view.setView(item.x, item.y, item.z);
        break;
      case "rotate":
        view.orbit(item.x, item.y);
        break;
      case "zoom":
        view.zoom(item.factor);
        break;
      case "active":
        view.active(item.value);
        break;
      case "prepare":
        await view.prepare();
        view.active(true);
        view.refresh();
        reply("prepared");
        break;
    }
  } catch {
    reply("unavailable");
  }
};
