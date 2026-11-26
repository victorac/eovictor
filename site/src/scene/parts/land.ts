// The land's small movements: the forest sways a little in the wind, and the
// foam along the shore breathes in and out.
import type { MeshLambertMaterial, Mesh } from "three";
import type { Ctx, Part } from "./part";

export function createLand(ctx: Ctx): Part {
  const forestMats = new Set<MeshLambertMaterial>();
  ctx.world.getObjectByName("Forest")?.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => forestMats.add(x as MeshLambertMaterial));
  });
  for (const mat of forestMats) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uWind = ctx.time;
      s.vertexShader =
        "uniform float uWind;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
         transformed.x += 0.012 * sin(uWind * 1.1 + position.x * 7.0 + position.y * 3.0);`,
        );
    };
  }
  const foam = ctx.mats.get("foam") as MeshLambertMaterial | undefined;
  // palms (none at the moment: PALMS in art/build_town.py) nod in the wind
  const palms = ctx.world.children.filter((c) => c.name.startsWith("Palm_"));
  const palmBase = palms.map((p) => p.rotation.clone());

  return {
    update({ t, dark }) {
      if (foam) foam.opacity = (dark ? 0.2 : 0.6) * (0.65 + 0.35 * Math.sin(t * 0.9));
      palms.forEach((p, i) => {
        p.rotation.x = palmBase[i].x + Math.sin(t * 0.9 + i * 1.7) * 0.025;
        p.rotation.z = palmBase[i].z + Math.sin(t * 0.7 + i * 0.9) * 0.03;
      });
    },
  };
}
