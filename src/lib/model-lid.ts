import { Box3, Vector3, type Object3D } from "three";

export type LidPosition = "closed" | "open" | "hidden";

// GLB 的 Lid 节点以合盖姿态导出。“打开”沿世界竖直方向提起可拆盖。
export function removableLid(model: Object3D) {
  const lid = model.getObjectByName("Lid");
  if (!lid?.parent) return;
  const bounds = new Box3().setFromObject(lid);
  const height = bounds.max.y - bounds.min.y;
  if (!Number.isFinite(height) || height <= 0) return;
  const closed = lid.position.clone();
  const raised = lid.getWorldPosition(new Vector3());
  raised.y += height;
  lid.parent.worldToLocal(raised);
  return (position: LidPosition) => {
    lid.visible = position !== "hidden";
    lid.position.copy(position === "open" ? raised : closed);
  };
}
