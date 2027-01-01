// A sensible starting program for any robot, so the tool opens with something moving.
import { type Robot, drivenJoints, restOf, tidyShown } from "./robot";
import { type Context, type Poses, type Step, partWay, snippetById } from "./snippets";
import type { Measures } from "./solids";
import { findWheels } from "./wheels";

/** What snippets need to know about a robot. */
export const contextOf = (robot: Robot, poses: Poses, measures: Measures, fixed: boolean): Context =>
  ({ joints: drivenJoints(robot), poses, wheels: findWheels(robot, measures, fixed) });

export function starterPoses(robot: Robot): Poses {
  const joints = drivenJoints(robot);
  if (!joints.length) return {};
  return {
    home: Object.fromEntries(joints.map((j) => [j.name, tidyShown(j, restOf(j))])),
    reach: Object.fromEntries(joints.map((j) => [j.name, partWay(j, 0.7)])),
  };
}
export function starterSteps(ctx: Context): Step[] {
  // Something that drives starts by driving.
  const steps = ["drive_shape", "play_sequence", "sweep"].map(snippetById).filter((s) => !s.unfit(ctx)).map((s, i) => ({ id: i + 1, snippet: s.id, values: s.defaults(ctx) }));
  // Robots start at home, so go somewhere else first. Ending stretched out makes the sweep easy to see.
  for (const s of steps) if (s.snippet === "play_sequence" && ctx.poses.reach) s.values.poses = ["reach", "home", "reach"];
  return steps;
}
