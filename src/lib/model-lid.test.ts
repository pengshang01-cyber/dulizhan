import { BoxGeometry, Box3, Group, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { removableLid } from "./model-lid";

it("没有独立盖组件时不提供盖子操作", () => {
  expect(removableLid(new Group())).toBeUndefined();
});

it("沿世界竖直方向提盖，重复操作可复位，不移动杯身", () => {
  const parent = new Group();
  parent.rotateX(Math.PI / 2);
  const lid = new Mesh(new BoxGeometry(1, 1, 0.25));
  lid.name = "Lid";
  lid.position.z = -0.5;
  parent.add(lid);
  const origin = lid.getWorldPosition(new Vector3());
  const height = new Box3().setFromObject(lid).getSize(new Vector3()).y;
  const move = removableLid(parent)!;
  move("open");
  move("open");
  const opened = lid.getWorldPosition(new Vector3()).sub(origin);
  expect(opened.x).toBeCloseTo(0);
  expect(opened.z).toBeCloseTo(0);
  expect(opened.y).toBeCloseTo(height);
  move("hidden");
  expect(lid.visible).toBe(false);
  move("closed");
  expect(lid.visible).toBe(true);
  expect(lid.getWorldPosition(new Vector3()).distanceTo(origin)).toBeCloseTo(0);
  expect(parent.position.length()).toBe(0);
});
