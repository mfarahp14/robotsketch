// A robot as a few lines from joint to joint, as you'd scribble it to remember a pose by.
import { Vector3 } from "three";
import { type Positions, type Robot, drivenJoints, forwardKinematics } from "./robot";
import type { Measures } from "./solids";
import { middleOf, spaceOf } from "./stance";
import { ends } from "./trace";

/** Where it's seen from: the same side as a new robot in the 3D view. */
const BACK = new Vector3(0.75, -1, 0.5).normalize(), RIGHT = new Vector3(0, 0, 1).cross(BACK).normalize(), UP = BACK.clone().cross(RIGHT);

type Spot = [x: number, y: number];
export interface Stick {
  lines: string;
  joints: Spot[];
  /** The ends of the limbs it can move, where it leaves ink in the 3D view. */
  pens: Spot[];
}

/** Draws these poses, each on a sheet `wide` by `high`, at one scale so that they can be compared. */
export function sticks(robot: Robot, measures: Measures, poses: Positions[], wide: number, high: number): Stick[] {
  const size = spaceOf(robot, measures)?.getSize(new Vector3()).length() || 1, flat = (p: Vector3): Spot => [p.dot(RIGHT), -p.dot(UP)];
  const driven = new Set(drivenJoints(robot).map((j) => j.name)), heldBy = new Map(robot.joints.map((j) => [j.child, j]));
  /** How many joints it can move carry this part. Hands and feet have the most; a head or a cover has few. */
  const carriers = (link: string): number => { const j = heldBy.get(link); return j ? Number(driven.has(j.name)) + carriers(j.parent) : 0; };
  const limbs = ends(robot).map((link) => ({ link, by: carriers(link) })), most = Math.max(1, ...limbs.map((l) => l.by));
  const all = poses.map((q) => {
    const at = forwardKinematics(robot, q), spot = (link: string) => new Vector3().setFromMatrixPosition(at.get(link)!);
    // Limbs end past the middle of their last part, as that is where there's something to see.
    const tips = limbs.map(({ link, by }) => ({ by, from: spot(link), to: new Vector3(...middleOf(robot, measures, link)).multiplyScalar(1.6).applyMatrix4(at.get(link)!) })), pens: Vector3[] = [];
    for (const { by, to } of tips) if (by >= most / 2 && pens.every((p) => p.distanceTo(to) > size * 0.12)) pens.push(to); // one for a whole hand of fingers
    return {
      bones: [...robot.joints.map((j) => [spot(j.parent), spot(j.child)]), ...tips.map((t) => [t.from, t.to])].filter(([a, b]) => a.distanceTo(b) > size * 0.02).map(([a, b]) => [flat(a), flat(b)]),
      joints: robot.joints.filter((j) => j.type !== "fixed" && !j.mimic).map((j) => flat(spot(j.child))),
      pens: pens.map(flat),
    };
  });
  const points = all.flatMap((p) => p.bones.flat()), xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  if (!points.length) return all.map(() => ({ lines: "", joints: [], pens: [] }));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], k = Math.min(wide / (x1 - x0 || 1), high / (y1 - y0 || 1));
  const place = ([x, y]: Spot) => [(x - (x0 + x1) / 2) * k + wide / 2, (y - (y0 + y1) / 2) * k + high / 2].map((v) => Math.round(v * 10) / 10) as Spot;
  return all.map((p) => ({ lines: p.bones.map(([a, b]) => `M${place(a).join(" ")}L${place(b).join(" ")}`).join(""), joints: p.joints.map(place), pens: p.pens.map(place) }));
}
