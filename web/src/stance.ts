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

/** The joints between the base and each limb. */
function limbsOf(robot: Robot): { limbs: Joint[]; base: Set<string> } {
  const base = new Set([robot.root]), limbs: Joint[] = [];
  for (const j of robot.joints) if (base.has(j.parent)) { if (j.type === "fixed") base.add(j.child); else limbs.push(j); }
  return { limbs, base };
}
/** Whether it walks on two legs: exactly two limbs hang below the base. Nothing here keeps such a robot balanced. */
export function twoLegged(robot: Robot): boolean {
  const { limbs, base } = limbsOf(robot);
  const at = forwardKinematics(robot, rest(robot)), height = (link: string) => at.get(link)!.elements[14];
  const reach = (link: string): number[] => [height(link), ...robot.joints.filter((j) => j.parent === link).flatMap((j) => reach(j.child))];
  const bottom = Math.min(...[...base].map(height));
  return limbs.filter((j) => {
    const all = reach(j.child), below = bottom - Math.min(...all);
    return j.type !== "continuous" && below > 0.7 * (Math.max(...all, bottom) - Math.min(...all)) && below > 0.02;
  }).length === 2;
}
/** A guess at whether the base should be held still. Wheels on it, or three or more limbs, mean it stands by itself.
 *  Two-legged robots are held up, as they are in a lab, because they'd fall over. */
export function looksFixed(robot: Robot): boolean {
  const { limbs } = limbsOf(robot);
  return limbs.filter((j) => j.type === "continuous").length < 2 && (limbs.length < 3 || twoLegged(robot));
}
const sized = new WeakMap<Robot, { measures: Measures; boxes: Map<string, Box3 | null> }>();
/** The box around each link, in its own frame: around what collides, or what's seen if that can't be measured. */
function boxesOf(robot: Robot, measures: Measures): Map<string, Box3 | null> {
  let known = sized.get(robot);
  if (known?.measures !== measures) sized.set(robot, known = { measures, boxes: new Map(robot.links.map((l) => [l.name, (l.collisions.length ? boundsOf(l.collisions, measures) : null) ?? boundsOf(l.shapes, measures)])) });
  return known!.boxes;
}
/** The space the robot takes up in these positions, or at rest. Null if nothing about it can be measured. */
export function spaceOf(robot: Robot, measures: Measures, q = rest(robot), counts = (_link: string) => true): Box3 | null {
  const at = forwardKinematics(robot, q), all = new Box3();
  for (const [name, box] of boxesOf(robot, measures)) if (box && counts(name)) all.union(box.clone().applyMatrix4(at.get(name)!));
  return all.isEmpty() ? null : all;
}
/** How far the robot's own origin sits above the floor. Free robots stand on it. Held ones are raised if their base reaches
 *  below it, or if they hang from their base, by enough to swing. */
export function standing(robot: Robot, measures: Measures, fixed: boolean): number {
  const all = spaceOf(robot, measures), low = all?.min.z ?? 0;
  if (!fixed) return -low;
  const { base } = limbsOf(robot), foot = spaceOf(robot, measures, undefined, (l) => base.has(l))?.min.z ?? 0;
  const hangs = all && foot - low > 0.3 * all.getSize(new Vector3()).length();
  if (!hangs) return Math.max(0, -low);
  return 0.05 - 1.1 * Math.min(0, low, ...spread(robot).map((q) => spaceOf(robot, measures, q)!.min.z)); // clear of the floor, not just touching
}
/** Whether any moving part would go through the floor here. Sizes are rounded up to boxes, so `near` misses don't count. */
export function underFloor(robot: Robot, measures: Measures, height: number, q?: Positions, near = 0.02): boolean {
  const { base } = limbsOf(robot);
  return (spaceOf(robot, measures, q, (l) => !base.has(l))?.min.z ?? 0) + height < -near;
}
