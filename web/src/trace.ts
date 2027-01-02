// The lines a robot draws while its program plays: one from the end of each limb through the air, and one on the floor if
// it drives. Worked out ahead, so the whole drawing can be shown before it's made. Never draws itself.
import { Vector3 } from "three";
import { type Segment, sample } from "./motion";
import { type Robot, type Vec3, forwardKinematics } from "./robot";
import type { Measures } from "./solids";
import { middleOf, sizeOf } from "./stance";
import { baseMatrix } from "./wheels";

export interface Trace {
  /** When the robot gets to each point. The same for every line. */
  times: number[];
  /** Through the air, from the end of each limb that does something. */
  limbs: Vec3[][];
  /** Along the floor, if it drives. */
  way: Vec3[] | null;
  /** How big the robot is, in metres, which the dashes go by. */
  size: number;
}
/** Where a robot stands: the height of its origin, and the point on the floor it turns about. */
export interface Stand { height: number; centre: [number, number] }

/** More lines than this are a tangle, and for a robot that drives even fewer, as they go round with it. */
const MOST = 4, MOST_DRIVING = 1;

/** The last part of every limb: nothing that can be seen hangs from it. */
export function ends(robot: Robot): string[] {
  const above = new Map(robot.joints.map((j) => [j.child, j.parent])), seen = robot.links.filter((l) => l.shapes.length).map((l) => l.name), carrying = new Set<string>();
  for (const name of seen) for (let up = above.get(name); up !== undefined; up = above.get(up)) carrying.add(up);
  return seen.filter((name) => !carrying.has(name));
}

export function trace(robot: Robot, measures: Measures, { height, centre }: Stand, segments: Segment[]): Trace {
  const each = Math.max(5, Math.min(48, Math.floor(900 / Math.max(1, segments.length)))); // points to a move
  const times = segments.flatMap((s) => Array.from({ length: each }, (_, i) => s.start + (s.duration * i) / each));
  const last = segments.at(-1), size = sizeOf(robot, measures);
  if (!last) return { times: [], limbs: [], way: null, size };
  times.push(last.start + last.duration);

  const tips = ends(robot).map((link) => ({ link, at: new Vector3(...middleOf(robot, measures, link)), air: [] as Vector3[], own: [] as Vector3[] })), way: Vec3[] = [];
  for (const t of times) {
    const { positions, place } = sample(segments, t)!, where = forwardKinematics(robot, positions), base = baseMatrix(place, centre);
    for (const tip of tips) {
      const own = tip.at.clone().applyMatrix4(where.get(tip.link)!);
      tip.own.push(own);
      tip.air.push(new Vector3(own.x, own.y, own.z + height).applyMatrix4(base));
    }
    way.push([place.x + centre[0], place.y + centre[1], 0]);
  }
  const far = (points: Vector3[]) => points.reduce((sum, p, i) => sum + (i ? p.distanceTo(points[i - 1]) : 0), 0);
  const apart = (a: Vector3[], b: Vector3[]) => a.reduce((sum, p, i) => sum + p.distanceTo(b[i]), 0) / a.length;
  const kept: typeof tips = [], lively = tips.map((t) => ({ t, moved: far(t.own) })).sort((a, b) => b.moved - a.moved), drives = segments.some((s) => s.distance);
  const least = Math.max(size * (drives ? 0.3 : 0.05), (lively[0]?.moved ?? 0) * 0.15); // a robot that drives already has a line on the floor
  // Longest first. The fingers of one hand draw the same line, so one of them will do, and a part that only rides along draws the floor's.
  for (const { t: tip, moved } of lively) if (moved > least && kept.length < (drives ? MOST_DRIVING : MOST) && kept.every((k) => apart(k.own, tip.own) > size * 0.12)) kept.push(tip);
  return { times, limbs: kept.map((k) => k.air.map((p) => p.toArray() as Vec3)), way: drives ? way : null, size };
}

/** The stretches of a line that don't go over ground it has been on before, give or take `near`. Dashes on top of dashes would be a mess. */
export function fresh(line: Vec3[], near: number): Vec3[][] {
  const been = new Map<string, number>(), out: Vec3[][] = [], cell = (p: Vec3, by: Vec3) => p.map((v, i) => Math.round(v / near) + by[i]).join();
  const about = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Vec3 => [x, y, z])));
  let far = 0, going = false;
  line.forEach((p, i) => {
    const last = line[i - 1] ?? p, step = Math.hypot(...p.map((v, k) => v - last[k]));
    const again = about.some((by) => { const when = been.get(cell(p, by)); return when !== undefined && far + step - when > near * 4; });
    if (!again) {
      if (!going) out.push(i ? [last] : []);
      out.at(-1)!.push(p);
      const pieces = Math.max(1, Math.ceil(step / near)); // points can be further apart than `near`, and the ground between them counts too
      for (let n = 1; n <= pieces; n++) {
        const key = cell(last.map((v, k) => v + ((p[k] - v) * n) / pieces) as Vec3, [0, 0, 0]);
        if (!been.has(key)) been.set(key, far + (step * n) / pieces);
      }
    }
    far += step;
    going = !again;
  });
  return out.filter((s) => s.length > 1);
}
/** How thick the ink is at each point, as a share of the usual: a pen leaves more of it where it slows down. */
export function swell(line: Vec3[], times: number[]): number[] {
  const speed = line.map((p, i) => (i ? Math.hypot(...p.map((v, k) => v - line[i - 1][k])) / (times[i] - times[i - 1] || 1) : 0)), most = Math.max(...speed) || 1;
  return speed.map((v) => 1.5 - 0.8 * (v / most));
}
