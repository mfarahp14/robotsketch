// A sensible starting program for any robot, so the tool opens with something moving.
import { type Segment, sample } from "./motion";
import { type Robot, drivenJoints, fromShown, restOf, tidyShown } from "./robot";
import { type Context, type Poses, type Step, partWay, snippetById } from "./snippets";
import type { Measures } from "./solids";
import { standing, underFloor } from "./stance";
import { findWheels } from "./wheels";

/** What snippets need to know about a robot. */
export const contextOf = (robot: Robot, poses: Poses, measures: Measures, fixed: boolean): Context =>
  ({ joints: drivenJoints(robot), poses, wheels: findWheels(robot, measures, fixed) });

export function starterPoses(robot: Robot, measures: Measures = new Map(), fixed = true): Poses {
  const joints = drivenJoints(robot);
  if (!joints.length) return {};
  const home = Object.fromEntries(joints.map((j) => [j.name, tidyShown(j, restOf(j))]));
  // Most of the way through every joint's range looks lively, but on some robots that's in the floor. Then go less far.
  const far = Object.fromEntries(joints.map((j) => [j.name, partWay(j, 0.7)]));
  const toward = (part: number) => Object.fromEntries(joints.map((j) => [j.name, tidyShown(j, fromShown(j, home[j.name] + (far[j.name] - home[j.name]) * part))]));
  const height = standing(robot, measures, fixed), parts = [1, 0.85, 0.7, 0.55, 0.4, 0.25, 0.1];
  const clear = (part: number) => !underFloor(robot, measures, height, Object.fromEntries(Object.entries(toward(part)).map(([k, v]) => [k, fromShown(joints.find((j) => j.name === k)!, v)])));
  const reach = fixed ? parts.find((p) => parts.filter((q) => q <= p).every(clear)) ?? 1 : 1;
  return { home, reach: reach === 1 ? far : toward(reach) };
}
/** The steps in which part of the robot would go through the floor. Walking robots are left out: how they stand depends on balance. */
export function stepsUnderFloor(robot: Robot, measures: Measures, fixed: boolean, segments: Segment[]): Set<number> {
  const out = new Set<number>(), steady = fixed || segments.some((s) => s.distance || s.turn);
  if (!steady) return out;
  const height = standing(robot, measures, fixed);
  if (underFloor(robot, measures, height)) return out; // it starts there, so moves aren't to blame
  for (const s of segments) for (let i = 1; i <= 8 && !out.has(s.step); i++) {
    const at = sample([{ ...s, start: 0 }], (s.duration * i) / 8)!.positions;
    // Wheels are left as they are: a turning one never gets lower, but the box around it would.
    if (underFloor(robot, measures, height, Object.fromEntries(drivenJoints(robot).map((j) => [j.name, at[j.name]])))) out.add(s.step);
  }
  return out;
}
export function starterSteps(ctx: Context): Step[] {
  // Something that drives starts by driving.
  const steps = ["drive_shape", "play_sequence", "sweep"].map(snippetById).filter((s) => !s.unfit(ctx)).map((s, i) => ({ id: i + 1, snippet: s.id, values: s.defaults(ctx) }));
  // Robots start at home, so go somewhere else first. Ending stretched out makes the sweep easy to see.
  for (const s of steps) if (s.snippet === "play_sequence" && ctx.poses.reach) s.values.poses = ["reach", "home", "reach"];
  return steps;
}
