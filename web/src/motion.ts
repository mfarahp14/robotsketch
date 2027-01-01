// Turns moves into timed motion. src/ros/motion.py applies the same two rules on the
// robot (limits are errors, moves too fast are slowed down); tests keep them in step.
import { type DrivenJoint, type Positions, type Robot, drivenJoints, fromShown, restOf } from "./robot";

/** Go to these targets (degrees or metres), taking at least this long. */
export interface Move { targets: Record<string, number>; seconds: number }
export interface Segment { from: Positions; to: Positions; start: number; duration: number; step: number }

/** A smooth start and stop peaks at 1.5x the average speed. */
const PEAK = 1.5;

export function safeDuration(joints: DrivenJoint[], from: Positions, to: Positions, seconds: number, speed: number): number {
  return Math.max(seconds, ...joints.map((j) => (PEAK * Math.abs(to[j.name] - from[j.name])) / (j.limit.velocity * speed)));
}

/** `steps[i]` holds the moves of program step i. `speed` is a fraction of each joint's own limit. */
export function timeline(robot: Robot, steps: Move[][], speed: number): Segment[] {
  const joints = drivenJoints(robot);
  let from: Positions = Object.fromEntries(joints.map((j) => [j.name, restOf(j)]));
  let start = 0;
  const out: Segment[] = [];
  steps.forEach((moves, step) => {
    for (const m of moves) {
      const to = { ...from };
      for (const j of joints) if (j.name in m.targets) to[j.name] = fromShown(j, m.targets[j.name]);
      const duration = safeDuration(joints, from, to, m.seconds, speed);
      out.push({ from, to, start, duration, step });
      start += duration;
      from = to;
    }
  });
  return out;
}
export const totalTime = (segments: Segment[]) => { const last = segments.at(-1); return last ? last.start + last.duration : 0; };

export function sample(segments: Segment[], t: number): { positions: Positions; step: number } | null {
  const s = segments.find((x) => t < x.start + x.duration) ?? segments.at(-1);
  if (!s) return null;
  const u = Math.min(1, Math.max(0, (t - s.start) / s.duration));
  const k = u * u * (3 - 2 * u); // the cubic ROS's trajectory controller follows between two stops
  return { positions: Object.fromEntries(Object.keys(s.to).map((n) => [n, s.from[n] + (s.to[n] - s.from[n]) * k])), step: s.step };
}
