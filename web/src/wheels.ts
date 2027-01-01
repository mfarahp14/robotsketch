// Finds the wheels that drive a robot, and works out where it goes when they turn. ROS expects
// robots to face along x with y to their left; the same wheels are described to it in the export.
import { Matrix4, Vector3 } from "three";
import { type Joint, type Link, type Robot, forwardKinematics } from "./robot";
import { type Measures, boundsOf } from "./solids";

export interface Wheels {
  left: string[];
  right: string[];
  /** Wheels whose axis points the other way, so they turn backwards to go forwards. */
  backwards: string[];
  radius: number; // metres
  separation: number; // metres between the left and right wheels
  speed: number; // rad/s, of the slowest wheel
  /** Where the robot turns around: midway between the wheels, in the base's frame. */
  centre: [number, number];
  /** Several pairs, one behind the other, have to skid to turn. */
  skids: boolean;
}
/** Where a robot has got to on the floor. Facing is in radians, turning left. */
export interface Place { x: number; y: number; facing: number }
export const START: Place = { x: 0, y: 0, facing: 0 };

/** The driving wheels, or why this robot has none that can be used. */
export function findWheels(robot: Robot, measures: Measures, fixed: boolean): Wheels | string {
  const spinning = robot.joints.filter((j) => j.type === "continuous" && !j.mimic);
  if (!spinning.length) return "This robot has no wheels.";
  const at = forwardKinematics(robot, {}), heldBy = new Map(robot.joints.map((j) => [j.child, j]));
  const carrier = (j: Joint): Joint | undefined => { const up = heldBy.get(j.parent); return up?.type === "fixed" ? carrier(up) : up; };
  const boxOf = (l: Link) => boundsOf(l.collisions.length ? l.collisions : l.shapes, measures)?.applyMatrix4(at.get(l.name)!);
  const floor = Math.min(...robot.links.map((l) => boxOf(l)?.min.z ?? Infinity));
  // Motors at the top of a leg spin and can be round too, but they carry something that moves.
  const carries = new Set(robot.joints.flatMap((j) => { const up = j.type === "fixed" ? undefined : carrier(j); return up ? [up.name] : []; }));
  const found = spinning.flatMap((joint) => {
    const link = robot.links.find((l) => l.name === joint.child)!, frame = at.get(joint.child)!;
    const box = boxOf(link);
    const axis = new Vector3(...joint.axis).transformDirection(frame), hub = new Vector3().setFromMatrixPosition(frame);
    if (!box || carries.has(joint.name) || Math.abs(axis.z) > 0.1) return [];
    const wide = Math.abs(axis.y) > 0.9 ? box.max.x - box.min.x : box.max.y - box.min.y, tall = box.max.z - box.min.z;
    return tall > 0 && Math.abs(wide - tall) < tall * 0.15 ? [{ joint, axis, hub, radius: tall / 2, low: box.min.z }] : []; // round, seen from the side
  });
  const rolling = found.filter((w) => w.low < floor + w.radius * 0.3);
  const steered = rolling.filter((w) => carrier(w.joint)), driving = rolling.filter((w) => !carrier(w.joint));
  if (!driving.length) return "None of its spinning joints look like wheels on the ground.";
  if (fixed) return "Its base is bolted down, so it can't drive.";
  if (steered.some((w) => carrier(w.joint)!.type === "revolute")) return "It steers its wheels like a car, which these snippets can't do yet.";
  if (driving.some((w) => Math.abs(w.axis.y) < 0.95)) return "Its wheels don't roll along x, the direction ROS counts as forwards.";
  const middle = driving.reduce((sum, w) => sum + w.hub.y, 0) / driving.length;
  const left = driving.filter((w) => w.hub.y > middle + 1e-3), right = driving.filter((w) => w.hub.y < middle - 1e-3);
  if (!left.length || !right.length) return "It needs a wheel on each side to drive and turn.";
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length, radius = mean(driving.map((w) => w.radius));
  if (driving.some((w) => Math.abs(w.radius - radius) > radius * 0.05)) return "Its driving wheels are different sizes.";
  const xs = driving.map((w) => w.hub.x), ys = (side: typeof driving) => mean(side.map((w) => w.hub.y));
  return {
    left: left.map((w) => w.joint.name), right: right.map((w) => w.joint.name),
    backwards: driving.filter((w) => w.axis.y < 0).map((w) => w.joint.name),
    radius, separation: ys(left) - ys(right), speed: Math.min(...driving.map((w) => w.joint.topSpeed)),
    centre: [mean(xs), (ys(left) + ys(right)) / 2], skids: Math.max(...xs) - Math.min(...xs) > radius * 0.5,
  };
}

/** How far each wheel turns, in radians, for a drive of `distance` metres and a turn of `turn` radians. */
export function wheelTurns(w: Wheels, distance: number, turn: number): Record<string, number> {
  const by = (side: number) => (distance + (side * turn * w.separation) / 2) / w.radius;
  const sign = (name: string) => (w.backwards.includes(name) ? -1 : 1);
  return Object.fromEntries([...w.left.map((name) => [name, by(-1) * sign(name)] as const), ...w.right.map((name) => [name, by(1) * sign(name)] as const)]);
}
/** The place reached from `p` by driving straight and turning on the spot, or both along an arc. */
export function drive(p: Place, distance: number, turn: number): Place {
  const facing = p.facing + turn, r = Math.abs(turn) < 1e-9 ? null : distance / turn;
  return r === null ? { x: p.x + distance * Math.cos(p.facing), y: p.y + distance * Math.sin(p.facing), facing }
    : { x: p.x + r * (Math.sin(facing) - Math.sin(p.facing)), y: p.y - r * (Math.cos(facing) - Math.cos(p.facing)), facing };
}
/** `next`, as seen by a robot that starts at `from` instead of at the start. */
export function onwards(from: Place, next: Place): Place {
  const c = Math.cos(from.facing), s = Math.sin(from.facing);
  return { x: from.x + next.x * c - next.y * s, y: from.y + next.x * s + next.y * c, facing: from.facing + next.facing };
}
/** The way back: `onwards(p, back(p))` is the start. */
export function back(p: Place): Place {
  const c = Math.cos(p.facing), s = Math.sin(p.facing);
  return { x: -p.x * c - p.y * s, y: p.x * s - p.y * c, facing: -p.facing };
}
/** How the base moves when the robot is at a place, turning about the middle of its wheels. */
export function baseMatrix(p: Place, [cx, cy]: [number, number]): Matrix4 {
  return new Matrix4().makeRotationZ(p.facing).setPosition(p.x + cx, p.y + cy, 0).multiply(new Matrix4().makeTranslation(-cx, -cy, 0));
}
