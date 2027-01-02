// What's written on the drawing: the size a variable sets, or how far a joint can go, as a plan shows them.
// A mark is a line with a tick at each end and words beside it. Worked out here from the robot, and drawn in annotate.ts.
import { Vector3 } from "three";
import { type DrivenJoint, type Robot, type Vec3, drivenJoints, poseMatrix, tidyShown, withUnit } from "./robot";
import type { Measures } from "./solids";
import { middleOf, sizeOf } from "./stance";

/** Points in the frame of a part. */
interface Line { link: string; points: Vec3[] }
export interface Mark {
  /** Where the line could go. The place that's easiest to see is used. */
  places: Line[];
  /** One word in the middle, or one at each end. */
  words: [string] | [string, string];
  /** It runs beside the part, with thin lines leading up to it. */
  beside: boolean;
  /** A hand that points at the line, as on a clock. */
  hand?: Line;
}

const AROUND = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

/** The size that is `value` here and something else in `other`, which is the same robot with that size changed. Null if no part has it. */
export function sizeMark(robot: Robot, other: Robot, value: number, words: string): Mark | null {
  const places: Line[] = [];
  let beside = true;
  robot.links.forEach((link, i) => link.shapes.forEach(({ geometry: g, pose }, k) => {
    const o = other.links[i]?.shapes[k]?.geometry, frame = poseMatrix(pose), is = (here: number, there: number) => Math.abs(here - value) < 1e-9 && here !== there;
    const add = (...points: Vec3[]) => places.push({ link: link.name, points: points.map((p) => new Vector3(...p).applyMatrix4(frame).toArray()) });
    if (g.kind === "box" && o?.kind === "box") {
      const long = g.size.findIndex((s, n) => is(s, o.size[n])), [a, b] = [0, 1, 2].filter((n) => n !== long), at = (end: number, x: number, y: number) => { const p: Vec3 = [0, 0, 0]; p[long] = (end * value) / 2; p[a] = (x * g.size[a]) / 2; p[b] = (y * g.size[b]) / 2; return p; };
      if (long >= 0) for (const x of [-1, 1]) for (const y of [-1, 1]) add(at(-1, x, y), at(1, x, y));
    } else if (g.kind === "cylinder" && o?.kind === "cylinder") {
      const rim = (a: number, z: number): Vec3 => [g.radius * Math.cos(a), g.radius * Math.sin(a), z];
      if (is(g.length, o.length)) for (const a of AROUND) add(rim(a, -value / 2), rim(a, value / 2));
      else if (is(g.radius, o.radius)) { beside = false; for (const z of [-g.length / 2, g.length / 2]) for (const a of AROUND) add([0, 0, z], rim(a, z)); }
    }
  }));
  return places.length ? { places, words: [words], beside } : null;
}

/** How far a joint goes: an arc round it with a hand at where it is now, or a line along it if it slides. */
export function rangeMark(robot: Robot, measures: Measures, j: DrivenJoint): Mark {
  const { lower, upper } = j.limit, reach = sizeOf(robot, measures) * 0.22, axis = new Vector3(...j.axis), home = poseMatrix(j.pose), at = (p: Vector3) => p.applyMatrix4(home).toArray();
  const words = [lower, upper].map((v) => withUnit(j, tidyShown(j, v))) as [string, string];
  const out = new Vector3(...middleOf(robot, measures, j.child)).projectOnPlane(axis);
  if (j.type === "prismatic") {
    const side = out.toArray();
    return { words, beside: false, places: [{ link: j.parent, points: [lower, upper].map((v) => at(out.clone().addScaledVector(axis, v))) }], hand: { link: j.child, points: [side, side] } };
  }
  if (out.length() < reach * 0.1) out.copy(Math.abs(axis.x) > 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).projectOnPlane(axis); // it turns in place, so any way out will do
  out.setLength(reach);
  const steps = Math.max(2, Math.ceil((upper - lower) / 0.08));
  return { words, beside: false, places: [{ link: j.parent, points: Array.from({ length: steps + 1 }, (_, i) => at(out.clone().applyAxisAngle(axis, lower + ((upper - lower) * i) / steps))) }], hand: { link: j.child, points: [[0, 0, 0], out.toArray()] } };
}

/** The first joint that goes further, or less far, in `other`, which is the same robot with something about it changed. */
export function rangeChanged(robot: Robot, other: Robot): DrivenJoint | undefined {
  const there = new Map(drivenJoints(other).map((j) => [j.name, j.limit]));
  return drivenJoints(robot).find(({ name, limit }) => { const o = there.get(name); return o && (o.lower !== limit.lower || o.upper !== limit.upper); });
}
