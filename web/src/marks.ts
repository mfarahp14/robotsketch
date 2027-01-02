// What's written on the drawing: the size a variable sets, or how far a joint can go, as a plan shows them.
// A mark is a line with a tick at each end and words beside it. Where it goes is worked out from the robot; drawing it is the last part.
import { Vector3 } from "three";
import { type DrivenJoint, type Robot, type Vec3, drivenJoints, placesOf, poseMatrix, tidyShown, unitOf } from "./robot";
import type { Measures } from "./solids";
import { middleOf, sizeOf } from "./stance";

/** Points in the frame of a part. */
interface Line { link: string; points: Vec3[] }
export interface Mark {
  /** Where the line could go. The place that's easiest to see is used. */
  places: Line[];
  /** One word in the middle, or one at each end. */
  words: [string] | [string, string];
  /** It runs beside the part, with thin lines leading up to it. */
  beside: boolean;
  /** A hand that points at the line, as on a clock. */
  hand?: Line;
}

const AROUND = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

/** The size that is `value` here and something else in `other`, which is the same robot with that size changed. Null if no part has it. */
export function sizeMark(robot: Robot, other: Robot, value: number, words: string): Mark | null {
  const places: Line[] = [];
  let beside = true;
  robot.links.forEach((link, i) => link.shapes.forEach(({ geometry: g, pose }, k) => {
    const o = other.links[i]?.shapes[k]?.geometry, frame = poseMatrix(pose), is = (here: number, there: number) => Math.abs(here - value) < 1e-9 && here !== there;
    const add = (...points: Vec3[]) => places.push({ link: link.name, points: points.map((p) => new Vector3(...p).applyMatrix4(frame).toArray()) });
    if (g.kind === "box" && o?.kind === "box") {
      const long = g.size.findIndex((s, n) => is(s, o.size[n])), [a, b] = [0, 1, 2].filter((n) => n !== long), at = (end: number, x: number, y: number) => { const p: Vec3 = [0, 0, 0]; p[long] = (end * value) / 2; p[a] = (x * g.size[a]) / 2; p[b] = (y * g.size[b]) / 2; return p; };
      if (long >= 0) for (const x of [-1, 1]) for (const y of [-1, 1]) add(at(-1, x, y), at(1, x, y));
    } else if (g.kind === "cylinder" && o?.kind === "cylinder") {
      const rim = (a: number, z: number): Vec3 => [g.radius * Math.cos(a), g.radius * Math.sin(a), z];
      if (is(g.length, o.length)) for (const a of AROUND) add(rim(a, -value / 2), rim(a, value / 2));
      else if (is(g.radius, o.radius)) { beside = false; for (const z of [-g.length / 2, g.length / 2]) for (const a of AROUND) add([0, 0, z], rim(a, z)); }
    }
  }));
  return places.length ? { places, words: [words], beside } : null;
}

/** How far a joint goes: an arc round it with a hand at where it is now, or a line along it if it slides. */
export function rangeMark(robot: Robot, measures: Measures, j: DrivenJoint): Mark {
  const { lower, upper } = j.limit, reach = sizeOf(robot, measures) * 0.22, axis = new Vector3(...j.axis), home = poseMatrix(j.pose), at = (p: Vector3) => p.applyMatrix4(home).toArray();
  const words = [lower, upper].map((v) => `${String(Number(tidyShown(j, v).toFixed(placesOf(j)))).replace("-", "−")}${unitOf(j) === "m" ? " m" : "°"}`) as [string, string];
  const out = new Vector3(...middleOf(robot, measures, j.child)).projectOnPlane(axis);
  if (j.type === "prismatic") {
    const side = out.toArray();
    return { words, beside: false, places: [{ link: j.parent, points: [lower, upper].map((v) => at(out.clone().addScaledVector(axis, v))) }], hand: { link: j.child, points: [side, side] } };
  }
  if (out.length() < reach * 0.1) out.copy(Math.abs(axis.x) > 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).projectOnPlane(axis); // it turns in place, so any way out will do
  out.setLength(reach);
  const steps = Math.max(2, Math.ceil((upper - lower) / 0.08));
  return { words, beside: false, places: [{ link: j.parent, points: Array.from({ length: steps + 1 }, (_, i) => at(out.clone().applyAxisAngle(axis, lower + ((upper - lower) * i) / steps))) }], hand: { link: j.child, points: [[0, 0, 0], out.toArray()] } };
}

/** The first joint that goes further, or less far, in `other`, which is the same robot with something about it changed. */
export function rangeChanged(robot: Robot, other: Robot): DrivenJoint | undefined {
  const there = new Map(drivenJoints(other).map((j) => [j.name, j.limit]));
  return drivenJoints(robot).find(({ name, limit }) => { const o = there.get(name); return o && (o.lower !== limit.lower || o.upper !== limit.upper); });
}

/** A point on the page, and how far into the picture it is. */
interface Seen { x: number; y: number; z?: number }
const TICK = 7, CLEAR = 26, LETTER = 9.6, TALL = 24; // pixels: half a tick, how far a line beside a part keeps from it, and the size of words

const way = (from: Seen, to: Seen): Seen => { const d = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: (to.x - from.x) / d, y: (to.y - from.y) / d }; };
const path = (points: Seen[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
/** A short stroke across a line that ends here, going this way. */
const tick = ({ x, y }: Seen, to: Seen) => path([{ x: x - to.y * TICK, y: y + to.x * TICK }, { x: x + to.y * TICK, y: y - to.x * TICK }]);
/** Words on a patch of plain paper, just off a point in this direction. */
function word(text: string, at: Seen, to: Seen): string {
  const wide = text.length * LETTER + 10, off = 9 + (Math.abs(to.x) * wide + Math.abs(to.y) * TALL) / 2, x = at.x + to.x * off, y = at.y + to.y * off;
  return `<rect x="${x - wide / 2}" y="${y - TALL / 2}" width="${wide}" height="${TALL}" rx="6"/><text x="${x}" y="${y + 1}" text-anchor="middle" dominant-baseline="central">${text}</text>`;
}

/** Draws marks over the 3D view. */
export class Marks {
  private svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  private mark: Mark | null = null;

  constructor(host: HTMLElement) {
    this.svg.id = "marks";
    this.svg.setAttribute("aria-hidden", "true"); // the same numbers are beside the controls
    host.append(this.svg);
  }
  /** Takes on another mark, to be drawn next time, or none. */
  show(mark: Mark | null): void { this.mark = mark; }
  /** Draws it where its parts are now. `see` tells where a point of a part is on the page. */
  draw(see: (link: string, point: Vec3) => Required<Seen>): void {
    if (!this.mark) return this.svg.replaceChildren();
    const { places, words, beside, hand } = this.mark, all = places.map(({ link, points }) => points.map((p) => see(link, p)));
    // Beside a part, the line goes outside it: to the right if it stands up, and below if it lies down.
    const along = way(all[0][0], all[0].at(-1)!);
    let out = { x: along.y, y: -along.x };
    if (Math.abs(out.x) > 0.6 ? out.x < 0 : out.y < 0) out = { x: -out.x, y: -out.y };
    const outside = (at: Seen[]) => at.reduce((s, p) => s + p.x * out.x + p.y * out.y, 0);
    const inFront = (at: Required<Seen>[]) => at.at(-1)!.x - at.at(-1)!.y - at[0].z * 1e7; // on the part that's nearest, up and to the right
    const score = beside ? outside : inFront, edge = all.reduce((best, x) => (score(x) > score(best) ? x : best)), off = beside ? CLEAR : 0;
    const line = edge.map((p) => ({ x: p.x + out.x * off, y: p.y + out.y * off })), first = line[0], last = line.at(-1)!, before = way(line[1], first), after = way(line.at(-2)!, last);
    const pointer = hand?.points.map((p) => see(hand.link, p)), main = path(line) + tick(first, before) + tick(last, after);
    /** Words at the end of an arc stand outside it, over the arc itself, so that two ends that nearly meet leave room for both. */
    const clear = (end: Seen, on: Seen) => { if (!pointer || line.length < 3) return on; const from = way(pointer[0], end); return way({ x: 0, y: 0 }, { x: from.x * 1.5 - on.x, y: from.y * 1.5 - on.y }); };
    this.svg.innerHTML = (beside ? `<path class="thin" d="${path([edge[0], first])}${path([edge.at(-1)!, last])}"/>` : "")
      + `<path class="bare" d="${main}"/><path d="${main}"/>`
      + (pointer ? `<path class="bare" d="${path(pointer)}"/><path class="hand" d="${path(pointer)}"/><circle cx="${pointer[1].x}" cy="${pointer[1].y}" r="6"/>` : "")
      + (words.length === 2 ? word(words[0], first, clear(first, before)) + word(words[1], last, clear(last, after))
        : beside ? word(words[0], { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }, out) : word(words[0], last, after));
  }
}
