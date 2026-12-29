import {
  Color,
  FrontSide,
  Mesh,
  MeshPhysicalMaterial,
  ShaderMaterial,
} from "three";
import type { ModelStudio } from "./model-studio";

// 与工厂转动查看的版本共用薄片反光效果。透明片有内、外两面，正常写入深度会遮住后沿。
export function lightClearLid(studio: ModelStudio) {
  studio.model?.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const original = part.material;
    if (
      !(original instanceof MeshPhysicalMaterial) ||
      original.name !== "clear-pet" ||
      original.transmission < 0.98
    )
      return;
    studio.scene.background = new Color(0xb6cbd2);
    part.material = new ShaderMaterial({
      name: original.name,
      uniforms: {
        eta: { value: original.ior },
        blur: { value: original.roughness },
      },
      transparent: true,
      side: FrontSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 normalView, eyeView;
        void main() {
          vec4 eye = modelViewMatrix * vec4(position, 1.);
          normalView = normalMatrix * normal;
          eyeView = -eye.xyz;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        varying vec3 normalView, eyeView;
        uniform float eta, blur;
        float strip(float x, float offset, float radius) {
          return 1. - smoothstep(radius, radius + max(blur, .001) * 1.65, abs(x - offset));
        }
        void main() {
          vec3 N = normalize(normalView), V = normalize(eyeView);
          vec3 R = reflect(-V, N);
          float facing = clamp(dot(N, V), 0., 1.);
          float F0 = pow((eta - 1.) / (eta + 1.), 2.);
          float fresnel = F0 + (1. - F0) * pow(1. - facing, 5.);
          // 四条柔光随视角移动，让前后两侧的弯角和扣边都能看见。
          float soft = strip(R.x, -.69, .04) * smoothstep(-.6, .30, R.z)
                     + strip(R.x, .925, .023) * smoothstep(-.58, .18, R.z)
                     + strip(R.y, .80, .044) * smoothstep(-.88, .26, -R.x)
                     + strip(R.y, -.74, .024) * smoothstep(-.91, .22, R.x);
          float fill = .12 + .43 * max(R.y, 0.) * max(0., R.z);
          vec3 panel = mix(vec3(.014, .025, .037), vec3(.68, .82, .9), fill);
          float rim = .14 * pow(1. - facing, 1.3);
          float alpha = clamp(fresnel * 1.25 + rim + .012, 0., .975);
          float beam = min(soft, 1.) * (.13 + .57 * sqrt(fresnel));
          vec3 rgb = mix(panel, vec3(1.), beam / (beam + alpha * .25));
          gl_FragColor = vec4(rgb, clamp(alpha + beam, .01, .98));
          #include <colorspace_fragment>
        }`,
    });
    original.dispose();
  });
  studio.render();
}
