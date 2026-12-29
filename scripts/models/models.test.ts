import { readFileSync } from "node:fs";
import sharp from "sharp";
import { Object3D, Vector3 } from "three";
import { describe, it, expect } from "vitest";
import {
  parseProductTechnicalSpec,
  verifiedValue,
} from "../../src/lib/product-technical-schema";
import {
  bounds,
  cornerRadiiMm,
  pressedRimCorners,
  edgeUses,
  foldedSection,
  readModel,
  rimSection,
  wallCrossingsAtHeight,
} from "./inspect";
import type { Surface } from "./inspect";

// Away from the lip and foot, horizontal edges of the paper-detail atlas run along its U axis.
// Compare their projected 3D directions with the tangent embedded in the delivered GLB.
function alignedAtlasEdges(surface: Surface, middle: number) {
  const { positions, normals, detail, tangents, indices } = surface;
  let edges = 0,
    aligned = 0;
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j],
        b = indices[i + ((j + 1) % 3)];
      if (
        Math.abs(positions[a * 3 + 1] - middle) > middle * 0.35 ||
        detail[a * 2 + 1] !== detail[b * 2 + 1] ||
        detail[b * 2] <= detail[a * 2] + 0.0005
      )
        continue;
      const direction = [0, 1, 2].map(
        (k) => positions[b * 3 + k] - positions[a * 3 + k],
      );
      const n = [0, 1, 2].map((k) => normals[a * 3 + k]);
      const dot = direction.reduce((s, v, k) => s + v * n[k], 0);
      const tangent = direction.map((v, k) => v - dot * n[k]);
      const length = Math.hypot(...tangent);
      if (length < 0.00002) continue;
      const agreement =
        tangent.reduce((s, v, k) => s + v * tangents[a * 4 + k], 0) / length;
      edges++;
      if (agreement > 0.98) aligned++;
    }
  }
  return aligned / edges;
}

function matchMm(measured: number, expected: number) {
  expect(Math.abs(measured / expected - 1)).toBeLessThanOrEqual(0.01);
}

// Intersect the exported print triangles with the two middle lines on the factory sheet.
function paperRanges(surface: Surface, axis: 0 | 1, dimension: number) {
  const hits: number[][] = [[], []];
  const across = 1 - axis;
  const record = (v: number) => hits[Number(v > 0.5)].push(v * dimension);
  for (let i = 0; i < surface.indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = 2 * surface.indices[i + k],
        b = 2 * surface.indices[i + ((k + 1) % 3)];
      const u = surface.print[a + across] - 0.5,
        v = surface.print[b + across] - 0.5;
      if (u === 0) record(surface.print[a + axis]);
      if (u * v < 0)
        record(
          surface.print[a + axis] +
            (u / (u - v)) * (surface.print[b + axis] - surface.print[a + axis]),
        );
    }
  }
  return hits.map((values) => {
    expect(values.length).toBeGreaterThan(0);
    return [Math.min(...values), Math.max(...values)];
  });
}

it.each([
  ["square", "65x65x35", [161, 161], [33, 33], [10, 10], [4.946, 4.946]],
  ["rectangular", "80x40x40", [192, 151], [40, 40], [12, 13], [4, 2.5]],
] as const)(
  "%s 的发布文件保留两侧实测纸长及差数",
  async (shape, id, dimensions, wall, rim, gap) => {
    const model = await readModel(
      `public/models/pet-coated-${shape}-rolled-rim-cups/${id}.glb`,
    );
    const outside = model.surfaces.get("Body.Exterior")!;
    const rolled = model.surfaces.get("Body.Rim")!;
    for (const axis of [0, 1] as const) {
      const walls = paperRanges(outside, axis, dimensions[axis]);
      const rims = paperRanges(rolled, axis, dimensions[axis]);
      for (const side of [0, 1] as const) {
        expect(
          Math.abs(walls[side][1] - walls[side][0] - wall[axis]),
        ).toBeLessThan(0.03);
        expect(
          Math.abs(rims[side][1] - rims[side][0] - rim[axis]),
        ).toBeLessThan(0.03);
        const extra = side
          ? rims[1][0] - walls[1][1]
          : walls[0][0] - rims[0][1];
        expect(Math.abs(extra - gap[axis])).toBeLessThan(0.03);
      }
    }
  },
);

// 按 glTF 活动场景的节点树区分杯身和提盖，尺寸按摆入场景后的实际顶点核算。
function sceneComponents({ gltf }: Awaited<ReturnType<typeof readModel>>) {
  const objects = gltf.nodes.map((node) => {
    const obj = new Object3D();
    obj.name = node.name;
    if (node.matrix) {
      obj.matrix.fromArray(node.matrix);
      obj.matrixAutoUpdate = false;
    } else {
      if (node.translation) obj.position.fromArray(node.translation);
      if (node.rotation) obj.quaternion.fromArray(node.rotation);
      if (node.scale) obj.scale.fromArray(node.scale);
    }
    if (node.mesh !== undefined)
      obj.userData.meshName = gltf.meshes[node.mesh].name;
    return obj;
  });
  gltf.nodes.forEach((node, i) =>
    node.children?.forEach((child) => objects[i].add(objects[child])),
  );
  const scene = new Object3D();
  for (const i of gltf.scenes[gltf.scene ?? 0].nodes) scene.add(objects[i]);
  scene.updateMatrixWorld(true);
  return scene;
}

function worldSurface(surface: Surface, node: Object3D) {
  const positions = surface.positions.slice();
  const point = new Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    point
      .fromArray(positions, i)
      .applyMatrix4(node.matrixWorld)
      .toArray(positions, i);
  }
  return { ...surface, positions };
}
const products = [
  "pet-coated-round-rolled-rim-baking-cups",
  "pet-coated-square-rolled-rim-cups",
  "pet-coated-rectangular-rolled-rim-cups",
  "rectangular-coated-paper-boxes",
];
describe.each(products)("Blender 模型 %s", (slug) => {
  const spec = parseProductTechnicalSpec(
    JSON.parse(readFileSync("data/product-specs/" + slug + ".json", "utf8")),
  );
  for (const variant of spec.variants) {
    it(variant.id + " 的实测尺寸、封闭折纸、印刷 UV 和烘焙纹理", async () => {
      const model = await readModel(
        "public/models/" + slug + "/" + variant.id + ".glb",
      );
      const { gltf, surfaces } = model;
      const cornerCup =
        spec.shape === "square-rolled-rim" ||
        spec.shape === "rectangular-rolled-rim";
      const scene = sceneComponents(model);
      const lid = scene.getObjectByName("Lid");
      if (
        spec.shape === "square-rolled-rim" &&
        verifiedValue(variant.seatedHeightMm) !== undefined
      ) {
        expect(lid).toBeDefined();
      }
      const body = scene.getObjectByName("Body")!;
      expect(body).toBeDefined();
      const paper: Surface[] = [];
      body.traverse((obj) => {
        if (obj.userData.meshName)
          paper.push(surfaces.get(obj.userData.meshName)!);
      });
      expect(paper.every((surface) => surface.name.startsWith("Body."))).toBe(
        true,
      );
      expect(model.bytes).toBeLessThanOrEqual(lid ? 4_000_000 : 3_000_000);
      expect(gltf.extensionsRequired).toContain("EXT_meshopt_compression");
      expect(model.images).toHaveLength(1);
      const normalMap = sharp(model.images[0]),
        metadata = await normalMap.metadata();
      expect(metadata.format).toBe("png");
      expect(Math.max(metadata.width!, metadata.height!)).toBeLessThanOrEqual(
        1024,
      );
      const channels = (await normalMap.stats()).channels;
      expect(channels[0].stdev).toBeGreaterThan(1);
      expect(channels[1].stdev).toBeGreaterThan(1);
      expect(channels[2].mean).toBeGreaterThan(200);
      for (const s of paper) {
        expect(s.normals.length).toBe(s.positions.length);
        expect(s.tangents.length / 4).toBe(s.positions.length / 3);
        expect(s.print.length / 2).toBe(s.positions.length / 3);
        expect(s.detail.length).toBe(s.print.length);
        expect(
          s.print.every(
            (n) => Number.isFinite(n) && n >= -0.00001 && n <= 1.00001,
          ),
        ).toBe(true);
        expect(gltf.materials[s.material].normalTexture?.texCoord).toBe(1);
        expect(s.detail.some((n, i) => Math.abs(n - s.print[i]) > 0.01)).toBe(
          true,
        );
      }
      const owned = new Set(paper.map((surface) => surface.name));
      if (lid) {
        expect(spec.shape).toBe("square-rolled-rim");
        expect(verifiedValue(variant.hasLid)).toBe(true);
        const geometry = variant.lid!.geometry;
        const vertices: number[] = [];
        const rimNode = body.getObjectByName("Body.Rim")!;
        const rim = worldSurface(
          surfaces.get(rimNode.userData.meshName)!,
          rimNode,
        );
        const rimTop = bounds(rim.positions).top / 1000;
        const rimGauge = verifiedValue(variant.body.rimThicknessMm)! / 1000;
        let floor = Infinity;
        lid.traverse((obj) => {
          if (!obj.userData.meshName) return;
          const s = surfaces.get(obj.userData.meshName)!;
          expect(owned.has(s.name)).toBe(false);
          owned.add(s.name);
          const material = gltf.materials[s.material];
          expect(material.name).toBe("ClearPET");
          expect(
            material.extensions?.KHR_materials_transmission?.transmissionFactor,
          ).toBeGreaterThan(0);
          expect(s.normals.length).toBe(s.positions.length);
          const shell = worldSurface(s, obj);
          const points = shell.positions;
          let bottom = Infinity;
          for (let i = 0; i < points.length; i += 3) {
            bottom = Math.min(bottom, points[i + 1]);
            vertices.push(points[i], points[i + 1], points[i + 2]);
          }
          floor = Math.min(floor, bottom);
          const overlapStart = Math.max(bottom, rimTop - rimGauge);
          const overlapEnd = Math.min(bounds(points).top / 1000, rimTop);
          if (overlapEnd > overlapStart) {
            for (let k = 1; k <= 9; k++) {
              const y = overlapStart + ((overlapEnd - overlapStart) * k) / 10;
              expect(wallCrossingsAtHeight(shell, rim, y)).toBe(0);
            }
          }
        });
        expect(vertices.length).toBeGreaterThan(0);
        const positions = Float32Array.from(vertices);
        const outer = bounds(positions),
          skirt = bounds(positions, floor),
          top = bounds(positions, outer.top / 1000);
        const verified = (
          key:
            | "baseLengthMm"
            | "baseWidthMm"
            | "topLengthMm"
            | "topWidthMm"
            | "heightMm",
        ) => {
          const value = verifiedValue(geometry[key]);
          expect(value).toBeDefined();
          return value!;
        };
        matchMm(skirt.width, verified("baseLengthMm"));
        matchMm(skirt.depth, verified("baseWidthMm"));
        matchMm(outer.width, verified("baseLengthMm"));
        matchMm(outer.depth, verified("baseWidthMm"));
        matchMm(top.width, verified("topLengthMm"));
        matchMm(top.depth, verified("topWidthMm"));
        matchMm(outer.top - floor * 1000, verified("heightMm"));
        const seated = verifiedValue(variant.seatedHeightMm);
        if (seated !== undefined) matchMm(outer.top, seated);
      } else {
        expect(gltf.materials.some((m) => m.name === "ClearPET")).toBe(false);
      }
      expect(owned).toEqual(new Set(surfaces.keys()));
      const part = variant.body,
        g = part.geometry;
      const s = (name: string) => surfaces.get("Body." + name)!;
      const lower = bounds(s("Exterior").positions, 0),
        upper = bounds(s("Rim").positions);
      const base =
        verifiedValue(g.baseLengthMm) ?? verifiedValue(g.baseDiameterMm)!;
      const top =
        verifiedValue(g.topLengthMm) ?? verifiedValue(g.topDiameterMm)!;
      matchMm(lower.width, base);
      matchMm(lower.depth, verifiedValue(g.baseWidthMm) ?? base);
      matchMm(upper.width, top);
      matchMm(upper.depth, verifiedValue(g.topWidthMm) ?? top);
      matchMm(upper.top, verifiedValue(g.heightMm)!);
      expect([...edgeUses(paper).values()].every((v) => v === 2)).toBe(true);
      expect(s("Underside").normals[1]).toBeCloseTo(-1, 4);
      expect(s("Floor").normals[1]).toBeCloseTo(1, 4);
      expect(s("Underside").material).toBe(s("Exterior").material);
      expect(s("Floor").material).toBe(s("Interior").material);
      if (spec.shape !== "box") {
        const outside = gltf.materials[s("Exterior").material],
          lining = gltf.materials[s("Interior").material];
        for (const mat of [
          outside,
          lining,
          gltf.materials[s("Rim").material],
        ]) {
          expect(mat.pbrMetallicRoughness.metallicFactor).toBe(0);
          expect(mat.pbrMetallicRoughness.roughnessFactor).toBeLessThan(0.28);
          expect(
            mat.extensions?.KHR_materials_clearcoat?.clearcoatFactor,
          ).toBeGreaterThan(0.6);
          if (cornerCup) {
            expect(
              mat.extensions?.KHR_materials_clearcoat?.clearcoatRoughnessFactor,
            ).toBeGreaterThan(0.14);
            expect(mat.normalTexture?.scale).toBeGreaterThan(0);
            expect(mat.normalTexture?.scale).toBeLessThan(0.31);
          }
        }
        expect(lining.pbrMetallicRoughness.roughnessFactor!).toBeLessThan(
          outside.pbrMetallicRoughness.roughnessFactor!,
        );
        const sample = spec.colors.find(
          (c) =>
            verifiedValue(c.name)?.en === spec.modelAppearance!.sampleColor.en,
        )!;
        const hex = verifiedValue(sample.hex) ?? sample.display!.hex;
        const srgb = (material: typeof outside) =>
          material.pbrMetallicRoughness
            .baseColorFactor!.slice(0, 3)
            .map((c) =>
              Math.round(
                255 *
                  (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055),
              ),
            )
            .map((n) => n.toString(16).padStart(2, "0"))
            .join("");
        expect("#" + srgb(outside)).toBe(hex.toLowerCase());
        const paper = sample.liningDisplay?.hex ?? hex;
        expect("#" + srgb(lining)).toBe(paper.toLowerCase());
        if (sample.liningDisplay)
          expect("#" + srgb(gltf.materials[s("Rim").material])).toBe(
            paper.toLowerCase(),
          );
      } else {
        expect(
          gltf.materials[s("Floor").material].pbrMetallicRoughness
            .baseColorFactor,
        ).toEqual(
          gltf.materials[s("Exterior").material].pbrMetallicRoughness
            .baseColorFactor,
        );
      }
      if (verifiedValue(part.rimWidthMm)) {
        // 管口要突出侧壁。旧版卷管虽然量到 2 mm，侧纸却伸出了大部分管下空间。
        const wall = bounds(s("Exterior").positions);
        const clearance =
          Math.min(upper.width - wall.width, upper.depth - wall.depth) / 2;
        expect(clearance).toBeGreaterThan(
          verifiedValue(part.rimWidthMm)! * 0.6,
        );
        const sections = Array.from({ length: 24 }, (_, i) =>
          rimSection(
            s("Rim"),
            spec.shape === "round-rolled-rim"
              ? 0.0071 + i * 0.2688
              : -0.123 + i * 0.0111,
          ),
        );
        expect(sections.every((section) => section.layers >= 4)).toBe(true);
        const median = (axis: "width" | "thickness") =>
          sections.map((v) => v[axis]).sort((a, b) => a - b)[12];
        matchMm(median("width"), verifiedValue(part.rimWidthMm)!);
        matchMm(median("thickness"), verifiedValue(part.rimThicknessMm)!);
        if (spec.shape === "round-rolled-rim") {
          const y = sections.map((v) => v.top);
          expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(0.2);
        }
      }
      if (spec.shape === "round-rolled-rim") {
        expect(
          alignedAtlasEdges(s("Exterior"), upper.top * 0.0005),
        ).toBeGreaterThan(0.85);
        const pleats = verifiedValue(part.pleatCount)!;
        const uniform = 360 / pleats;
        for (const heightFraction of [
          0.23, 0.32, 0.42, 0.53, 0.63, 0.71, 0.78,
        ]) {
          const section = foldedSection(
            s("Exterior"),
            (upper.top * heightFraction) / 1000,
          );
          expect(section.folds).toBe(pleats);
          expect(section.minPitch).toBeGreaterThanOrEqual(uniform * 0.85);
          expect(section.maxPitch).toBeLessThanOrEqual(uniform * 1.15);
          expect(section.minPitch).toBeLessThan(uniform * 0.95);
          expect(section.maxPitch).toBeGreaterThan(uniform * 1.05);
        }
      }
      if (cornerCup) {
        const appearance = spec.modelAppearance!;
        const bottomWidth = verifiedValue(g.baseWidthMm)!;
        const topWidth = verifiedValue(g.topWidthMm)!;
        const perCorner = verifiedValue(part.pleatsPerCorner!)!;
        const photo = appearance.cornerRadiusMm;
        const baseRadius =
          verifiedValue(g.baseCornerRadiusMm) ??
          photo?.base?.value ??
          bottomWidth * appearance.baseCornerFraction!;
        const topRadius =
          verifiedValue(g.topCornerRadiusMm) ??
          photo?.top?.value ??
          topWidth * appearance.topCornerFraction!;
        const pressedCorners =
          spec.shape === "square-rolled-rim" ||
          (spec.shape === "rectangular-rolled-rim" &&
            variant.id === "80x40x40");
        if (pressedCorners) {
          for (const corner of pressedRimCorners(s("Rim"), topRadius)) {
            expect(corner.coverage).toBeGreaterThanOrEqual(42);
            expect(Math.abs(corner.radius - topRadius)).toBeLessThan(0.15);
            expect(corner.bumps).toBe(perCorner);
          }
        } else {
          for (const radius of cornerRadiiMm(s("Rim")))
            expect(Math.abs(radius - topRadius)).toBeLessThan(0.15);
        }
        for (const radius of cornerRadiiMm(s("Exterior"), 0))
          expect(Math.abs(radius - baseRadius)).toBeLessThan(0.15);
        for (const height of [
          0.1, 0.21, 0.34, 0.45, 0.57, 0.67, 0.76, 0.83, 0.89,
        ])
          expect(
            wallCrossingsAtHeight(
              s("Exterior"),
              s("Interior"),
              (height * upper.top) / 1000,
            ),
          ).toBe(0);
        const roll = s("Rim");
        let rollBottom = Infinity;
        for (let i = 1; i < roll.positions.length; i += 3)
          rollBottom = Math.min(rollBottom, roll.positions[i]);
        for (const wall of [s("Interior"), s("Exterior")]) {
          const wallTop = bounds(wall.positions).top / 1000;
          for (const f of [0.15, 0.35, 0.55, 0.75]) {
            const height = rollBottom + (wallTop - rollBottom) * f;
            expect(wallCrossingsAtHeight(wall, roll, height)).toBe(0);
          }
        }
        for (const f of [0.34, 0.57, 0.76]) {
          const radius = baseRadius * (1 - f) + topRadius * f;
          const center = (bottom: number, mouth: number) =>
            ((bottom * (1 - f) + mouth * f) / 2 - radius) / 1000;
          const section = foldedSection(
            s("Exterior"),
            (upper.top * f) / 1000,
            center(base, top),
            center(bottomWidth, topWidth),
          );
          expect(section.corners).toEqual(Array(4).fill(perCorner));
          expect(section.flatFolds).toBe(0);
          expect(section.folds).toBe(verifiedValue(part.pleatCount));
          expect(section.foldDepthsMm).toHaveLength(section.folds);
          for (const depth of section.foldDepthsMm) {
            // M61 104、108 通过稿的纸层比原来的浅折厚，必须有叠压。此处只检验模型，与实测纸厚无关。
            if (pressedCorners) {
              expect(depth).toBeGreaterThan(0.35);
              expect(depth).toBeLessThan(0.54);
            } else {
              expect(depth).toBeGreaterThan(0.015);
              expect(depth).toBeLessThan(0.3);
            }
          }
          if (spec.shape === "rectangular-rolled-rim")
            expect(section.clockwiseFolds).toBe(16);
        }
      }
    });
  }
});
