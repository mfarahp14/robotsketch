// What a robot's camera sees: where the camera is, whether a printed tag is in its picture, and how to turn so that it looks
// straight at the tag. src/ros/camera.py works out the same on the robot; tests keep them in step. Never draws.
import { type Box3, Matrix4, Vector3 } from "three";
import type { Moment } from "./motion";
import { movers } from "./reach";
import { type DrivenJoint, type Joint, type Positions, type Robot, type Vec3, atRest, forwardKinematics, motionOf, poseMatrix, restOf, toShown } from "./robot";
import { type Measures } from "./solids";
import { boxesOf } from "./stance";
import type { Stand } from "./trace";
import { type Place, START, baseMatrix } from "./wheels";

/** Which way a camera looks, along an axis of the part it's on. */
export type Way = "x" | "-x" | "y" | "-y" | "z" | "-z";
/** Someone's own choice of where the camera is. */
export interface CameraSpot { link: string; way: Way }
/** Where a tag stands, as seen from the robot's start: how far away and how high its middle is (metres), and how far to the left (degrees). It faces the robot. */
export interface TagSpot { away: number; left: number; up: number }

/** The tag, as it's printed: a black square with a pattern and a white rim. It's number 0 of the family that AprilTag calls 36h11. */
export const PATTERN = ["1111111111", "1000000001", "1011010101", "1001110101", "1001100001", "1010100001", "1001011001", "1000010001", "1000000001", "1111111111"];
/** How wide its black square is, which is what detectors measure, and the whole sheet, in metres. It fits on A4 and on letter paper. */
export const TAG_SIZE = 0.16, SHEET = 0.2;
/** The camera's picture, in pixels, and how wide it sees, in degrees. */
export const PICTURE = { width: 640, height: 480, across: 60 };
/** What detectors need: this many pixels across the black square, seen at no more of a slant than this (a cosine), with this much of the picture's edge left over. */
const PIXELS = 24, SLANT = 0.4, MARGIN = 0.96;
export const TAG_RANGE = { away: { min: 0.25, max: 5, step: 0.01 }, left: { min: -180, max: 180, step: 1 }, up: { min: 0.1, max: 3, step: 0.01 } };

const AXES: Record<Way, Vec3> = { x: [1, 0, 0], "-x": [-1, 0, 0], y: [0, 1, 0], "-y": [0, -1, 0], z: [0, 0, 1], "-z": [0, 0, -1] };
const half = Math.tan((PICTURE.across * Math.PI) / 360), focal = PICTURE.width / 2 / half;
/** The same from the middle to the top of the picture. */
export const TALL = (half * PICTURE.height) / PICTURE.width;

/** The camera a robot comes with, going by what its parts are called. Null if none sounds like one. */
export function ownCamera(robot: Robot): CameraSpot | null {
  const score = ({ name }: { name: string }) => {
    const words = name.toLowerCase();
    if (!/cam(?!shaft)|lens|optical|realsense|rgb/.test(words) || /mount|screw|parent|imu|holder|bracket|axis/.test(words)) return 0;
    return 1 + 4 * Number(/optical/.test(words)) + 2 * Number(/rgb|color|lens/.test(words)) + 2 * Number(/head|front/.test(words)) - 3 * Number(/depth|infra|_ir|wide|fish|stereo/.test(words)) + 8 * Number(movers(robot, name).some(turns));
  };
  const [best] = robot.links.map((l) => ({ l, s: score(l) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!best) return null;
  const link = best.l.name;
  if (!/optical/i.test(link)) return { link, way: "x" }; // as ROS has it, and z for an optical frame
  // That belongs to a frame that looks along x. Some files (Fetch's) have a sign wrong there, and the camera would look back into the head.
  const held = robot.joints.find((j) => j.child === link), back = held?.type === "fixed" && new Vector3(0, 0, 1).transformDirection(poseMatrix(held.pose)).x < -0.9;
  return { link, way: back ? "-z" : "z" };
}
const turns = (j: Joint) => j.type === "revolute";

/** What people call the ways a part can look, by where they point when the robot rests. */
export function waysOf(robot: Robot, link: string): [way: Way, name: string][] {
  const at = forwardKinematics(robot, atRest(robot)).get(link)!, NAMES: [string, string, Vec3][] = [["Forwards", "Backwards", [1, 0, 0]], ["Left", "Right", [0, 1, 0]], ["Up", "Down", [0, 0, 1]]];
  const ways = (["x", "y", "z"] as const).map((w) => ({ w, to: new Vector3(...AXES[w]).transformDirection(at) }));
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]], fit = (o: number[]) => o.reduce((s, k, i) => s + Math.abs(ways[i].to.dot(new Vector3(...NAMES[k][2]))), 0);
  const best = orders.reduce((a, b) => (fit(b) > fit(a) + 1e-6 ? b : a));
  const named = ways.flatMap(({ w, to }, i): [number, Way, string][] => {
    const [name, other, axis] = NAMES[best[i]], same = to.dot(new Vector3(...axis)) >= 0, back = `-${w}` as Way;
    return [[best[i] * 2, same ? w : back, name], [best[i] * 2 + 1, same ? back : w, other]];
  });
  return named.sort((a, b) => a[0] - b[0]).map(([, w, name]) => [w, name]);
}

/** Where the camera is in its part's own frame, looking along x with z up. It sits in the middle of the side it looks out of. */
function mounted(robot: Robot, boxes: Map<string, Box3 | null>, { link, way }: CameraSpot): Matrix4 {
  const ahead = new Vector3(...AXES[way]), at = new Vector3(), box = boxes.get(link), rest = forwardKinematics(robot, atRest(robot));
  if (box && !box.isEmpty()) {
    box.getCenter(at);
    at.addScaledVector(ahead, Math.abs(box.getSize(new Vector3()).dot(ahead)) / 2 + 0.002);
  }
  // Many robots give their camera a place inside the head. It would see nothing but the shell, so it goes in front of whatever is around it.
  const held = new Map(robot.joints.filter((j) => j.type === "fixed").map((j) => [j.child, j.parent])), root = (l: string): string => (held.has(l) ? root(held.get(l)!) : l), here = rest.get(link)!;
  const near = [...boxes].filter(([name, around]) => name !== link && around && !around.isEmpty() && root(name) === root(link)) as [string, Box3][];
  for (let round = 0; round < near.length; round++) for (const [name, around] of near) { // in front of one may still be inside another
    const there = rest.get(name)!.clone().invert().multiply(here), from = at.clone().applyMatrix4(there), out = ahead.clone().transformDirection(there);
    if (!around.containsPoint(from)) continue;
    at.addScaledVector(ahead, 0.005 + Math.min(...(["x", "y", "z"] as const).filter((k) => Math.abs(out[k]) > 1e-9).map((k) => (around[out[k] > 0 ? "max" : "min"][k] - from[k]) / out[k])));
  }
  // Upright when the robot rests. One that looks straight up or down has the front of the robot at the top of its picture.
  const turned = here.clone().invert(), world = (v: Vec3) => new Vector3(...v).transformDirection(turned);
  let up = world([0, 0, 1]);
  if (Math.abs(up.dot(ahead)) > 0.95) up = world([1, 0, 0]);
  const left = new Vector3().crossVectors(up, ahead).normalize();
  return new Matrix4().makeBasis(ahead, left, new Vector3().crossVectors(ahead, left)).setPosition(at);
}

/** Where a tag is in the world. Its front is its x side. */
export const tagMatrix = ({ away, left, up }: TagSpot): Matrix4 => {
  const a = (left * Math.PI) / 180;
  return new Matrix4().makeRotationZ(a + Math.PI).setPosition(away * Math.cos(a), away * Math.sin(a), up);
};

/** Where a point is in the picture, in pixels from its top left corner. The point is as the camera has it: x ahead, y to the left and z up. */
export const inPicture = (p: Vector3): [number, number] => [PICTURE.width / 2 - (p.y / p.x) * focal, PICTURE.height / 2 - (p.z / p.x) * focal];

/** What to draw between a camera and the tag it has found: the far ends of the lines, and the black square in the picture. Without a tag the lines end a short way out, at the corners of the picture. */
export function glance(eye: Matrix4, tag: Matrix4, found: boolean): { ends: Vector3[]; square: [number, number][] } {
  const far = Math.min(0.4, new Vector3().setFromMatrixPosition(eye).distanceTo(new Vector3().setFromMatrixPosition(tag)) * 0.35), back = eye.clone().invert();
  if (!found) return { ends: [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([y, z]) => new Vector3(1, y * half, z * TALL).multiplyScalar(far).applyMatrix4(eye)), square: [] };
  return { ends: corners(SHEET).map((c) => c.applyMatrix4(tag)), square: corners(TAG_SIZE).map((c) => inPicture(c.applyMatrix4(tag).applyMatrix4(back))) };
}

/** A robot's camera and the tag it may look for. */
export class Sight {
  /** The joints that turn the camera, from the base outwards. */
  readonly turners: DrivenJoint[];
  /** The joint that looks around best: the one that turns most like a head does. */
  readonly around: DrivenJoint | null;
  /** Where the camera is in its part's own frame, looking along x with z up. */
  readonly mount: Matrix4;
  readonly tag: TagSpot;
  private chain: { joint: Joint; fixed: Matrix4 }[] = [];

  /** Without a `tag`, one is put where looking around finds it, for a robot that's like this by then. */
  constructor(private robot: Robot, private measures: Measures, readonly spot: CameraSpot, private stand: Stand, private given: TagSpot | null, from: Moment = { positions: atRest(robot), place: START }) {
    this.mount = mounted(robot, boxesOf(robot, measures), spot);
    const above = new Map(robot.joints.map((j) => [j.child, j]));
    for (let j = above.get(spot.link); j; j = above.get(j.parent)) this.chain.unshift({ joint: j, fixed: poseMatrix(j.pose) });
    this.turners = movers(robot, spot.link).filter(turns);
    const at = forwardKinematics(robot, atRest(robot)), upright = (j: DrivenJoint) => Math.abs(new Vector3(...j.axis).transformDirection(at.get(j.child)!).z);
    this.around = this.turners.reduce<DrivenJoint | null>((best, j) => (!best || upright(j) > upright(best) + 0.05 ? j : best), null);
    this.tag = given ?? this.standard(from);
  }

  /** The same for a program that begins to look when the robot is like this. */
  from(now: Moment): Sight { return this.given ? this : new Sight(this.robot, this.measures, this.spot, this.stand, null, now); }
  /** Where the camera is from the robot's own origin. Only goes through the joints that hold it, because finding the tag asks for this hundreds of times. */
  private held(q: Positions): Matrix4 {
    const m = new Matrix4();
    for (const { joint: j, fixed } of this.chain) m.multiply(fixed).multiply(motionOf(j, j.mimic ? j.mimic.multiplier * (q[j.mimic.joint] ?? 0) + j.mimic.offset : q[j.name] ?? 0));
    return m.multiply(this.mount);
  }
  private base(place: Place): Matrix4 { return baseMatrix(place, this.stand.centre).multiply(new Matrix4().makeTranslation(0, 0, this.stand.height)); }
  /** Where the camera is in the world. */
  eye(q: Positions, place: Place = START): Matrix4 { return this.base(place).multiply(this.held(q)); }

  /** Whether a detector would find the tag in the picture taken from here. Things in between aren't looked for. */
  sees(q: Positions, place: Place = START, tag = this.tag): boolean {
    const there = this.eye(q, place).invert().multiply(tagMatrix(tag)), middle = new Vector3().setFromMatrixPosition(there), front = new Vector3().setFromMatrixColumn(there, 0);
    const slant = -front.dot(middle.clone().normalize());
    if (middle.x < 0.05 || slant < SLANT || (focal * TAG_SIZE * slant) / middle.x < PIXELS) return false;
    return corners(SHEET).every((c) => { const p = c.applyMatrix4(there); return p.x > 0.02 && Math.abs(p.y / p.x) < half * MARGIN && Math.abs(p.z / p.x) < TALL * MARGIN; });
  }

  /** Positions for the joints that turn the camera, so that it looks straight at the tag, or as nearly as they can. All of them move a little rather than one a lot. */
  facing(q: Positions, place: Place = START): Positions {
    const goal = new Vector3().setFromMatrixPosition(this.base(place).invert().multiply(tagMatrix(this.tag))), names = this.turners;
    /** How far to the left of the middle of the picture it is, and how far up, as angles. */
    const off = (at: Positions): [number, number] => { const p = goal.clone().applyMatrix4(this.held(at).invert()); return [Math.atan2(p.y, p.x), Math.atan2(p.z, Math.hypot(p.x, p.y))]; };
    const now = { ...q };
    for (let round = 0; round < 80; round++) {
      const [a, b] = off(now);
      if (Math.hypot(a, b) < 1e-6) break;
      const slopes = names.map((j) => { const [c, d] = off({ ...now, [j.name]: now[j.name] + STEP }); return [(c - a) / STEP, (d - b) / STEP]; });
      const free = slopes.map(([c, d], i) => { const way = -(c * a + d * b), { lower, upper } = names[i].limit; return !(way > 0 && now[names[i].name] >= upper - 1e-9) && !(way < 0 && now[names[i].name] <= lower + 1e-9); });
      let xx = 1e-4, xy = 0, yy = 1e-4; // a little extra, so that it stays calm where no joint helps
      slopes.forEach(([c, d], i) => { if (free[i]) { xx += c * c; xy += c * d; yy += d * d; } });
      const det = xx * yy - xy * xy, u = (yy * a - xy * b) / det, v = (xx * b - xy * a) / det;
      names.forEach(({ name, limit }, i) => {
        if (free[i]) now[name] = Math.min(limit.upper, Math.max(limit.lower, now[name] - Math.min(0.3, Math.max(-0.3, slopes[i][0] * u + slopes[i][1] * v))));
      });
    }
    return Object.fromEntries(names.map((j) => [j.name, now[j.name]]));
  }

  /** Where looking around begins and ends (degrees), and how often it stops. Each stop sees a bit of what the last one did. */
  get round(): { start: number; end: number; stops: number } {
    const j = this.around!, rest = toShown(j, restOf(j)), lower = Math.max(toShown(j, j.limit.lower) * 0.8, rest - 120), upper = Math.min(toShown(j, j.limit.upper) * 0.8, rest + 120);
    const [start, end] = [lower, upper].map((v) => Math.round(Math.min(toShown(j, j.limit.upper), Math.max(toShown(j, j.limit.lower), v)))); // limits that are both on one side of zero
    return { start, end, stops: Math.min(12, Math.max(2, Math.ceil(Math.abs(end - start) / 40) + 1)) };
  }
  /** A place for the tag that the camera comes across a while after it begins to look around: a little off the middle of what it sees then. */
  private standard({ positions, place }: Moment): TagSpot {
    const fallback = { away: 1, left: 30, up: 0.3 };
    if (!this.around) return fallback;
    const { start, end, stops } = this.round, { name } = this.around, at = (stop: number): Positions => ({ ...positions, [name]: ((start + ((end - start) * stop) / (stops - 1)) * Math.PI) / 180 });
    const within = (v: number, { min, max }: { min: number; max: number }, places: number) => Math.min(max, Math.max(min, Number(v.toFixed(places))));
    for (const part of [0.6, 0.8, 0.4, 1, 0.2, 0]) for (const far of [0.9, 0.7, 1.3, 2]) for (const aside of [0.2, 0]) {
      const stop = Math.round((stops - 1) * part), p = new Vector3(far, far * aside, this.turners.length > 1 ? -far * aside * 0.6 : 0).applyMatrix4(this.eye(at(stop), place));
      const spot = { away: within(Math.hypot(p.x, p.y), TAG_RANGE.away, 2), left: Math.round((Math.atan2(p.y, p.x) * 180) / Math.PI), up: within(p.z, TAG_RANGE.up, 2) };
      if (this.sees(at(stop), place, spot)) return spot;
    }
    return fallback;
  }
}
/** How far a joint is moved to see what that does, in radians. */
const STEP = 1e-5;

/** The corners of a square this wide on the front of a tag, going round. */
export const corners = (wide: number) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([y, z]) => new Vector3(0, (y * wide) / 2, (z * wide) / 2));

/** What a robot sees with, or why it can't look for anything. `spot` is someone's own choice, and null the camera it comes with. */
export function sightOf(robot: Robot, measures: Measures, stand: Stand, spot: CameraSpot | null, tag: TagSpot | null): Sight | string {
  const on = spot && robot.links.some((l) => l.name === spot.link) ? spot : ownCamera(robot);
  if (!on) return cameraParts(robot).length ? "It has no camera. You can put one on it on the Robot tab." : "No joint turns any of its parts, so it can't look around.";
  const sight = new Sight(robot, measures, on, stand, tag);
  return sight.turners.length ? sight : "No joint turns its camera.";
}
/** The parts a camera can be put on: those that can be seen and that a joint turns, outermost first. */
export const cameraParts = (robot: Robot) => robot.links.filter((l) => l.shapes.length && movers(robot, l.name).some(turns)).map((l) => l.name).reverse();
/** Where a camera would look from a part it's put on: out of the side that's furthest from the joint holding the part. */
export function outwards(robot: Robot, measures: Measures, link: string): Way {
  const box = boxesOf(robot, measures).get(link);
  const far = (way: Way) => { const v = AXES[way]; return box && !box.isEmpty() ? Math.max(box.min.dot(new Vector3(...v)), box.max.dot(new Vector3(...v))) : 0; };
  return (Object.keys(AXES) as Way[]).reduce((best, w) => (far(w) > far(best) + 1e-6 ? w : best));
}
