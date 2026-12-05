import { createStudio } from "../../src/lib/model-studio";
let studio: ReturnType<typeof createStudio> | undefined;
export async function view(canvas: HTMLCanvasElement, url: string) {
  studio ??= createStudio(canvas);
  await studio.load(url);
  studio.setView(0.82, 0.82, 1);
  studio.render();
}
export function clear() {
  studio?.dispose();
  studio = undefined;
}
