// Reads 3D model files. Each file is read once, however many parts use it.
import * as THREE from "three";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { type Assets, findAsset } from "./assets";
import type { Robot } from "./robot";
import type { Measure, Measures } from "./solids";

/** Called when pictures that belong on a 3D model have arrived, which is after the model itself. */
export const painting = { arrived: () => {} };

/** One grey pixel. */
const GREY = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYsmUXAARCAiMRW3N2AAAAAElFTkSuQmCC";

const read = new WeakMap<Uint8Array, THREE.Object3D>();

/** The model as it is in its file, before any scale or colour from the URDF. Clone it before changing it. */
export function loadMesh(filename: string, assets: Assets): THREE.Object3D {
  const path = findAsset(assets, filename);
  if (!path) throw new Error("missing");
  const bytes = assets.get(path)!;
  let object = read.get(bytes);
  if (!object) read.set(bytes, object = parse(path, bytes, assets));
  return object;
}
function parse(path: string, bytes: Uint8Array, assets: Assets): THREE.Object3D {
  const text = () => new TextDecoder().decode(bytes);
  const ext = path.split(".").pop()!.toLowerCase();
  if (ext === "stl") {
    const geometry = new STLLoader().parse(bytes.slice().buffer);
    geometry.computeVertexNormals(); // many exporters leave these as zeros, which draws black
    return new THREE.Mesh(geometry);
  }
  if (ext === "obj") return new OBJLoader().parse(text());
  if (ext === "dae") {
    const manager = new THREE.LoadingManager(() => painting.arrived());
    manager.setURLModifier((url) => {
      const image = findAsset(assets, decodeURIComponent(url));
      return image ? URL.createObjectURL(new Blob([assets.get(image)!.slice()])) : GREY; // a picture that never comes would leave the part black
    });
    const parsed = new ColladaLoader(manager).parse(text(), "");
    if (!parsed) throw new Error("unreadable");
    parsed.scene.quaternion.identity(); // three.js turns z-up files to y-up; URDF is already z-up
    const extras: THREE.Object3D[] = []; // some drawing programs leave outlines, lamps and cameras in the file
    parsed.scene.traverse((o) => {
      if (o instanceof THREE.Line || o instanceof THREE.Light || o instanceof THREE.Camera) extras.push(o);
      if (o instanceof THREE.Mesh && !o.geometry.getAttribute("normal")) o.geometry.computeVertexNormals(); // without these it draws black
    });
    for (const o of extras) o.removeFromParent();
    parsed.scene.userData.coloured = true;
    return parsed.scene;
  }
  throw new Error("unsupported");
}

/** Measures every 3D model the robot names, seen or used for collisions. Unreadable ones are left out. */
export function measureMeshes(robot: Robot, assets: Assets): Measures {
  const out: Measures = new Map();
  for (const name of meshNames(robot)) {
    try { const m = measure(loadMesh(name, assets)); if (m) out.set(name, m); } catch { /* reported as missing */ }
  }
  return out;
}
export const meshNames = (robot: Robot) => new Set(robot.links.flatMap((l) => [...l.shapes, ...l.collisions])
  .flatMap((s) => (s.geometry.kind === "mesh" ? [s.geometry.filename] : [])));

const measured = new WeakMap<THREE.Object3D, Measure | null>();
function measure(object: THREE.Object3D): Measure | null {
  const known = measured.get(object);
  if (known !== undefined) return known;
  object.updateMatrixWorld(true);
  const box = new THREE.Box3(), [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let volume = 0, triangles = 0;
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const at = o.geometry.getAttribute("position"), index = o.geometry.getIndex();
    const corner = (v: THREE.Vector3, i: number) => box.expandByPoint(v.fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld));
    const count = index?.count ?? at?.count ?? 0;
    for (let i = 0; i + 2 < count; i += 3) {
      corner(a, i); corner(b, i + 1); corner(c, i + 2);
      volume += a.dot(b.cross(c)) / 6; // signed, so a closed surface adds up to what's inside it
      triangles++;
    }
  });
  const out = box.isEmpty() ? null : { min: box.min.toArray(), max: box.max.toArray(), volume: Math.abs(volume), triangles };
  measured.set(object, out);
  return out;
}

/** Gazebo ignores collision shapes that don't say which way their surfaces face, so the robot would fall through the floor.
 *  Gives back the same shape as an STL, which always says, or null if the file is fine as it is. */
export function collidable(path: string, assets: Assets): Uint8Array | null {
  const text = () => new TextDecoder().decode(assets.get(path)!);
  const silent = /\.obj$/i.test(path) ? !/^vn /m.test(text())
    : /\.dae$/i.test(path) && ((t) => !/<vertices\b[^>]*>(?:(?!<\/vertices>)[\s\S])*semantic="NORMAL"/.test(t)
      && [...t.matchAll(/<(triangles|polylist|polygons)\b[\s\S]*?<\/\1>/g)].some(([part]) => !part.includes('semantic="NORMAL"')))(text());
  if (!silent) return null;
  const shape = loadMesh(path, assets);
  shape.updateMatrixWorld(true);
  const stl = new STLExporter().parse(shape, { binary: true }) as DataView;
  return new Uint8Array(stl.buffer, stl.byteOffset, stl.byteLength).slice();
}
