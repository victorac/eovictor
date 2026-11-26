// Gulls: the drawing's little "m" shape, two curved wings that flap as they
// drift across. One ribbon each; its points are bent every frame. Where they
// fly is in settings.ts. By day only.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial } from "three";
import { gulls as SPECS } from "../settings";
import { TZ_SEED } from "../world";
import type { Ctx, Part } from "./part";

const N = 10; // segments per wing

export function createGulls(ctx: Pick<Ctx, "scene">): Part {
  const mat = new MeshBasicMaterial({ side: DoubleSide, transparent: true, opacity: 0.55 });
  const index: number[] = [];
  for (let i = 0; i < N * 2; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const bend = (geo: BufferGeometry, flap: number) => {
    const pos = geo.attributes.position as BufferAttribute;
    for (let i = 0; i <= N * 2; i++) {
      const x = (i / N - 1) * 0.7; // -0.7 … 0.7: tip to tip
      const u = Math.abs(x) / 0.7;
      // each wing arcs up and out and then dips at the tip; flap swings it
      const y = (0.12 + 0.18 * flap) * Math.sin(Math.PI * u * 0.9) - 0.1 * flap * u * u;
      const th = 0.03 + 0.03 * (1 - u);
      pos.setXYZ(i * 2, x, y + th, 0);
      pos.setXYZ(i * 2 + 1, x, y - th, 0);
    }
    pos.needsUpdate = true;
  };
  const gulls = SPECS.map((s, i) => {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array((N * 2 + 1) * 2 * 3), 3));
    geo.setIndex(index);
    bend(geo, 0);
    const g = new Mesh(geo, mat);
    g.frustumCulled = false;
    ctx.scene.add(g);
    return { ...s, g, geo, i };
  });

  return {
    update({ t, E, dark }) {
      gulls.forEach((s) => {
        const span = 90;
        const x = ((((s.x + TZ_SEED * 11 + E * s.speed) % span) + span) % span) - span / 2;
        s.g.position.set(x, s.y + Math.sin(t * 0.8 + s.i) * 0.25, s.z);
        // a few quick beats, then a glide
        const beat = Math.sin(t * 4.5 + s.i * 2);
        const glide = 0.5 + 0.5 * Math.sin(t * 0.35 + s.i * 1.7);
        bend(s.geo, glide > 0.45 ? beat : 0.2 + 0.1 * beat);
        s.g.visible = !dark;
      });
    },
    recolor(p) {
      mat.color.copy(p.wall).multiplyScalar(0.35);
    },
  };
}
