// Fish: schools passing under the surface. A real fish model (made in Blender)
// placed in the water at its real size, so a fish far off is small and a near
// one is bigger. Each fish has its own place in the school, drifts about it and
// sways as it swims, so the school is a loose shoal and not a block. A school
// rises into view, swims straight across (along the water, never up and down),
// and sinks away again.
//
// Which school is in the water, and where, comes from the clock (world.ts):
// some stretches of time have one pass through, quickly, and never two at once.
// If the net lands close to it, it speeds off and is gone sooner. How often
// they come is in settings.ts.
import { DoubleSide, InstancedMesh, MeshBasicMaterial, Object3D, type Mesh } from "three";
import { FISH_MAX, fisherLanding, schoolAt } from "../world";
import { NET_SIDE } from "./boats";
import type { Ctx, Part } from "./part";

const FISH_LEN = 0.1; // world units: about 0.4 m, with the canoe 4-5 m long
const smoothstep = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export function createFish(ctx: Ctx): Part {
  const src = ctx.world.getObjectByName("Fish") as Mesh | undefined;
  src?.removeFromParent();
  const mat = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, opacity: 0 });
  // the tail flicks: its tip is drawn in and out as it beats, and bobs a little
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.time;
    sh.vertexShader =
      "uniform float uTime;\n" +
      sh.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float ph = uTime * 9.0 + instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 1.7;
         float tail = smoothstep(-0.25, -0.8, position.x);
         transformed.x *= 1.0 - 0.14 * abs(sin(ph)) * tail;
         transformed.z += sin(ph) * 0.05 * tail;`,
      );
  };
  let mesh: InstancedMesh | null = null;
  if (src) {
    mesh = new InstancedMesh(src.geometry, mat, FISH_MAX);
    mesh.count = 0;
    mesh.frustumCulled = false;
    ctx.scene.add(mesh);
  }
  const dummy = new Object3D();

  return {
    update({ t, now }) {
      const S = schoolAt(now);
      if (!S || !mesh) {
        mat.opacity = 0;
        if (mesh) mesh.count = 0;
        return;
      }
      let after = 0; // seconds since a net landed near it
      const land = fisherLanding(now);
      if (land && land.t >= S.start && land.t < S.start + S.T) {
        const netX = land.x + 0.05;
        const netZ = land.z + NET_SIDE;
        const cxThen = S.X + S.dir * S.v * (land.t - S.start);
        if (Math.hypot(cxThen - netX, S.Z - netZ) < 2.4) after = Math.max(0, now.L - land.t);
      }
      const eff = S.age + 1.5 * after; // it swims off faster once the net has landed
      const u = Math.min(1, eff / S.T);
      const seen = smoothstep(0, 0.3, u) * (1 - smoothstep(0.62, 1, u)); // rises into view, then sinks away
      mat.opacity = seen * 0.7;
      if (seen < 0.01) {
        mesh.count = 0;
        return;
      }
      const cx = S.X + S.dir * S.v * eff;
      const open = 0.8 + 0.35 * Math.sin(u * Math.PI); // the shoal loosens as it rises
      for (let k = 0; k < S.n; k++) {
        const a = S.p[k * 3], b = S.p[k * 3 + 1], c = S.p[k * 3 + 2];
        // its own station in the school, but always drifting about it, ahead and behind
        const r = Math.sqrt(a) * S.R * open, th = b * Math.PI * 2;
        const ox = Math.cos(th) * r + S.R * 0.22 * Math.sin(t * 0.5 + c * 6.28 + k);
        const oz = Math.sin(th) * r * 0.5 + S.R * 0.12 * Math.sin(t * 0.37 + a * 6.28);
        dummy.position.set(cx + ox, -(0.06 + 0.32 * c), S.Z + oz); // c: how deep it swims
        // a fish's tail beat sways its whole body a little
        dummy.rotation.set(0, (S.dir > 0 ? 0 : Math.PI) + 0.14 * Math.sin(t * 3.5 + c * 20), 0);
        dummy.scale.setScalar((FISH_LEN / 1.25) * (0.8 + 0.4 * c));
        dummy.updateMatrix();
        mesh.setMatrixAt(k, dummy.matrix);
      }
      mesh.count = S.n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    recolor(p) {
      mat.color.copy(p.school);
    },
  };
}
