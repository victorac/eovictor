// The boats: the fisherman's canoe, the far canoe and the sailboat, rocking on
// the swell. The canoe follows the fisherman's day (world.ts): moored
// overnight, out at dawn and again in the afternoon. Here we only pose the
// model to match: he motors along, stops, lifts the net, casts it toward the
// viewer so its floats land on the water, waits, hauls it in, and turns round
// at either end of his patch. His arms and net are separate parts of the model,
// authored in the canoe's own space, so they simply ride along with the boat.
import { Color, Mesh, PlaneGeometry, PointLight, ShaderMaterial, type Object3D } from "three";
import { CANOE_Z, fisherAt, type Phase } from "../world";
import type { Ctx, Part } from "./part";
import { wave } from "./sea";

/** how far toward the viewer the net lands (fish.ts keeps clear of it) */
export const NET_SIDE = 1.1;

export function createBoats(ctx: Ctx): Part {
  const { scene, world } = ctx;
  const boats = ["Canoe", "CanoeFar", "FarSail"].map((n) => world.getObjectByName(n)).filter(Boolean) as Object3D[];
  boats.forEach((b, i) => {
    scene.attach(b);
    b.position.y += [0.04, 0.03, 0.1][i] ?? 0.03; // ride a little high, so the waves never swallow the hull (the sailboat's hull hangs below its origin)
  });
  const boatBase = boats.map((b) => ({ p: b.position.clone(), r: b.rotation.clone(), s: b.scale.clone() }));

  // the lantern on the canoe, lit at night
  const lantern = new PointLight(0xe3b567, 0, 3.5, 2);
  scene.add(lantern);

  const fisherBody = world.getObjectByName("Fisher");
  const armR = world.getObjectByName("ArmR");
  const armL = world.getObjectByName("ArmL");
  const netObj = world.getObjectByName("Net");
  const canoe = boats[0];
  if (canoe) {
    [fisherBody, armR, armL].forEach((o) => o && canoe.add(o));
    canoe.rotation.order = "XZY"; // tilt with the water first, then turn about the boat's own upright
  }
  if (netObj) {
    scene.add(netObj);
    netObj.visible = false;
  }

  const fs = { phase: "idle" as Phase, since: 0, until: 12, x: 0, z: CANOE_Z, heading: 0, last: 0, armR: -0.85, armL: -0.1, lean: 0 };
  const stepFisher = (t: number, now: Parameters<typeof fisherAt>[0]) => {
    const dt = Math.min(0.1, Math.max(0, t - fs.last));
    fs.last = t;
    const st = fisherAt(now);
    Object.assign(fs, { phase: st.phase, since: st.start, until: st.dur, x: st.x, z: st.z, heading: st.heading });
    [fisherBody, armR, armL].forEach((o) => o && (o.visible = st.aboard)); // ashore he walks about as one of the villagers
    const age = st.age;
    let tR = -0.85 + Math.sin(t * 2.3) * 0.03; // right hand back on the engine
    let tL = -0.1;
    let tLean = 0;
    switch (st.phase) {
      case "idle": // moored: his arms at rest
        tR = 0.08 + Math.sin(t * 0.7) * 0.03;
        tL = 0.05;
        break;
      case "ready": // lifts the net
        tR = tL = 0.7;
        tLean = -0.08;
        break;
      case "cast": // winds up, then throws
        if (age < 0.5) {
          tR = tL = -0.6;
          tLean = -0.15;
        } else {
          tR = tL = 2.1;
          tLean = 0.22;
        }
        break;
      case "wait":
        tR = 0.25 + Math.sin(t * 0.9) * 0.05;
        tL = 0.1;
        break;
      case "haul": // hand over hand
        tR = 0.75 + 0.5 * Math.sin(t * 4);
        tL = 0.75 - 0.5 * Math.sin(t * 4);
        tLean = 0.1 * Math.sin(t * 4);
        break;
    }
    // arms and body ease toward their poses
    const k = Math.min(1, dt * 7);
    fs.armR += (tR - fs.armR) * k;
    fs.armL += (tL - fs.armL) * k;
    fs.lean += (tLean - fs.lean) * k;
    if (armR) armR.rotation.z = fs.armR;
    if (armL) armL.rotation.z = fs.armL;
    if (fisherBody) fisherBody.rotation.z = fs.lean;
  };

  // the net's floats, on the water beside the boat
  const placeNet = (t: number, L: number, bx: number, by: number, bz: number) => {
    if (!netObj) return;
    const age = L - fs.since;
    const show = fs.phase === "cast" ? age > 0.5 : fs.phase === "wait" || fs.phase === "haul";
    netObj.visible = show;
    if (!show) return;
    let x = bx + 0.05, z = bz, y = 0, r = 0.2;
    if (fs.phase === "cast") {
      const u = Math.min(1, (age - 0.5) / 0.9);
      z = bz + NET_SIDE * Math.pow(u, 0.8);
      y = by + 0.25 + (wave(x, z, t) - by - 0.25) * u + 0.3 * Math.sin(Math.PI * u);
      r = 0.04 + 0.16 * u;
    } else if (fs.phase === "wait") {
      z = bz + NET_SIDE;
      y = wave(x, z, t) + 0.006;
      r = 0.2 + 0.012 * Math.sin(t * 1.5);
    } else {
      const u = Math.min(1, age / fs.until);
      z = bz + NET_SIDE * (1 - u * 0.9);
      y = wave(x, z, t) + 0.006 + 0.05 * u * Math.sin(u * 10);
      r = 0.2 * (1 - 0.75 * u);
    }
    netObj.position.set(x, y, z);
    netObj.scale.set(r, r, r);
  };

  // a soft reflection under the foreground canoe: a flat patch that is moved
  // with the boat itself, so the two can never disagree
  const reflMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: ctx.time, uColor: { value: new Color() } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uTime;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float g = 0.5 + 0.5 * sin(p.x * 9.0 + uTime * 0.9 + sin(p.y * 5.0) * 2.0);
        float a = (1.0 - smoothstep(0.5, 1.0, length(p))) * 0.8 * smoothstep(0.05, 0.55, g);
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const refl = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), reflMat);
  refl.scale.set(1.3, 1, 0.9);
  scene.add(refl);

  return {
    update({ t, now, dark }) {
      stepFisher(t, now);
      lantern.intensity = dark ? 2.1 + Math.sin(t * 7) * 0.12 + Math.sin(t * 3.1) * 0.08 : 0;
      boats.forEach((b, i) => {
        const base = boatBase[i];
        const x = i === 0 ? fs.x : base.p.x + Math.sin(t * 0.04 + i * 2) * 0.3;
        const z = i === 0 ? fs.z : base.p.z;
        // the canoe moves in depth (out to its patch and back to its mooring), and
        // is drawn smaller the farther off it is
        const f = i === 0 ? CANOE_Z / z : 1;
        b.scale.copy(base.s).multiplyScalar(f);
        b.position.set(x, base.p.y * f + wave(x, z, t), z);
        // rock with the water slope under the hull
        const sl = (wave(x + 0.3 * f, z, t) - wave(x - 0.3 * f, z, t)) / (0.6 * f);
        const sw = (wave(x, z + 0.2 * f, t) - wave(x, z - 0.2 * f, t)) / (0.4 * f);
        b.rotation.set(base.r.x + sw * 1.2, base.r.y + (i === 0 ? fs.heading : 0), base.r.z + sl * 1.2);
        if (i === 0) {
          lantern.position.set(x + 0.45 * f * Math.cos(fs.heading), b.position.y + 0.3 * f, z + 0.2 * f);
          refl.position.set(x, 0.014, z + 0.8 * f);
          refl.scale.set(1.3 * f, 1, 0.9 * f);
          placeNet(t, now.L, x, b.position.y, z);
        }
      });
    },
    recolor(p) {
      reflMat.uniforms.uColor.value.copy(p.sea_line);
    },
  };
}
