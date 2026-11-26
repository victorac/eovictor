// The villagers (people.ts) are one small model drawn once per person, each
// with their own shirt colour (settings.ts). Where each one is, and whether
// they are out in the open at all, is read off the viewer's local time.
//
// Each house's windows are lit or dark by whether someone is at home and awake.
// The model gives every window vertex its house number (as the `_house`
// attribute); the shader picks that house's light from a short list.
import { Color, InstancedMesh, MeshLambertMaterial, Object3D, type Material, type Mesh, type MeshBasicMaterial } from "three";
import { HOUSES, PEOPLE, peopleAt, windowLights } from "../people";
import { shirts } from "../settings";
import type { Ctx, Part } from "./part";

export function createVillagers(ctx: Ctx): Part {
  // ── lit windows ──
  const lit = new Float32Array(HOUSES + 1); // how lit each house is now (fades)
  const litUniform = { value: new Float32Array(HOUSES + 1).fill(1) };
  const off = { value: new Color() }; // the glass when the light is out
  const windowMat = ctx.mats.get("window") as MeshBasicMaterial | undefined;
  if (windowMat) {
    windowMat.onBeforeCompile = (sh) => {
      sh.uniforms.uLit = litUniform;
      sh.uniforms.uOff = off;
      sh.vertexShader =
        "attribute float _house;\nvarying float vHouse;\n" +
        sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vHouse = _house;");
      sh.fragmentShader =
        `uniform float uLit[${HOUSES + 1}];\nuniform vec3 uOff;\nvarying float vHouse;\n` +
        sh.fragmentShader.replace(
          "vec4 diffuseColor = vec4( diffuse, opacity );",
          "vec4 diffuseColor = vec4( mix( uOff, diffuse, uLit[int( vHouse + 0.5 )] ), opacity );",
        );
    };
  }

  // ── people ──
  const src = ctx.world.getObjectByName("Person");
  src?.removeFromParent();
  const shirtMat = new MeshLambertMaterial({ color: 0xffffff }); // tinted per person
  shirtMat.clippingPlanes = [ctx.surface];
  const meshes: InstancedMesh[] = [];
  src?.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const name = (m.material as Material).name;
    const im = new InstancedMesh(m.geometry, name === "shirt" ? shirtMat : (ctx.mats.get(name) as Material), PEOPLE.length);
    im.frustumCulled = false;
    if (name === "shirt") PEOPLE.forEach((p, i) => im.setColorAt(i, new Color(shirts[p.tint % shirts.length])));
    ctx.scene.add(im);
    meshes.push(im);
  });

  const dummy = new Object3D();
  let lightsSet = false;
  let lightsT = 0;

  return {
    update({ t, now }) {
      const ps = peopleAt(now);
      // the windows follow who is at home (they come on and go off over a few seconds)
      const dtl = Math.min(0.2, Math.max(0, t - lightsT));
      lightsT = t;
      if (ps.length) {
        const goal = windowLights(now, ps);
        for (let i = 0; i <= HOUSES; i++) {
          lit[i] = lightsSet ? lit[i] + (goal[i] - lit[i]) * Math.min(1, dtl * 0.6) : goal[i];
          litUniform.value[i] = lit[i];
        }
        lightsSet = true;
      }
      ps.forEach((s, i) => {
        const walk = s.moving ? Math.sin(t * 7 + i * 1.7) : 0; // a little bob and sway as they walk
        dummy.position.set(s.x, s.y + Math.abs(walk) * 0.004, s.z);
        dummy.rotation.set(0, s.heading, walk * 0.06);
        dummy.scale.setScalar(s.visible ? 1 : 0.0001); // indoors, or away: not there at all
        dummy.updateMatrix();
        meshes.forEach((im) => im.setMatrixAt(i, dummy.matrix));
      });
      meshes.forEach((im) => {
        im.count = ps.length;
        im.instanceMatrix.needsUpdate = true;
      });
    },
    recolor(p, dark) {
      off.value.copy(dark ? p.sea : p.window); // dark glass at night; by day there is no difference
    },
  };
}
