// Sizes, weights and turning inertia of shapes. Pure arithmetic, used by the presets and the check-up.
import { Box3, Matrix3, Matrix4, Vector3 } from "three";
import { type Geometry, type Inertial, type Shape, type Vec3, poseMatrix } from "./robot";

/** kg/m3: roughly a 3D-printed part with some hardware in it. */
export const DENSITY = 600;

/** What a 3D model file measures before the URDF's own scale: metres, if the file is right. */
export interface Measure { min: Vec3; max: Vec3; volume: number; triangles: number }
/** Every 3D model that could be read, keyed by its path as written in the URDF. */
export type Measures = Map<string, Measure>;

export interface Solid {
  center: Vec3;
  size: Vec3; // the box it fits in
  volume: number;
  spread: Vec3; // inertia around x, y and z through the centre, per kg
}
const boxSpread = (size: Vec3): Vec3 => {
  const [x, y, z] = size.map((v) => Math.max(v, Math.max(...size) * 0.01)); // a perfectly flat part has impossible inertia once rounded
  return [(y * y + z * z) / 12, (x * x + z * z) / 12, (x * x + y * y) / 12];
};

/** A 3D model counts as the box around it, with the model's own volume where it has a believable one. */
export function solidOf(g: Exclude<Geometry, { kind: "mesh" }>): Solid;
export function solidOf(g: Geometry, measures: Measures): Solid | null;
export function solidOf(g: Geometry, measures?: Measures): Solid | null {
  if (g.kind === "box") return { center: [0, 0, 0], size: g.size, volume: g.size[0] * g.size[1] * g.size[2], spread: boxSpread(g.size) };
  if (g.kind === "sphere") {
    const d = g.radius * 2, i = 0.4 * g.radius ** 2;
    return { center: [0, 0, 0], size: [d, d, d], volume: (4 / 3) * Math.PI * g.radius ** 3, spread: [i, i, i] };
  }
  if (g.kind === "cylinder") {
    const { radius: r, length: l } = g, side = (3 * r * r + l * l) / 12;
    return { center: [0, 0, 0], size: [2 * r, 2 * r, l], volume: Math.PI * r * r * l, spread: [side, side, (r * r) / 2] };
  }
  const m = measures?.get(g.filename);
  if (!m) return null;
  const size = m.max.map((v, k) => (v - m.min[k]) * Math.abs(g.scale[k])) as Vec3;
  const center = m.max.map((v, k) => ((v + m.min[k]) / 2) * g.scale[k]) as Vec3;
  const box = size[0] * size[1] * size[2], own = m.volume * Math.abs(g.scale[0] * g.scale[1] * g.scale[2]);
  return { center, size, volume: own > box * 0.01 && own <= box * 1.001 ? own : box / 2, spread: boxSpread(size) };
}

/** The box, in the link's own frame, that holds all these shapes. Null if a size isn't known. */
export function boundsOf(shapes: Shape[], measures: Measures): Box3 | null {
  const all = new Box3();
  for (const s of shapes) {
    const solid = solidOf(s.geometry, measures);
    if (!solid) return null;
    const c = new Vector3(...solid.center), half = new Vector3(...solid.size).multiplyScalar(0.5);
    all.union(new Box3(c.clone().sub(half), c.clone().add(half)).applyMatrix4(poseMatrix(s.pose)));
  }
  return all.isEmpty() ? null : all;
}

/** Weight and inertia of these shapes taken as one rigid part. With no mass given, it's estimated from their volume. */
export function estimate(shapes: Shape[], measures: Measures, mass?: number): Inertial | null {
  const parts = [];
  for (const s of shapes) {
    const solid = solidOf(s.geometry, measures);
    if (!solid) return null;
    const at = poseMatrix(s.pose);
    parts.push({ solid, turn: new Matrix3().setFromMatrix4(new Matrix4().extractRotation(at)), center: new Vector3(...solid.center).applyMatrix4(at) });
  }
  const volume = parts.reduce((sum, p) => sum + p.solid.volume, 0);
  if (!(volume > 0)) return null;
  const total = mass ?? DENSITY * volume;
  const com = new Vector3();
  for (const p of parts) com.addScaledVector(p.center, p.solid.volume / volume);
  const sum = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (const { solid, turn, center } of parts) {
    const m = (total * solid.volume) / volume, d = center.clone().sub(com), e = turn.elements; // column by column
    const at = (r: number, c: number) => solid.spread.reduce((t, i, k) => t + e[k * 3 + r] * i * e[k * 3 + c], 0)
      + (r === c ? d.lengthSq() : 0) - d.getComponent(r) * d.getComponent(c);
    [at(0, 0), at(0, 1), at(0, 2), at(1, 1), at(1, 2), at(2, 2)].forEach((v, k) => { sum[k] += m * v; });
  }
  const [ixx, ixy, ixz, iyy, iyz, izz] = sum;
  return { pose: { xyz: com.toArray(), rpy: [0, 0, 0] }, mass: total, ixx, ixy, ixz, iyy, iyz, izz };
}

/** Inertia around the three natural axes, smallest first (eigenvalues of the symmetric matrix). */
export function principal(i: Inertial): Vec3 {
  const { ixx: a, iyy: b, izz: c, ixy: d, ixz: e, iyz: f } = i;
  const mean = (a + b + c) / 3;
  const p = Math.sqrt(((a - mean) ** 2 + (b - mean) ** 2 + (c - mean) ** 2 + 2 * (d * d + e * e + f * f)) / 6);
  if (!(p > 1e-12 * Math.abs(mean))) return [mean, mean, mean];
  const [x, y, z] = [a - mean, b - mean, c - mean];
  const half = (x * (y * z - f * f) - d * (d * z - f * e) + e * (d * f - y * e)) / (2 * p ** 3);
  const angle = Math.acos(Math.min(1, Math.max(-1, half))) / 3;
  const high = mean + 2 * p * Math.cos(angle), low = mean + 2 * p * Math.cos(angle + (2 * Math.PI) / 3);
  return [low, 3 * mean - high - low, high];
}
