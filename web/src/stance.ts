// How a robot stands in the world and what it takes to hold itself up, worked out from its weights.
import { Box3, type Matrix4, Vector3 } from "three";
import { type DrivenJoint, type Joint, type Positions, type Robot, atRest, drivenJoints, forwardKinematics } from "./robot";
import { type Measures, boundsOf } from "./solids";

const GRAVITY = 9.81;
/** Motors need more than holding strength, to speed up as well. */
const MARGIN = 3, LEAST = 10;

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

/** The most each joint has to push, in the hardest position found for it. */
export function effortNeeded(robot: Robot): Map<string, Effort> {
  const driven = drivenJoints(robot), above = new Map(robot.joints.map((j) => [j.child, j]));
  const carried = new Map(robot.links.map((l) => [l.name, [l]]));
  for (const j of [...robot.joints].reverse()) carried.get(j.parent)!.push(...carried.get(j.child)!); // children come after parents
  const push = (j: DrivenJoint, at: Map<string, Matrix4>): Effort => {
    const frame = at.get(j.child)!, origin = new Vector3().setFromMatrixPosition(frame), axis = new Vector3(...j.axis).transformDirection(frame), slides = j.type === "prismatic";
    let weight = 0, inertia = 0;
    for (const { name, inertial: i } of carried.get(j.child)!) {
      if (!i || !(i.mass > 0)) continue;
      const arm = new Vector3(...i.pose.xyz).applyMatrix4(at.get(name)!).sub(origin), spin = Math.max(0, i.ixx + i.iyy + i.izz) / 3;
      weight += GRAVITY * i.mass * (slides ? axis.z : axis.x * arm.y - axis.y * arm.x);
      inertia += slides ? i.mass : spin + i.mass * (arm.lengthSq() - arm.dot(axis) ** 2);
    }
    const hold = Math.abs(weight);
    return { hold, move: hold + inertia * Math.min(j.limit.velocity, slides ? BRISK.slide : BRISK.turn) };
  };
  const tried = [atRest(robot), ...spread(robot)].map((q) => ({ q, at: forwardKinematics(robot, q) }));
  return new Map(driven.map((j) => {
    let worst = tried[0].q, most = { hold: 0, move: 0 };
    const weigh = (q: Positions, at = forwardKinematics(robot, q)) => {
      const e = push(j, at), harder = e.move > most.move;
      if (harder) worst = q;
      most = { hold: Math.max(most.hold, e.hold), move: Math.max(most.move, e.move) };
    };
    for (const { q, at } of tried) weigh(q, at);
    // Then turn each joint that matters to make it harder still: those it hangs from, and those it carries.
    const matter = new Set(carried.get(j.child)!.map((l) => l.name));
    for (let up = above.get(j.parent); up; up = above.get(up.parent)) matter.add(up.child);
    for (const k of driven) if (matter.has(k.child)) {
      const from = worst;
      for (let i = 0; i <= 5; i++) weigh({ ...from, [k.name]: k.limit.lower + ((k.limit.upper - k.limit.lower) * i) / 5 });
    }
    return [j.name, most];
  }));
}
/** A sensible motor strength for a joint that needs this much. */
export function motorFor({ hold, move }: Effort): number {
  const v = Math.max(LEAST, hold * MARGIN, move * 1.5), step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
  return Math.ceil(v / step - 1e-9) * step;
}

/** The joints between the base and each limb. */
export function limbsOf(robot: Robot): { limbs: Joint[]; base: Set<string> } {
  const base = new Set([robot.root]), limbs: Joint[] = [];
  for (const j of robot.joints) if (base.has(j.parent)) { if (j.type === "fixed") base.add(j.child); else limbs.push(j); }
  return { limbs, base };
}
/** Whether it walks on two legs: exactly two limbs hang below the base. Nothing here keeps such a robot balanced. */
export function twoLegged(robot: Robot): boolean {
  const { limbs, base } = limbsOf(robot);
  const at = forwardKinematics(robot, atRest(robot)), height = (link: string) => at.get(link)!.elements[14];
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
export function boxesOf(robot: Robot, measures: Measures): Map<string, Box3 | null> {
  let known = sized.get(robot);
  if (known?.measures !== measures) sized.set(robot, known = { measures, boxes: new Map(robot.links.map((l) => [l.name, (l.collisions.length ? boundsOf(l.collisions, measures) : null) ?? boundsOf(l.shapes, measures)
    ?? (l.collisions.length || l.shapes.length ? new Box3(new Vector3(), new Vector3()) : null)])) }); // a part that can't be measured is still somewhere
  return known!.boxes;
}
/** The space the robot takes up in these positions, or at rest. Null if nothing about it can be measured. */
export function spaceOf(robot: Robot, measures: Measures, q = atRest(robot), counts = (_link: string) => true): Box3 | null {
  const at = forwardKinematics(robot, q), all = new Box3();
  for (const [name, box] of boxesOf(robot, measures)) if (box && counts(name)) all.union(box.clone().applyMatrix4(at.get(name)!));
  return all.isEmpty() ? null : all;
}
/** How big a robot is at rest, in metres: across the space it takes up, from corner to corner. */
export const sizeOf = (robot: Robot, measures: Measures): number => spaceOf(robot, measures)?.getSize(new Vector3()).length() || 1;
/** The middle of a part, in its own frame. */
export function middleOf(robot: Robot, measures: Measures, link: string): [number, number, number] {
  return boxesOf(robot, measures).get(link)?.getCenter(new Vector3()).toArray() ?? [0, 0, 0];
}
/** How far the robot's own origin sits above the floor. Free robots stand on it. Held ones are raised if their base reaches
 *  below it, or if they hang from their base, by enough to swing. */
export function standing(robot: Robot, measures: Measures, fixed: boolean): number {
  const all = spaceOf(robot, measures), low = all?.min.z ?? 0;
  if (!fixed) return -low;
  const { base } = limbsOf(robot), foot = spaceOf(robot, measures, undefined, (l) => base.has(l))?.min.z ?? 0;
  const hangs = all && (twoLegged(robot) || foot - low > 0.3 * all.getSize(new Vector3()).length());
  if (!hangs) return Math.max(0, -low) + (foot - low > 1e-3 ? 0.02 : 0); // a moving part that touches the floor would stick to it
  return 0.05 - 1.1 * Math.min(0, low, ...spread(robot).map((q) => spaceOf(robot, measures, q)!.min.z)); // clear of the floor, not just touching
}
/** Whether any moving part would go through the floor here. Sizes are rounded up to boxes, so `near` misses don't count. */
export function underFloor(robot: Robot, measures: Measures, height: number, q?: Positions, near = 0.02): boolean {
  const { base } = limbsOf(robot);
  return (spaceOf(robot, measures, q, (l) => !base.has(l))?.min.z ?? 0) + height < -near;
}
/** How a session's robot, or a changed version of it, stands in the view. */
export const standOf = (s: { robot: Robot; measures: Measures; doc: { fixed: boolean }; wheels: { centre: [number, number] } | null }, robot = s.robot) =>
  ({ height: standing(robot, s.measures, s.doc.fixed), centre: s.wheels?.centre ?? [0, 0] as [number, number] });
