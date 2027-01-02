// Turns moves into timed motion. src/ros/motion.py applies the same rules on the robot
// (limits are errors, moves too fast are slowed down); tests keep them in step.
import { type DrivenJoint, type Positions, type Robot, atRest, drivenJoints, fromShown } from "./robot";
import { type Place, START, type Wheels, drive, wheelTurns } from "./wheels";

/** Go to these targets (degrees or metres), or drive this far (metres) or turn this much (degrees, to the left), taking at least this long. */
export interface Move { targets?: Record<string, number>; distance?: number; turn?: number; seconds: number;
  /** The call of `robot` that makes this move, if it isn't the usual one. */
  by?: string;
  /** Set if the program gives up after this move, and says this. */
  ends?: string;
}
/** Where the robot is when a step begins. */
export interface Moment { positions: Positions; place: Place }
export interface Segment {
  from: Positions; to: Positions; start: number; duration: number; step: number;
  /** Where the robot sets off from, how far it drives (metres) and turns (radians). */
  place: Place; distance: number; turn: number;
  /** What was asked for. */
  move: Move;
}

/** A smooth start and stop peaks at 1.5x the average speed. */
const PEAK = 1.5;

export function safeDuration(joints: DrivenJoint[], from: Positions, to: Positions, seconds: number, speed: number): number {
  return Math.max(seconds, ...joints.map((j) => (PEAK * Math.abs(to[j.name] - from[j.name])) / (j.limit.velocity * speed)));
}
/** The same for driving, so that no wheel exceeds its speed. */
export function driveDuration(w: Wheels, distance: number, turn: number, seconds: number, speed: number): number {
  const rim = Math.abs(distance) + (Math.abs(turn) * w.separation) / 2;
  return Math.max(seconds, (PEAK * rim) / (w.radius * w.speed * speed));
}

/** `steps[i]` gives the moves of program step i, which may depend on where the robot is by then. `speed` is a fraction of each joint's own limit. */
export function timeline(robot: Robot, steps: (Move[] | ((now: Moment) => Move[]))[], speed: number, wheels: Wheels | null = null): Segment[] {
  const joints = drivenJoints(robot);
  let from: Positions = { ...atRest(robot), ...Object.fromEntries([...(wheels?.left ?? []), ...(wheels?.right ?? [])].map((name) => [name, 0])) };
  let start = 0, place = START;
  const out: Segment[] = [];
  for (const [step, moves] of steps.entries()) {
    for (const m of typeof moves === "function" ? moves({ positions: from, place }) : moves) {
      const to = { ...from }, distance = m.distance ?? 0, turn = ((m.turn ?? 0) * Math.PI) / 180;
      for (const j of joints) if (m.targets && j.name in m.targets) to[j.name] = fromShown(j, m.targets[j.name]);
      let duration = safeDuration(joints, from, to, m.seconds, speed);
      if (wheels && (distance || turn)) {
        for (const [name, by] of Object.entries(wheelTurns(wheels, distance, turn))) to[name] += by;
        duration = driveDuration(wheels, distance, turn, duration, speed);
      }
      out.push({ from, to, start, duration, step, place, distance, turn, move: m });
      start += duration;
      from = to;
      place = drive(place, distance, turn);
      if (m.ends) return out;
    }
  }
  return out;
}
/** How fast a move gets at its fastest: 1 is the top speed of the joint, or wheel, that it asks most of. */
export function haste(joints: DrivenJoint[], wheels: Wheels | null, { from, to, duration }: Segment): number {
  const most = new Map(joints.map((j) => [j.name, j.limit.velocity]));
  return Math.min(1, Math.max(0, ...Object.keys(to).map((n) => (PEAK * Math.abs(to[n] - from[n])) / duration / (most.get(n) ?? wheels!.speed))));
}
export const totalTime = (segments: Segment[]) => { const last = segments.at(-1); return last ? last.start + last.duration : 0; };

/** Where everything is at time `t`, and which move (counted over the whole program) and step that's in. */
export function sample(segments: Segment[], t: number): { positions: Positions; place: Place; step: number; move: number } | null {
  const i = segments.findIndex((x) => t < x.start + x.duration), move = i < 0 ? segments.length - 1 : i, s = segments[move];
  if (!s) return null;
  const u = Math.min(1, Math.max(0, (t - s.start) / s.duration));
  const k = u * u * (3 - 2 * u); // the cubic ROS's trajectory controller follows between two stops
  return {
    positions: Object.fromEntries(Object.keys(s.to).map((n) => [n, s.from[n] + (s.to[n] - s.from[n]) * k])),
    place: drive(s.place, s.distance * k, s.turn * k), step: s.step, move,
  };
}
