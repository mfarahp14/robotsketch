// How a robot stands in the world and what it takes to hold itself up, worked out from its weights.
import { Box3, Vector3 } from "three";
import { type Joint, type Positions, type Robot, drivenJoints, forwardKinematics, restOf } from "./robot";
import { type Measures, boundsOf } from "./solids";

const GRAVITY = 9.81;
/** Motors need more than holding strength, to speed up as well. */
const MARGIN = 3, LEAST = 10;

const rest = (robot: Robot): Positions => Object.fromEntries(drivenJoints(robot).map((j) => [j.name, restOf(j)]));

/** The most each joint has to push (N·m or N) to hold up what hangs from it, over many positions. */
export function holdingEffort(robot: Robot): Map<string, number> {
  const driven = drivenJoints(robot), out = new Map(driven.map((j) => [j.name, 0]));
  const carried = new Map(robot.links.map((l) => [l.name, [l]]));
  for (const j of [...robot.joints].reverse()) carried.get(j.parent)!.push(...carried.get(j.child)!); // children come after parents
  const weigh = (q: Positions) => {
    const at = forwardKinematics(robot, q);
    const loads = new Map(robot.links.map((l) => {
      const m = l.inertial?.mass ?? 0;
      return [l.name, { m: m > 0 ? m : 0, at: new Vector3(...(l.inertial?.pose.xyz ?? [0, 0, 0])).applyMatrix4(at.get(l.name)!) }];
    }));
    for (const j of driven) {
      const frame = at.get(j.child)!, origin = new Vector3().setFromMatrixPosition(frame), axis = new Vector3(...j.axis).transformDirection(frame);
      let push = 0;
      for (const l of carried.get(j.child)!) {
        const load = loads.get(l.name)!, force = new Vector3(0, 0, -GRAVITY * load.m);
        push += j.type === "prismatic" ? axis.dot(force) : axis.dot(load.at.clone().sub(origin).cross(force));
      }
      out.set(j.name, Math.max(out.get(j.name)!, Math.abs(push)));
    }
  };
  weigh(rest(robot));
  // Evenly spread positions, the same every time. Joints far from the base matter less, so their order is fine.
  for (let i = 1; i <= 80; i++) weigh(Object.fromEntries(driven.map((j, k) => {
    const part = (i * Math.sqrt(2 + 5 * k + k * k)) % 1;
    return [j.name, j.limit.lower + (j.limit.upper - j.limit.lower) * part];
  })));
  return out;
}
/** A sensible motor strength for a joint that has to hold this much. */
export function motorFor(hold: number): number {
  const v = Math.max(LEAST, hold * MARGIN), step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
  return Math.ceil(v / step - 1e-9) * step;
}

/** A guess at whether the base is bolted down. Wheels on it, three or more limbs, or two that hang below it like legs mean it isn't. */
export function looksFixed(robot: Robot): boolean {
  const base = new Set([robot.root]), limbs: Joint[] = [];
  for (const j of robot.joints) if (base.has(j.parent)) { if (j.type === "fixed") base.add(j.child); else limbs.push(j); }
  if (limbs.length > 2 || limbs.filter((j) => j.type === "continuous").length > 1) return false;
  const at = forwardKinematics(robot, rest(robot)), height = (link: string) => at.get(link)!.elements[14];
  const reach = (link: string): number[] => [height(link), ...robot.joints.filter((j) => j.parent === link).flatMap((j) => reach(j.child))];
  const bottom = Math.min(...[...base].map(height));
  const legs = limbs.filter((j) => { const all = reach(j.child); return bottom - Math.min(...all) > 0.7 * (Math.max(...all, bottom) - Math.min(...all)) && bottom - Math.min(...all) > 0.02; });
  return legs.length < 2;
}
/** The space the robot takes up at rest, or null if nothing about it can be measured. */
export function spaceOf(robot: Robot, measures: Measures): Box3 | null {
  const at = forwardKinematics(robot, rest(robot)), all = new Box3();
  for (const l of robot.links) {
    const box = boundsOf(l.collisions.length ? l.collisions : l.shapes, measures);
    if (box) all.union(box.applyMatrix4(at.get(l.name)!));
  }
  return all.isEmpty() ? null : all;
}
/** How far the robot's own origin sits above the floor: free robots stand on it, and bolted ones that reach below are raised. */
export function standing(robot: Robot, measures: Measures, fixed: boolean): number {
  const low = spaceOf(robot, measures)?.min.z ?? 0;
  return robot.root === "world" ? 0 : fixed ? Math.max(0, -low) : -low;
}
