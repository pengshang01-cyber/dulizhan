import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// The gallery and the offline 5039 reflection map use exactly the same studio lights.
export function studioLight(
  renderer: THREE.WebGLRenderer,
  neutralLights: boolean,
) {
  const pmrem = new THREE.PMREMGenerator(renderer),
    room = new RoomEnvironment();
  // 影棚条形柔光箱与低位反光板让卷管与内壁随旋转掠过高光。与背景一起预滤成一个环境贴图。
  const stripGeometry = new THREE.PlaneGeometry();
  const stripMaterial = new THREE.MeshBasicMaterial({
    color: neutralLights
      ? new THREE.Color(5, 5, 5)
      : new THREE.Color(15.5, 15.0, 14.3),
    side: THREE.DoubleSide,
  });
  for (const [x, y, z, w, h] of [
    [-5.8, 11, -5.8, 3.0, 9.0],
    [1.6, 15, 0.5, 2.8, 9.0],
    [3.2, 0.8, 4.5, 1.3, 3.5],
  ] as const) {
    const strip = new THREE.Mesh(stripGeometry, stripMaterial);
    strip.position.set(x, y, z);
    strip.scale.set(w, h, 1);
    strip.lookAt(0, 3.5, 0);
    room.add(strip);
  }
  const env = pmrem.fromScene(room, 0.012);
  room.dispose();
  pmrem.dispose();
  return env;
}
