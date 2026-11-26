// Clouds: soft, indistinct masses. Each is a sheet facing the camera, far off,
// painted in a shader from layers of noise under a loose oval: no outline at
// all, just thicker and thinner haze, lit a little from above where it thins
// out. The noise slowly drifts, so the shapes shift and come apart as they
// cross. Which clouds there are is in settings.ts.
import { Color, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { clouds as SPECS } from "../settings";
import { F, TZ_SEED } from "../world";
import type { Ctx, Part } from "./part";

// Two kinds of cloud, drawn by the same shader:
//   0  a long, thin streak, stretched along the sky and darker underneath
//   2  a soft puff of haze
const CLOUD_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uSeed, uAspect, uTime, uType;
  uniform vec3 uTop, uBot;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 5; i++) { v += a * vn(p); p = m * p; a *= 0.5; }
    return v;
  }
  // how thick the cloud is here (0 = clear sky)
  float density(vec2 e) {
    if (uType < 0.5) {
      // streak: thin, tapering at the ends, noise stretched along its length
      vec2 c = vec2(e.x / (uAspect * 0.5), (e.y - 0.5) / 0.3);
      float oval = 1.0 - pow(abs(c.x), 2.6) - c.y * c.y;
      float n = fbm(vec2(e.x * 0.55, e.y * 6.0) + vec2(uTime * 0.008, 0.0) + uSeed);
      float m = fbm(vec2(e.x * 2.0, e.y * 14.0) - vec2(uTime * 0.015, 0.0));
      return oval * 1.05 + (n - 0.5) * 1.5 + (m - 0.5) * 0.3;
    }
    vec2 c = vec2(e.x / (uAspect * 0.5), (e.y - 0.4) / 0.5); // soft puff: a loose oval, flatter underneath
    c.y *= c.y < 0.0 ? 1.7 : 1.0;
    float n = fbm(e * 2.4 + vec2(uTime * 0.012, 0.0) + uSeed);
    float m = fbm(e * 5.5 - vec2(uTime * 0.02, 0.0));
    return (1.0 - dot(c, c)) * 1.15 + (n - 0.5) * 1.3 + (m - 0.5) * 0.35;
  }
  void main() {
    vec2 e = vec2((vUv.x - 0.5) * uAspect, vUv.y);
    float dn = density(e);
    float a;
    float light;
    vec3 shade;
    if (uType < 0.5) {
      a = smoothstep(0.1, 0.7, dn) * 0.85;
      float up = density(e + vec2(0.0, 0.06));
      light = clamp(0.35 + (dn - up) * 4.0 + (e.y - 0.4) * 0.6, 0.0, 1.0);
      shade = mix(uBot * 0.78, uTop * 0.95, light); // a streak is mostly grey underneath
    } else {
      a = smoothstep(0.12, 0.78, dn) * 0.8;
      float up = density(e + vec2(0.0, 0.07));
      light = clamp(0.5 + (dn - up) * 5.0 + (e.y - 0.4) * 0.5, 0.0, 1.0);
      shade = mix(uBot, uTop, light);
    }
    gl_FragColor = vec4(shade, a);
    #include <colorspace_fragment>
  }
`;

const hash01 = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

export function createClouds(ctx: Pick<Ctx, "scene" | "time">): Part {
  const colors = { uTop: { value: new Color() }, uBot: { value: new Color() } };
  const geo = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  // each at its own height and distance; sizes are real, so perspective does the rest
  const clouds = SPECS.map((spec, i) => {
    const k = spec.d / F; // world units per drawing pixel at that distance
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSeed: { value: i * 3.7 + 1 },
        uAspect: { value: spec.aspect },
        uType: { value: spec.type },
        uTime: ctx.time,
        ...colors,
      },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: CLOUD_FRAG,
    });
    const m = new Mesh(geo, mat);
    m.scale.set(spec.W, spec.W / spec.aspect, 1);
    const x0 = (hash01(i + 31 + TZ_SEED * 7.7) * 2600 - 1300) * k; // the clouds over Tokyo are not the clouds over São Paulo
    m.position.set(x0, spec.alt, -spec.d);
    ctx.scene.add(m);
    return { g: m, k, x0, speed: 0.7 + hash01(i + 41) * 0.9 }; // the same wind for all, so near ones sweep by faster
  });

  return {
    update({ E }) {
      clouds.forEach((c) => {
        // where the wind has got it to by now, wrapped round the width of the sky
        const R = 1500 * c.k;
        c.g.position.x = ((((c.x0 + c.speed * E + R) % (2 * R)) + 2 * R) % (2 * R)) - R;
      });
    },
    recolor(p) {
      colors.uTop.value.copy(p.cloud_top);
      colors.uBot.value.copy(p.cloud_bot);
    },
  };
}
