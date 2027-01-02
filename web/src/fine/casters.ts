// What throws a shadow and what stands in a corner, looked up anew for each frame: a house or a square that is gone must not be drawn again, or
// its shape would go back to the graphics chip and stay there.
import * as T from '../../vendor/three.module.min.js';
import { isMesh } from '../wardrobe.ts';
import { mLeaf, mRoad, trustOf } from '../materials.ts';
export interface Casters {
  solid: T.Scene;
  leafy: T.Scene;
  ground: T.Scene;
  roads: T.Object3D[];
}
function bag(material: T.Material) {
  const s = new T.Scene();
  s.overrideMaterial = material;
  // What is in it belongs to the city, which has worked out by then where everything is.
  s.matrixWorldAutoUpdate = false;
  return s;
}
// meet: is told of every material that is in sight.
export function casters(scene: T.Scene, meet: (m: T.Material) => void) {
  const plain = new T.MeshBasicMaterial({ side: T.DoubleSide, colorWrite: false }),
    leaves = new T.MeshBasicMaterial({ map: mLeaf.map, alphaTest: 0.4, side: T.DoubleSide, colorWrite: false }),
    all: Casters = { solid: bag(plain), leafy: bag(leaves), ground: bag(plain), roads: [] };
  const sort = (o: T.Object3D, m: T.Material | T.Material[]) => {
    if (Array.isArray(m)) {
      for (const one of m) meet(one);
      all.ground.children.push(o); // the plain land of horizon.ts
      return true;
    }
    meet(m);
    if (o.name === 'grass') return true; // extra/grass.ts: too fine to throw a shadow
    if (m === mRoad) all.roads.push(o);
    if (!(m instanceof T.MeshLambertMaterial) || m.transparent || m === mRoad) return false;
    if (trustOf(m)) all.ground.children.push(o);
    else if (m.alphaTest && m.map) all.leafy.children.push(o);
    else all.solid.children.push(o);
    return true;
  };
  const gather = (o: T.Object3D) => {
    if (!o.visible) return;
    // The library draws what is inside a thing together with it.
    if (isMesh(o) && sort(o, o.material)) return;
    for (const c of o.children) gather(c);
  };
  return {
    all,
    look() {
      for (const s of [all.solid, all.leafy, all.ground]) s.children.length = 0;
      all.roads.length = 0;
      gather(scene);
    },
    dispose() {
      for (const s of [all.solid, all.leafy, all.ground]) s.children.length = 0;
      plain.dispose();
      leaves.dispose();
    },
  };
}
