// Something to pick up: a block that fits the gripper where the program closes it, on a table, and another table where it's
// let go. Worked out from the robot's shapes and its program, for the 3D view and for Gazebo alike. Never draws.
import { type Box3, Matrix3, Matrix4, Vector3 } from "three";
import { OBB } from "three/addons/math/OBB.js";
import { type Segment, sample } from "./motion";
import { type DrivenJoint, type Positions, type Robot, type Vec3, drivenJoints, forwardKinematics } from "./robot";
import type { Measures } from "./solids";
import { type Step, snippetById } from "./snippets";
import { boxesOf } from "./stance";
import type { Stand } from "./trace";
import { type Place, baseMatrix } from "./wheels";

/** A box that stands upright: its size, its middle, and how far it's turned to the left. */
export interface Upright { size: Vec3; at: Vec3; yaw: number }
/** The block, the tables it stands on, and when it's carried. */
export interface Block extends Upright {
  tables: Upright[];
  trips: Trip[];
}
/** Carried by a part of the robot from one moment to another. `held` is where it is in that part's own frame. */
interface Trip { from: number; to: number; by: string; held: Matrix4; until: Matrix4 }

/** How much further than the block's side the gripper is asked to close, so that it presses. Less than what the exported
 *  project lets a joint fall short by (see `goal` in ros/export.ts), so that holding something counts as having got there. */
const PRESS = { slide: 0.004, turn: 0.02 };
/** Its colour, and that of the tables. */
export const BLOCK_COLOUR = "#fabd00", TABLE_COLOUR = "#f5f5fa";
const SPARE = 0.003; // room on either side of it before the gripper closes, in metres
const BELOW = 0.01; // how far it reaches below the fingers, so that they stay clear of the table
const BIGGEST = 0.06, DEEPEST = 0.04; // how far it reaches up between the fingers, and how deep it is, at most
const AROUND = 0.03; // how much wider a table is
const LOOKS = 12; // at every move, to see whether anything is in the way

const upright = (b: Upright) => new Matrix4().makeRotationZ(b.yaw).setPosition(...b.at);
const solid = (size: Vector3, at: Matrix4) => new OBB(new Vector3(), size.clone().multiplyScalar(0.5), new Matrix3()).applyMatrix4(at);
const boxAt = ({ min, max }: Box3, at: Matrix4) => solid(max.clone().sub(min), at.clone().multiply(new Matrix4().setPosition(min.clone().add(max).multiplyScalar(0.5))));

/** Where every part of a robot is in the world. */
export function partsAt(robot: Robot, { height, centre }: Stand, positions: Positions, place: Place): Map<string, Matrix4> {
  const base = baseMatrix(place, centre).multiply(new Matrix4().makeTranslation(0, 0, height));
  return new Map([...forwardKinematics(robot, positions)].map(([name, m]) => [name, m.premultiply(base)]));
}

/** The block for a program, or why there can't be one. Null if the program doesn't pick anything up. */
export function blockFor(robot: Robot, measures: Measures, stand: Stand, steps: Step[], segments: Segment[]): Block | string | null {
  const grips = gripsIn(steps, segments);
  if (!grips.length) return null;
  const world = (positions: Positions, place: Place) => partsAt(robot, stand, positions, place), { closing, joint: name, open } = grips[0];
  const joint = drivenJoints(robot).find((j) => j.name === name)!, parts = boxesOf(robot, measures);
  const made = fitted(robot, parts, joint, open, closing, world);
  if (typeof made === "string") return made;

  // Follow it through the program: it's picked up whenever the gripper closes where it is.
  const size = new Vector3(...made.size), tables: Upright[] = [], trips: Trip[] = [], by = joint.parent;
  const held = world(closing.to, closing.place).get(by)!.invert().multiply(upright(made));
  let at = upright(made);
  const putDown = (): string | null => {
    const middle = new Vector3().setFromMatrixPosition(at), up = new Vector3().setFromMatrixColumn(at, 2), ahead = new Vector3().setFromMatrixColumn(at, 0), top = middle.z - size.z / 2 - (tables.length ? 0.002 : 0);
    if (up.z < 0.995) return "The gripper is tilted where it lets go, so a block would fall over.";
    if (top < -0.005) return "It would have to put a block into the floor.";
    if (top > 0.01 && !tables.some((t) => Math.hypot(t.at[0] - middle.x, t.at[1] - middle.y) < 0.002)) tables.push({ size: [size.x + AROUND, size.y + AROUND, top], at: [middle.x, middle.y, top / 2], yaw: Math.atan2(ahead.y, ahead.x) });
    return null;
  };
  let wrong = putDown();
  for (const g of grips) {
    const now = world(g.closing.to, g.closing.place).get(by)!.multiply(held);
    if (g.joint !== name || new Vector3().setFromMatrixPosition(now).distanceTo(new Vector3().setFromMatrixPosition(at)) > 0.005) continue;
    at = world(g.opening.from, g.opening.place).get(by)!.multiply(held);
    trips.push({ from: g.closing.start + g.closing.duration, to: g.opening.start, by, held, until: at });
    wrong ??= putDown();
  }
  if (wrong) return wrong;
  const block = { ...made, tables, trips };
  return inTheWay(block, parts, grips, segments, world) ?? block;
}

/** When the program's steps close a gripper on something and let go of it. */
interface Grip { joint: string; open: number; closing: Segment; opening: Segment }
function gripsIn(steps: Step[], segments: Segment[]): Grip[] {
  const out: Grip[] = [];
  for (let i = 0; i < segments.length;) {
    const { step } = segments[i], { snippet, values } = steps[step], { holds } = snippetById(snippet);
    let end = i;
    while (segments[end]?.step === step) end++;
    if (holds) for (let k = i; k + holds.moves <= end; k += holds.moves) {
      const closing = segments[k + holds.closes], joint = values[holds.joint] as string;
      out.push({ joint, open: closing.from[joint], closing, opening: segments[k + holds.opens] });
    }
    i = end;
  }
  return out;
}

/** A block between the two sides of the gripper that come together, or why none fits. */
function fitted(robot: Robot, parts: Map<string, Box3 | null>, joint: DrivenJoint, open: number, { to, place }: Segment, world: (q: Positions, p: Place) => Map<string, Matrix4>): Upright | string {
  const closed = to[joint.name], press = PRESS[joint.type === "prismatic" ? "slide" : "turn"];
  const touching = world({ ...to, [joint.name]: closed + Math.sign(open - closed) * Math.min(press, Math.abs(open - closed)) }, place), wide = world({ ...to, [joint.name]: open }, place);
  const under = (link: string): string[] => [link, ...robot.joints.filter((j) => j.parent === link).flatMap((j) => under(j.child))];
  const moving = new Set(robot.joints.filter((j) => j === joint || j.mimic?.joint === joint.name).flatMap((j) => under(j.child)));
  const known = (names: Iterable<string>) => [...names].filter((l) => parts.get(l)), middle = (l: string, m: Map<string, Matrix4>) => parts.get(l)!.getCenter(new Vector3()).applyMatrix4(m.get(l)!);
  const one = known(under(joint.child))[0];
  if (!one) return "The gripper's shape isn't known.";
  const opened = (l: string) => middle(l, wide).sub(middle(l, touching)), first = opened(one);
  if (first.length() < SPARE) return "The gripper hardly opens before it closes.";
  // The way it opens. A finger that turns goes round in an arc, which the one on the other side evens out.
  const across = known(moving).map(opened).reduce((sum, d) => sum.addScaledVector(d, Math.sign(d.dot(first))), new Vector3()).normalize();
  if (Math.abs(across.z) > 0.1) return "The gripper doesn't close from the sides where it picks up, so a block standing there wouldn't fit in.";
  across.setZ(0).normalize();
  const along = new Vector3(-across.y, across.x, 0), ways = [across, along, new Vector3(0, 0, 1)];
  /** From where to where a part reaches, each way. */
  const reach = (l: string, m: Map<string, Matrix4>) => {
    const b = parts.get(l)!, all = [b.min.x, b.max.x].flatMap((x) => [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => new Vector3(x, y, z).applyMatrix4(m.get(l)!))));
    return ways.map((w) => { const d = all.map((p) => p.dot(w)); return [Math.min(...d), Math.max(...d)]; });
  };
  // The two sides that face each other and come closest.
  let best: { gap: number; near: string; far: string } | null = null;
  const facing = (near: string, far: string, m: Map<string, Matrix4>) => {
    const a = reach(near, m), b = reach(far, m);
    return { gap: a[0][0] - b[0][1], from: b[0][1], low: Math.min(a[2][0], b[2][0]), shared: [1, 2].map((k) => [Math.max(a[k][0], b[k][0]), Math.min(a[k][1], b[k][1])]) };
  };
  const opens = (l: string) => opened(l).dot(across) > SPARE / 2;
  for (const near of known(moving)) if (opens(near)) for (const far of known(under(joint.parent))) {
    if (far === near || opens(far)) continue;
    const { gap, shared } = facing(near, far, touching);
    if (gap > -0.001 && shared.every(([a, b]) => b - a > 0.004) && (!best || gap < best.gap)) best = { gap, near, far };
  }
  if (!best) return "No two sides of the gripper were found that close on something between them.";
  const { near, far } = best, { gap: least, from: edge, low, shared: [[y0, y1], [z0, z1]] } = facing(near, far, touching), deep = Math.min(DEEPEST, (y1 - y0) * 0.9), yaw = Math.atan2(across.y, across.x);
  const bottom = low - BELOW < 0.02 ? 0 : low - BELOW, top = z0 + Math.min(BIGGEST, (z1 - z0) * 0.7), start = edge + least / 2;
  /** How far there is from the middle to a side of the gripper, over the whole depth of the block. Fingers that turn are further apart at one end. */
  const room = (link: string, way: 1 | -1, m: Map<string, Matrix4>) => {
    const side = boxAt(parts.get(link)!, m.get(link)!);
    let free = 0, hit = 1;
    for (let i = 0; i < 16; i++) {
      const wide = (free + hit) / 2, c = across.clone().multiplyScalar(start + (way * wide) / 2).addScaledVector(along, (y0 + y1) / 2);
      if (solid(new Vector3(wide, deep, top - bottom), upright({ size: [0, 0, 0], at: [c.x, c.y, (top + bottom) / 2], yaw })).intersectsOBB(side)) hit = wide; else free = wide;
    }
    return free;
  };
  const right = room(near, 1, touching), left = room(far, -1, touching), gap = left + right, spare = room(far, -1, wide) - left;
  if (gap < 0.005) return "The gripper closes all the way, which leaves no room for a block. Set “Closed at” a little wider.";
  if (room(near, 1, wide) + room(far, -1, wide) < gap + 2 * SPARE) return "The gripper hardly opens before it closes.";
  const at = across.clone().multiplyScalar(start + (right - left) / 2 + Math.max(0, SPARE - spare)).addScaledVector(along, (y0 + y1) / 2); // a side that stays where it is shouldn't scrape along the block
  return { size: [gap, deep, top - bottom], at: [at.x, at.y, (top + bottom) / 2], yaw };
}

/** What the robot or the block would run into on the way, if anything. */
function inTheWay(block: Block, parts: Map<string, Box3 | null>, grips: Grip[], segments: Segment[], world: (q: Positions, p: Place) => Map<string, Matrix4>): string | null {
  const gripping = new Set(grips.flatMap((g) => [g.closing, g.opening])), size = new Vector3(...block.size).subScalar(0.002);
  const tables = block.tables.map((t) => solid(new Vector3(...t.size).subScalar(0.008), upright(t))); // it may slide over the edge of one
  const seen = new Set<string>(); // long programs make the same moves over and over
  for (const s of segments) {
    const move = JSON.stringify([s.from, s.to, s.place, s.distance, s.turn, block.trips.filter((x) => x.from <= s.start).length, block.trips.filter((x) => x.to <= s.start).length]);
    if (seen.has(move)) continue;
    seen.add(move);
    for (let i = 0; i <= LOOKS; i++) {
      const t = s.start + (s.duration * i) / LOOKS, { positions, place } = sample(segments, Math.min(t, s.start + s.duration - 1e-6))!, where = world(positions, place);
      const trip = block.trips.find((x) => t >= x.from && t <= x.to), thing = solid(size, blockAt(block, t, where));
      if (trip && tables.some((table) => table.intersectsOBB(thing))) return "A block would bump into a table on the way.";
      for (const [name, box] of parts) {
        if (!box) continue;
        const part = boxAt(box, where.get(name)!);
        if (tables.some((table) => table.intersectsOBB(part))) return "The robot would bump into the table that a block stands on.";
        if (!trip && !gripping.has(s) && thing.intersectsOBB(part)) return block.trips.some((x) => t > x.to) ? "The robot would run into the block after putting it down." : "The robot would knock a block over on the way.";
      }
    }
  }
  return null;
}

/** Where the block is at a moment of the program, given where the robot's parts are then. */
export function blockAt(block: Block, t: number, parts: Map<string, Matrix4>): Matrix4 {
  const trip = block.trips.findLast((x) => t >= x.from);
  if (!trip) return upright(block);
  return t <= trip.to ? parts.get(trip.by)!.clone().multiply(trip.held) : trip.until.clone();
}
