// How a robot stands in the world and what it takes to hold itself up, worked out from its weights.
import { Box3, Vector3 } from "three";
import { type Joint, type Positions, type Robot, drivenJoints, forwardKinematics, restOf } from "./robot";
import { type Measures, boundsOf } from "./solids";

const GRAVITY = 9.81;
/** Motors need more than holding strength, to speed up as well. */
const MARGIN = 3, LEAST = 10;

const rest = (robot: Robot): Positions => Object.fromEntries(drivenJoints(robot).map((j) => [j.name, restOf(j)]));

/** What a joint has to push with (N·m or N): `hold` to keep up what hangs from it, `move` to do that and get it going too. */
export interface Effort { hold: number; move: number }
/** Motors are expected to reach their top speed in about a second, or this much (radians or metres) a second if that's less. */
const BRISK = { turn: 3, slide: 1 };

/** Evenly spread positions, the same every time. Joints far from the base matter less, so their order is fine. */
function spread(robot: Robot): Positions[] {
  return Array.from({ length: 80 }, (_, i) => Object.fromEntries(drivenJoints(robot).map((j, k) => {
    const part = ((i + 1) * Math.sqrt(2 + 5 * k + k * k)) % 1;
    return [j.name, j.limit.lower + (j.limit.upper - j.limit.lower) * part];
  })));
}

/** The most each joint has to push, over many positions. */
export function effortNeeded(robot: Robot): Map<string, Effort> {
  const driven = drivenJoints(robot), out = new Map(driven.map((j) => [j.name, { hold: 0, move: 0 }]));
  const carried = new Map(robot.links.map((l) => [l.name, [l]]));
  for (const j of [...robot.joints].reverse()) carried.get(j.parent)!.push(...carried.get(j.child)!); // children come after parents
  for (const q of [rest(robot), ...spread(robot)]) {
    const at = forwardKinematics(robot, q);
    const loads = new Map(robot.links.map((l) => {
      const i = l.inertial, m = i?.mass ?? 0;
      return [l.name, { m: m > 0 ? m : 0, spin: m > 0 && i ? Math.max(0, i.ixx + i.iyy + i.izz) / 3 : 0, at: new Vector3(...(i?.pose.xyz ?? [0, 0, 0])).applyMatrix4(at.get(l.name)!) }];
    }));
    for (const j of driven) {
      const frame = at.get(j.child)!, origin = new Vector3().setFromMatrixPosition(frame), axis = new Vector3(...j.axis).transformDirection(frame), slides = j.type === "prismatic";
      let push = 0, inertia = 0;
      for (const l of carried.get(j.child)!) {
        const load = loads.get(l.name)!, force = new Vector3(0, 0, -GRAVITY * load.m), arm = load.at.clone().sub(origin);
        push += slides ? axis.dot(force) : axis.dot(arm.clone().cross(force));
        inertia += slides ? load.m : load.spin + load.m * (arm.lengthSq() - arm.dot(axis) ** 2);
      }
      const most = out.get(j.name)!, hold = Math.abs(push);
      most.hold = Math.max(most.hold, hold);
      most.move = Math.max(most.move, hold + inertia * Math.min(j.limit.velocity, slides ? BRISK.slide : BRISK.turn));
    }
  }
  return out;
}
/** A sensible motor strength for a joint that needs this much. */
export function motorFor({ hold, move }: Effort): number {
  const v = Math.max(LEAST, hold * MARGIN, move * 1.5), step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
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
/** The space the robot takes up in these positions, or at rest. Null if nothing about it can be measured. */
export function spaceOf(robot: Robot, measures: Measures, q = rest(robot), links = robot.links): Box3 | null {
  const at = forwardKinematics(robot, q), all = new Box3();
  for (const l of links) {
    const box = boundsOf(l.collisions.length ? l.collisions : l.shapes, measures);
    if (box) all.union(box.applyMatrix4(at.get(l.name)!));
  }
  return all.isEmpty() ? null : all;
}
/** How far the robot's own origin sits above the floor. Free robots stand on it. Bolted ones are raised if their base reaches
 *  below it, or if they hang from their base, by enough to swing. */
export function standing(robot: Robot, measures: Measures, fixed: boolean): number {
  const low = spaceOf(robot, measures)?.min.z ?? 0;
  if (robot.root === "world") return 0;
  if (!fixed) return -low;
  if (low > -0.02) return Math.max(0, -low);
  const base = new Set([robot.root]);
  for (const j of robot.joints) if (j.type === "fixed" && base.has(j.parent)) base.add(j.child);
  const foot = spaceOf(robot, measures, undefined, robot.links.filter((l) => base.has(l.name)))?.min.z ?? 0;
  return low > foot - 0.02 ? -low : -Math.min(...spread(robot).map((q) => spaceOf(robot, measures, q)!.min.z), low);
}
/** Whether any part would go through the floor here. Sizes are rounded up to boxes, so a near miss doesn't count. */
export function underFloor(robot: Robot, measures: Measures, height: number, q?: Positions): boolean {
  return (spaceOf(robot, measures, q)?.min.z ?? 0) + height < -0.02;
}
