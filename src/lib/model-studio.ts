import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { TrackballControls } from "three/addons/controls/TrackballControls.js";
import { studioLight } from "./studio-light";
import { removableLid, type LidPosition } from "./model-lid";

const vertical = new THREE.Vector3(0, 1, 0);
function disposeModel(
  model: THREE.Object3D,
  environment?: THREE.Texture | null,
) {
  const materials = new Set<THREE.Material>(),
    textures = new Set<THREE.Texture>();
  model.traverse((item) => {
    if (!(item instanceof THREE.Mesh)) return;
    item.geometry.dispose();
    for (const m of Array.isArray(item.material)
      ? item.material
      : [item.material]) {
      materials.add(m);
      for (const value of Object.values(m))
        if (value instanceof THREE.Texture && value !== environment)
          textures.add(value);
    }
  });
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}
export function createStudio(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  shape?: string,
  lighting: "gallery" | "paper-proof" = "gallery",
  bakedLight?: THREE.Texture,
  viewport?: { width: number; height: number; pixelRatio: number },
) {
  const element = viewport ? undefined : (canvas as HTMLCanvasElement);
  const paperCup =
    shape === "square-rolled-rim" || shape === "rectangular-rolled-rim";
  const proof = lighting === "paper-proof";
  const compact = !!viewport || window.matchMedia("(max-width: 600px)").matches;
  const neutralLights = paperCup || proof;
  // 方杯 F49 与长方杯 F153 的斜俯机位能同时看清外壁和杯口。封面与复位共用此视角。
  const initialView = paperCup
    ? new THREE.Vector3().setFromSphericalCoords(
        1,
        THREE.MathUtils.degToRad(shape === "square-rolled-rim" ? 56 : 64),
        THREE.MathUtils.degToRad(shape === "square-rolled-rim" ? 41 : 37),
      )
    : new THREE.Vector3(1, Math.SQRT2, 1).normalize();
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(
    Math.min(viewport?.pixelRatio ?? (window.devicePixelRatio || 1), 2),
  );
  // 平纸片按屏幕颜色绘制；成杯打样共用 M21 的中性灯光和亮度曲线。
  const defaultToneMapping = neutralLights
    ? THREE.NeutralToneMapping
    : THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f2ee);
  const env = bakedLight ? undefined : studioLight(renderer, neutralLights);
  scene.environment = bakedLight ?? env!.texture;
  const defaultEnvironment = neutralLights ? 0.33 : 0.58;
  scene.environmentIntensity = defaultEnvironment;
  const ambient = new THREE.HemisphereLight(
    proof ? 0xffffff : 0xfffaf3,
    proof ? 0xffffff : 0xf9f7f3,
    neutralLights ? 1 : 0.82,
  );
  const light = new THREE.DirectionalLight(
    neutralLights ? 0xffffff : 0xfff7eb,
    neutralLights ? 1.65 : 2.05,
  );
  light.castShadow = true;
  const shadowSize = compact ? 512 : 1024;
  light.shadow.mapSize.set(shadowSize, shadowSize);
  light.shadow.normalBias = 0.0001;
  const fill = new THREE.DirectionalLight(
    neutralLights ? 0xffffff : 0xe7f1ff,
    neutralLights ? 0.82 : 0.55,
  );
  fill.position.set(2.4, 1.5, neutralLights ? 3.4 : -2.8);
  // 模拟影棚下方白色反光板，转到底部时仍可分辨白纸与卷起的脚边。
  const bounce = new THREE.DirectionalLight(0xfffcf7, 1.45);
  bounce.position.set(-0.32, -2.8, 0.38);
  scene.add(ambient, light, light.target, fill, bounce);
  const shadowCanvas = viewport
    ? new OffscreenCanvas(128, 128)
    : document.createElement("canvas");
  shadowCanvas.width = shadowCanvas.height = 128;
  const ctx = shadowCanvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 63);
  grad.addColorStop(0, "rgba(82,65,51,.23)");
  grad.addColorStop(0.45, "rgba(93,74,58,.12)");
  grad.addColorStop(1, "rgba(93,74,58,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const shadowMap = new THREE.CanvasTexture(shadowCanvas);
  shadowMap.colorSpace = THREE.SRGBColorSpace;
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowMap,
    transparent: true,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.00035;
  scene.add(shadow);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.0008, 5);
  camera.position.copy(initialView).multiplyScalar(0.34);
  const controls = new TrackballControls(camera, element ?? null);
  controls.noPan = true;
  controls.staticMoving = true;
  controls.rotateSpeed = 2.5;
  controls.zoomSpeed = 1.2;
  // Arrow keys work only when the canvas has focus; leave letters free for the inquiry form.
  controls.keys.fill("");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let model: THREE.Group | undefined;
  let moveLid: ReturnType<typeof removableLid>;
  let lidPosition: LidPosition = "hidden";
  let ticket = 0,
    frame = 0,
    engaged = false,
    auto = false,
    active = true,
    disposed = false,
    previous = 0;
  let reviewedRim = false;
  let reviewedGoldSquare = false;
  let focus = new THREE.Vector3(0, 0.03, 0),
    distance = 0.33;
  const render = () => {
    if (!disposed && active && !renderer.xr.isPresenting) {
      const below =
        (controls.target.y - camera.position.y) /
        camera.position.distanceTo(controls.target);
      bounce.intensity = 1.15 + 4.3 * THREE.MathUtils.smoothstep(below, 0, 0.9);
      renderer.render(scene, camera);
    }
  };
  function tick(time: number) {
    frame = 0;
    if (!active || disposed || renderer.xr.isPresenting) return;
    if (auto && !engaged && previous) {
      const delta = Math.min((time - previous) / 1000, 0.05) * 0.42;
      camera.position
        .sub(controls.target)
        .applyAxisAngle(vertical, delta)
        .add(controls.target);
      camera.up.applyAxisAngle(vertical, delta);
    }
    previous = time;
    controls.update();
    render();
    if (auto || engaged) invalidate();
  }
  function invalidate() {
    if (!frame && active && !disposed && !renderer.xr.isPresenting)
      frame = requestAnimationFrame(tick);
  }
  controls.addEventListener("start", () => {
    engaged = true;
    invalidate();
  });
  controls.addEventListener("end", () => {
    engaged = false;
    invalidate();
  });
  const resize = () => {
    const { width, height: h } = viewport ?? element!.getBoundingClientRect();
    if (width < 2 || h < 2) return;
    renderer.setSize(width, h, false);
    camera.aspect = width / h;
    camera.updateProjectionMatrix();
    if (element) controls.handleResize();
    invalidate();
  };
  const observer = element ? new ResizeObserver(resize) : undefined;
  if (element) observer?.observe(element);
  resize();
  function setView(x: number, y: number, z: number) {
    const direction = new THREE.Vector3(x, y, z).normalize();
    controls.target.copy(focus);
    camera.up.set(0, 1, 0);
    if (Math.abs(direction.y) > 0.998)
      camera.up.set(0, 0, direction.y > 0 ? -1 : 1);
    camera.position.copy(focus).addScaledVector(direction, distance);
    controls.update();
    render();
  }
  function reset() {
    controls.reset();
    if (reviewedRim) setView(0.129, 0.375, 0.918);
    else if (reviewedGoldSquare) setView(0.628, 0.391, 0.673);
    else setView(initialView.x, initialView.y, initialView.z);
  }
  function zoom(factor: number) {
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(
      THREE.MathUtils.clamp(
        offset.length() * factor,
        controls.minDistance,
        controls.maxDistance,
      ),
    );
    camera.position.copy(controls.target).add(offset);
    controls.update();
    invalidate();
  }
  function keyboard(event: KeyboardEvent) {
    if (
      ![
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Home",
        "+",
        "=",
        "-",
      ].includes(event.key)
    )
      return;
    event.preventDefault();
    if (event.key === "Home") {
      reset();
      return;
    }
    if (["+", "=", "-"].includes(event.key)) {
      zoom(event.key === "-" ? 1.16 : 1 / 1.16);
      return;
    }
    const offset = camera.position.clone().sub(controls.target);
    const axis =
      event.key === "ArrowUp" || event.key === "ArrowDown"
        ? new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
        : camera.up.clone().normalize();
    const angle =
      ((event.key === "ArrowUp" || event.key === "ArrowRight" ? 1 : -1) *
        Math.PI) /
      12;
    camera.position
      .copy(controls.target)
      .add(offset.applyAxisAngle(axis, angle));
    camera.up.applyAxisAngle(axis, angle);
    controls.update();
    invalidate();
  }
  function orbit(horizontal: number, vertical: number) {
    const offset = camera.position.clone().sub(controls.target);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    offset
      .applyAxisAngle(camera.up, horizontal)
      .applyAxisAngle(right, vertical);
    camera.up.applyAxisAngle(right, vertical);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    invalidate();
  }
  element?.addEventListener("keydown", keyboard);
  async function load(
    url: string,
    bytes?: ArrayBuffer,
    finish?: "white-print" | "reviewed-rim" | "reviewed-gold-square",
  ) {
    const sequence = ++ticket;
    const asset = bytes
      ? await loader.parseAsync(
          bytes,
          new URL(".", new URL(url, location.href)).href,
        )
      : await loader.loadAsync(url);
    const next = asset.scene;
    if (disposed || sequence !== ticket) {
      disposeModel(next);
      return false;
    }
    if (model) {
      scene.remove(model);
      disposeModel(model, scene.environment);
    }
    // 载入成功后再切换。通过的卷口杯沿用看样的斜视角和侧光，保留白色和本色纸的褶影。
    reviewedRim = finish === "reviewed-rim";
    // 通过的金色方杯用稍低的看样角度，避开杯底的整片白色倒影。
    reviewedGoldSquare = finish === "reviewed-gold-square";
    const whitePrint = finish === "white-print";
    scene.environmentIntensity = reviewedRim
      ? 0.1
      : reviewedGoldSquare
        ? 1.02
        : defaultEnvironment;
    light.shadow.normalBias = reviewedRim ? 0.00002 : 0.0001;
    light.shadow.bias = reviewedRim ? -0.00005 : 0;
    renderer.toneMapping =
      whitePrint || reviewedGoldSquare
        ? THREE.NeutralToneMapping
        : defaultToneMapping;
    renderer.toneMappingExposure = whitePrint ? 0.43 : reviewedRim ? 0.8 : 0.94;
    model = next;
    scene.add(model);
    moveLid = shape === "square-rolled-rim" ? removableLid(model) : undefined;
    lidPosition = "hidden";
    moveLid?.(lidPosition);
    fitModel();
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // 保留白纸上能看清褶子的侧光，只让金面多反光。换规格时共用的灯光由场景释放。
        if (
          reviewedRim &&
          obj.material instanceof THREE.MeshStandardMaterial &&
          obj.material.metalness > 0.5
        ) {
          obj.material.envMap = scene.environment;
          obj.material.envMapIntensity = 1.25;
        }
        obj.castShadow = !(
          obj.material instanceof THREE.MeshPhysicalMaterial &&
          obj.material.transmission > 0
        );
        obj.receiveShadow = true;
      }
    });
    reset();
    return true;
  }
  function fitModel() {
    if (!model) return;
    const body =
      moveLid && lidPosition === "hidden"
        ? model.getObjectByName("Body")
        : undefined;
    const bounds = new THREE.Box3().setFromObject(body ?? model);
    const size = bounds.getSize(new THREE.Vector3());
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    focus = sphere.center.clone();
    distance =
      (sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) *
      0.96;
    const span = sphere.radius * 1.45;
    const keyDirection = reviewedRim
      ? new THREE.Vector3(2.5, 2.1, 1.53)
      : new THREE.Vector3(-2.3, 3.5, 1.7);
    light.position.copy(focus).addScaledVector(keyDirection, span);
    light.target.position.copy(focus);
    Object.assign(light.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      near: 0.001,
      far: span * 8,
    });
    light.shadow.camera.updateProjectionMatrix();
    controls.minDistance = distance * 0.35;
    controls.maxDistance = distance * 3.7;
    shadow.scale.set(size.x * 1.55, size.z * 1.55, 1);
  }
  function setLid(position: LidPosition) {
    if (!moveLid || lidPosition === position) return;
    const offset = camera.position.clone().sub(controls.target);
    const previousDistance = distance;
    moveLid(position);
    lidPosition = position;
    fitModel();
    controls.target.copy(focus);
    camera.position
      .copy(focus)
      .addScaledVector(offset, distance / previousDistance);
    controls.update();
    invalidate();
  }
  function color(hex: string, liningHex?: string) {
    model?.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const material = obj.material;
      if (material.name === "PaperExterior") material.color.set(hex);
      else if (
        liningHex &&
        (material.name === "PaperLining" || material.name === "RolledEdge")
      )
        material.color.set(liningHex);
    });
    invalidate();
  }
  function setActive(value: boolean) {
    active = value;
    controls.enabled = value;
    previous = 0;
    if (value) {
      resize();
      invalidate();
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }
  function dispose() {
    disposed = true;
    ticket++;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    element?.removeEventListener("keydown", keyboard);
    if (element) controls.dispose();
    if (model) disposeModel(model, scene.environment);
    env?.dispose();
    bakedLight?.dispose();
    light.shadow.dispose();
    shadow.geometry.dispose();
    shadowMaterial.dispose();
    shadowMap.dispose();
    renderer.dispose();
  }
  return {
    renderer,
    scene,
    camera,
    controls,
    load,
    reset,
    zoom,
    orbit,
    resize,
    color,
    get hasLid() {
      return Boolean(moveLid);
    },
    setLid,
    setView,
    render,
    dispose,
    setActive,
    setAuto(value: boolean) {
      auto = value;
      previous = 0;
      invalidate();
    },
    get model() {
      return model;
    },
  };
}
export type ModelStudio = ReturnType<typeof createStudio>;
