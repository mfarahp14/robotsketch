// A robot as a few lines from joint to joint, as you'd scribble it to remember a pose by.
import { type Matrix4, Vector3 } from "three";
import { type Positions, type Robot, atRest, drivenJoints, forwardKinematics } from "./robot";
import type { Measures } from "./solids";
import { middleOf, sizeOf } from "./stance";
import { ends } from "./trace";

/** Where a new robot is looked at from, here and in the 3D view. */
export const FRONT = new Vector3(0.75, -1, 0.5).normalize(), RIGHT = new Vector3(0, 0, 1).cross(FRONT).normalize(), UP = FRONT.clone().cross(RIGHT);

type Spot = [x: number, y: number];
export interface Stick {
  lines: string;
  joints: Spot[];
  /** The ends of the limbs it can move, where it leaves ink in the 3D view. */
  pens: Spot[];
}

/** Draws these poses, each on a sheet `wide` by `high`, at one scale so that they can be compared. */
export function sticks(robot: Robot, measures: Measures, poses: Positions[], wide: number, high: number): Stick[] {
  const size = sizeOf(robot, measures), flat = (p: Vector3): Spot => [p.dot(RIGHT), -p.dot(UP)];
  const driven = new Set(drivenJoints(robot).map((j) => j.name)), heldBy = new Map(robot.joints.map((j) => [j.child, j]));
  /** How many joints it can move carry this part. Hands and feet have the most; a head or a cover has few. */
  const carriers = (link: string): number => { const j = heldBy.get(link); return j ? Number(driven.has(j.name)) + carriers(j.parent) : 0; };
  const limbs = ends(robot).map((link) => ({ link, by: carriers(link) })), most = Math.max(1, ...limbs.map((l) => l.by));
  // Limbs end past the middle of their last part, as that is where there's something to see.
  const tip = (at: Map<string, Matrix4>, link: string) => new Vector3(...middleOf(robot, measures, link)).multiplyScalar(1.6).applyMatrix4(at.get(link)!);
  const rest = forwardKinematics(robot, atRest(robot)), holding: string[] = []; // the limbs with a pen: one for a whole hand of fingers
  for (const { link, by } of limbs) if (by >= most / 2 && holding.every((other) => tip(rest, other).distanceTo(tip(rest, link)) > size * 0.12)) holding.push(link);
  const all = poses.map((q) => {
    const at = forwardKinematics(robot, q), spot = (link: string) => new Vector3().setFromMatrixPosition(at.get(link)!);
    return {
      bones: [...robot.joints.map((j) => [spot(j.parent), spot(j.child)]), ...limbs.map(({ link }) => [spot(link), tip(at, link)])].filter(([a, b]) => a.distanceTo(b) > size * 0.02).map(([a, b]) => [flat(a), flat(b)]),
      joints: robot.joints.filter((j) => j.type !== "fixed" && !j.mimic).map((j) => flat(spot(j.child))),
      pens: holding.map((link) => flat(tip(at, link))),
    };
  });
  const points = all.flatMap((p) => p.bones.flat()), xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  if (!points.length) return all.map(() => ({ lines: "", joints: [], pens: [] }));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], k = Math.min(wide / (x1 - x0 || 1), high / (y1 - y0 || 1));
  const place = ([x, y]: Spot) => [(x - (x0 + x1) / 2) * k + wide / 2, (y - (y0 + y1) / 2) * k + high / 2].map((v) => Math.round(v * 10) / 10) as Spot;
  return all.map((p) => ({ lines: p.bones.map(([a, b]) => `M${place(a).join(" ")}L${place(b).join(" ")}`).join(""), joints: p.joints.map(place), pens: p.pens.map(place) }));
}
