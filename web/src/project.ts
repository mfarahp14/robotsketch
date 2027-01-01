// A sensible starting program for any robot, so the tool opens with something moving.
import { type Robot, drivenJoints, restOf, tidyShown } from "./robot";
import { type Context, type Poses, type Step, partWay, snippetById } from "./snippets";

export function starterPoses(robot: Robot): Poses {
  const joints = drivenJoints(robot);
  if (!joints.length) return {};
  return {
    home: Object.fromEntries(joints.map((j) => [j.name, tidyShown(j, restOf(j))])),
    reach: Object.fromEntries(joints.map((j) => [j.name, partWay(j, 0.7)])),
  };
}
export function starterSteps(ctx: Context): Step[] {
  // The sequence ends stretched out, which makes the sweep after it easy to see.
  return ["play_sequence", "sweep"].map(snippetById).filter((s) => !s.unfit(ctx)).map((s, i) => ({ id: i + 1, snippet: s.id, values: s.defaults(ctx) }));
}
