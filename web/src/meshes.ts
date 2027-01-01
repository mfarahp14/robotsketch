// Reads 3D model files. Each file is read once, however many parts use it.
import * as THREE from "three";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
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

/** Gives an OBJ file the surface directions it lacks. Gazebo ignores shapes without them, so the robot would fall through the floor. */
export function withNormals(path: string, bytes: Uint8Array): Uint8Array {
  if (!/\.obj$/i.test(path)) return bytes;
  const lines = new TextDecoder().decode(bytes).split(/\r?\n/);
  if (lines.some((l) => l.startsWith("vn "))) return bytes;
  const points: THREE.Vector3[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  let normals = 0;
  const out = lines.map((line) => {
    const [kind, ...rest] = line.trim().split(/\s+/);
    if (kind === "v") points.push(new THREE.Vector3(...rest.slice(0, 3).map(Number)));
    if (kind !== "f" || rest.length < 3) return line;
    const [p, q, r] = rest.map((c) => { const i = parseInt(c, 10); return points[i < 0 ? points.length + i : i - 1] ?? points[0]; });
    const way = a.subVectors(q, p).cross(b.subVectors(r, p));
    if (way.lengthSq() === 0) way.set(0, 0, 1);
    normals++;
    return `vn ${way.normalize().toArray().map((v) => v.toFixed(5)).join(" ")}\nf ${rest.map((c) => { const [v, t = ""] = c.split("/"); return `${v}/${t}/${normals}`; }).join(" ")}`;
  });
  return normals ? new TextEncoder().encode(out.join("\n")) : bytes;
}
