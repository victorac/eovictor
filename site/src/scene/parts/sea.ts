// The sea: flat colour with the drawing's short wavy strokes coming and going,
// painted by a shader over a grid fanned out from the camera. The same gentle
// swell (wave) lifts the grid and, in JS, rocks the boats.
import { BufferAttribute, Color, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { waves } from "../settings";
import { EYE, F, HORIZON, VB_W } from "../world";
import type { Ctx, Part } from "./part";

const amp = (z: number) => 0.014 / (1 + Math.max(-z, 1) * 0.02);
/** the height of the water at (x, z) at time t */
export const wave = (x: number, z: number, t: number) =>
  amp(z) *
  (0.55 * Math.sin(2.2 * x + 0.9 * t + 0.5 * z) +
    0.4 * Math.sin(1.3 * z - 0.7 * t + 0.8 * x) +
    0.25 * Math.sin(4.1 * x + 1.7 * t - 1.1 * z));

const SEA_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  float wave(float x, float z, float t) {
    float a = 0.014 / (1.0 + max(-z, 1.0) * 0.02);
    return a * (0.55 * sin(2.2 * x + 0.9 * t + 0.5 * z)
              + 0.4 * sin(1.3 * z - 0.7 * t + 0.8 * x)
              + 0.25 * sin(4.1 * x + 1.7 * t - 1.1 * z));
  }
  void main() {
    vec3 p = position;
    p.y += wave(p.x, p.z, uTime);
    vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const SEA_FRAG = /* glsl */ `
  uniform vec3 uSea, uLine, uHaze, uFoam;
  uniform float uTime, uAA, uCamX;
  varying vec3 vWorld;
  const float F = ${F}.0;
  const float EYE = ${EYE};
  const float HZ = ${HORIZON}.0;

  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    // where this bit of water is on the original drawing (a 2400 x 300 view)
    float d = max(-vWorld.z, 0.5);
    float sx = (vWorld.x - uCamX) / d * F + 1200.0;
    float sy = HZ + F * EYE / d;

    // flat water, a little hazier toward the horizon
    vec3 col = mix(uSea, uHaze, smoothstep(60.0, 1300.0, d) * 0.2);

    // the drawn waves: short wavy strokes. Each cell of the drawing keeps
    // giving birth to them: one fades in, drifts a little and fades out, and
    // the next one appears somewhere else in the cell, with its own length and
    // phase
    float rowH = 30.0, cellW = 260.0;
    vec2 id = vec2(floor(sx / cellW), floor((sy - HZ) / rowH));
    float life = ${waves.life[0].toFixed(2)} + ${(waves.life[1] - waves.life[0]).toFixed(2)} * h21(id + 3.7);      // seconds, per cell: they never beat together
    float tt = uTime / life + h21(id + 9.1) * 10.0;
    float epoch = floor(tt);
    float age = fract(tt);
    vec2 ie = id + vec2(epoch * 37.1, epoch * 11.7);
    float r1 = h21(ie), r2 = h21(ie + 17.3), r3 = h21(ie + 41.7), r4 = h21(ie + 5.9);
    if (r1 > ${(1 - waves.share).toFixed(3)} && sy > HZ + 5.0) {
      float near = smoothstep(0.0, 90.0, sy - HZ);
      float env = sin(3.14159 * age);
      env *= env;
      // it swells as it rises, and shrinks as it dies away
      // most are small, a few are big
      float size = mix(0.4, 1.8, r2 * r2 * r2);
      float len = mix(20.0, 70.0, near) * size * (0.55 + 0.45 * env);
      // and rolls along, toward the viewer
      float cx = (id.x + 0.5) * cellW + (r3 - 0.5) * (cellW - len - 24.0) + (age - 0.5) * 14.0;
      float cy = HZ + (id.y + 0.25 + 0.3 * r4) * rowH + (age - 0.5) * 10.0;
      float lx = sx - cx;
      float u = clamp(lx / (len * 0.5), -1.0, 1.0);
      // the crest bulges up in the middle, with a little ripple along it
      float arch = mix(1.0, 3.2, near) * (0.5 + 0.5 * size) * (0.4 + 0.6 * env) * (1.0 - u * u);
      float crestY = cy - arch + 0.5 * sin(lx * 0.2 + uTime * 0.6 + r2 * 6.2832);
      float w = max(1.0, uAA * 0.8);
      float ends = 1.0 - smoothstep(len * 0.5 - 4.0, len * 0.5, abs(lx));
      float crest = (1.0 - smoothstep(w - uAA, w + uAA, abs(sy - crestY))) * ends;
      // the trough behind it: a fainter, shorter line just below
      float troughY = crestY + 3.5 + 1.5 * near;
      float trough = (1.0 - smoothstep(w - uAA, w + uAA, abs(sy - troughY)))
                   * (1.0 - smoothstep(len * 0.3, len * 0.4, abs(lx)));
      col = mix(col, uLine, trough * 0.5 * env);
      col = mix(col, uLine, crest * env);
      // a touch of foam along the top of the crest, when it is at its height
      col = mix(col, uFoam, crest * 0.3 * smoothstep(0.35, 0.9, env) * (1.0 - abs(u)));
    }

    // the crisp horizon
    col = mix(col, uLine, 1.0 - smoothstep(173.0, 173.5, sy));

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export interface Sea extends Part {
  /** how wide a screen pixel is, in drawing units: keeps the strokes crisp */
  setPixel(aa: number): void;
  /** the camera's sideways sway, so the strokes stay put on the drawing */
  setCameraX(x: number): void;
}

export function createSea(ctx: Pick<Ctx, "scene" | "time">): Sea {
  // a grid fanned out from the camera, fine up close, coarse far away
  const COLS = 120, ROWS = 80;
  const pos = new Float32Array((COLS + 1) * (ROWS + 1) * 3);
  const idx: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    const d = 1.5 * Math.pow(1500 / 1.5, j / ROWS);
    for (let i = 0; i <= COLS; i++) {
      const x = -500 + (i * (VB_W + 1000)) / COLS; // drawing columns, well past both sides
      const k = (j * (COLS + 1) + i) * 3;
      pos[k] = ((x - VB_W / 2) * d) / F;
      pos[k + 1] = 0;
      pos[k + 2] = -d;
    }
  }
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, e = c + 1;
      idx.push(a, b, c, b, e, c);
    }
  }
  const geo = new PlaneGeometry(1, 1);
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  const mat = new ShaderMaterial({
    vertexShader: SEA_VERT,
    fragmentShader: SEA_FRAG,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTime: ctx.time,
      uSea: { value: new Color() },
      uLine: { value: new Color() },
      uHaze: { value: new Color() },
      uFoam: { value: new Color() },
      uAA: { value: 1 },
      uCamX: { value: 0 },
    },
  });
  const sea = new Mesh(geo, mat);
  sea.frustumCulled = false;
  sea.renderOrder = -10; // first of all: it does not hide what is under it (the fish)
  ctx.scene.add(sea);

  const u = mat.uniforms;
  return {
    update() {},
    recolor(p) {
      u.uSea.value.copy(p.sea);
      u.uLine.value.copy(p.sea_line);
      u.uHaze.value.copy(p.haze);
      u.uFoam.value.copy(p.foam);
    },
    setPixel: (aa) => (u.uAA.value = aa),
    setCameraX: (x) => (u.uCamX.value = x),
  };
}
