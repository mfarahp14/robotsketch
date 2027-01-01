import { type Snippet, needsJoint, seconds, times } from "./types";

export const playSequence: Snippet = {
  id: "play_sequence", title: "Play a sequence", blurb: "Move through several saved poses in order",
  unfit: needsJoint,
  defaults: (ctx) => ({ poses: Object.keys(ctx.poses).slice(0, 2), seconds: 2, times: 1 }),
  fields: () => [{ key: "poses", label: "Poses, in order", kind: "poses" }, seconds("Each move takes"), times("Repeat")],
  plan: (v, ctx) => Array.from({ length: v.times as number }, () =>
    (v.poses as string[]).map((p) => ({ targets: ctx.poses[p], seconds: v.seconds as number }))).flat(),
  python: {
    name: "play_sequence",
    source: `def play_sequence(robot, poses, seconds, times):
    """Move through saved poses in order. \`seconds\` is the time for each move."""
    for _ in range(times):
        for pose in poses:
            robot.move_to(robot.pose(pose), seconds)
`,
    args: (v) => ({ poses: v.poses, seconds: v.seconds, times: v.times }),
  },
};
