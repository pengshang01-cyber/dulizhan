import * as THREE from "three";
import { createStudio } from "./model-studio";
import { canvasOf } from "./blank-canvas";
import { phoneProofLight } from "./phone-proof-light";
import type { Side } from "./blank-design";
export async function printModel(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  modelUrl: string,
  art: HTMLCanvasElement | OffscreenCanvas,
  shape?: string,
  viewport?: { width: number; height: number; pixelRatio: number },
  printQuality = false,
) {
  const compactRound =
    shape === "round-rolled-rim" &&
    modelUrl.endsWith("/5039.glb") &&
    !printQuality &&
    (!!viewport || window.matchMedia("(max-width: 600px)").matches);
  const [light, bytes] = compactRound
    ? await Promise.all([
        phoneProofLight(),
        fetch(modelUrl.replace(/5039\.glb$/, "5039-phone.glb")).then(
          (response) => {
            return response.ok ? response.arrayBuffer() : undefined;
          },
        ),
      ])
    : [undefined, undefined];
  const viewer = createStudio(canvas, shape, "paper-proof", light, viewport);
  // Wait for the artwork before drawing the first cup, avoiding a second shader compilation.
  viewer.setActive(false);
  try {
    await viewer.load(modelUrl, bytes);
  } catch (error) {
    viewer.dispose();
    throw error;
  }
  const texture = new THREE.CanvasTexture(art);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(
    8,
    viewer.renderer.capabilities.getMaxAnisotropy(),
  );
  const originals = new Map<THREE.Mesh, THREE.MeshPhysicalMaterial>();
  function rememberMaterials() {
    originals.clear();
    viewer.model!.traverse((o) => {
      if (o instanceof THREE.Mesh) originals.set(o, o.material);
    });
  }
  rememberMaterials();
  const copies: THREE.MeshPhysicalMaterial[] = [];
  let needsFullModel = !!bytes;
  function printSide(side: Side, paper: "white" | "natural", hex: string) {
    for (const m of copies) m.dispose();
    copies.length = 0;
    for (const [mesh, base] of originals) {
      const surface = mesh.userData.surface ?? mesh.name.split(".").at(-1);
      const use =
        side === "outside"
          ? ["Exterior", "Underside", "Foot"]
          : ["Interior", "Floor"];
      if (
        !["Exterior", "Interior", "Floor", "Foot", "Rim", "Underside"].includes(
          surface,
        )
      ) {
        mesh.material = base;
        continue;
      }
      const mat = base.clone();
      copies.push(mat);
      mesh.material = mat;
      mat.roughness = Math.min(
        1,
        base.roughness + (paper === "natural" ? 0.09 : 0),
      );
      mat.normalScale.multiplyScalar(paper === "natural" ? 1.45 : 1);
      if (surface !== "Rim" && !use.includes(surface)) {
        mat.color.set(hex);
        continue;
      }
      mat.map = texture;
      mat.color.set(0xffffff);
      if (surface === "Rim") {
        // UV1 的两半对应卷纸正反两面；纸纹仍独立取样。
        mat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <map_fragment>",
            "if (vNormalMapUv.y " +
              (side === "outside" ? ">=" : "<") +
              " 0.197) {\n#include <map_fragment>\n} else {diffuseColor.rgb *= vec3(" +
              new THREE.Color(hex).toArray().join(",") +
              ");}",
          );
        };
        mat.customProgramCacheKey = () => "rolled-" + side + hex;
      }
      mat.needsUpdate = true;
    }
  }
  function refresh() {
    texture.needsUpdate = true;
    viewer.render();
  }
  async function capture(side: Side, paper: "white" | "natural", hex: string) {
    if (needsFullModel) {
      const response = await fetch(modelUrl);
      if (!response.ok) throw Error("model");
      const full = await response.arrayBuffer();
      const position = viewer.camera.position.clone();
      const up = viewer.camera.up.clone();
      const target = viewer.controls.target.clone();
      viewer.setActive(false);
      for (const [mesh, material] of originals) mesh.material = material;
      try {
        await viewer.load(modelUrl, full);
        needsFullModel = false;
      } finally {
        rememberMaterials();
        printSide(side, paper, hex);
        viewer.controls.target.copy(target);
        viewer.camera.position.copy(position);
        viewer.camera.up.copy(up);
        viewer.controls.update();
        viewer.setActive(true);
        refresh();
      }
    }
    const p = viewer.camera.position.clone(),
      up = viewer.camera.up.clone(),
      target = viewer.controls.target.clone();
    const proof: HTMLCanvasElement[] = [];
    try {
      for (const dir of [
        [0, 0, 1],
        [1, Math.SQRT2, 1],
        [0, 1, 0],
      ]) {
        viewer.setView(dir[0]!, dir[1]!, dir[2]!);
        const out = canvasOf(760);
        const ctx = out.getContext("2d")!,
          src = viewer.renderer.domElement,
          side = Math.min(src.width, src.height);
        ctx.drawImage(
          src,
          (src.width - side) / 2,
          (src.height - side) / 2,
          side,
          side,
          0,
          0,
          760,
          760,
        );
        proof.push(out);
      }
    } finally {
      viewer.controls.target.copy(target);
      viewer.camera.position.copy(p);
      viewer.camera.up.copy(up);
      viewer.controls.update();
      viewer.render();
    }
    return proof;
  }
  return {
    printSide,
    prepare: async () => {
      await viewer.renderer.compileAsync(viewer.scene, viewer.camera);
    },
    lid: viewer.setLid,
    refresh,
    capture,
    reset: viewer.reset,
    setView: viewer.setView,
    orbit: viewer.orbit,
    zoom: viewer.zoom,
    resize: viewer.resize,
    active: viewer.setActive,
    dispose() {
      for (const [mesh, mat] of originals) mesh.material = mat;
      copies.forEach((m) => m.dispose());
      texture.dispose();
      viewer.dispose();
    },
  };
}
