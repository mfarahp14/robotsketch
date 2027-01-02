import { NO_OTHER_POSE, type Snippet, elsewhere, needsJoint, seconds, times } from "./types";

export const playSequence: Snippet = {
  id: "play_sequence", title: "Play a sequence", blurb: "Move through several saved poses in order",
  icon: { line: "M8 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM6.7 15.8 10.8 8.2M14.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM13.3 8.2 18.5 18", pen: [18.5, 18] },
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
  lesson: {
    on: "arm",
    use: "Use it for anything with several positions in a row: a wave, a dance, or a round of places to visit.",
    how: [
      "Goes to the first pose in the list and comes to a stop.",
      "Goes on to the next one, until the list is done.",
      "Starts the list again if you asked for more than one round.",
    ],
    code: [
      ["for _ in range(times):", "A loop: what's indented under this line happens as many times as you asked. The `_` is a name for a count that nobody needs."],
      ["for pose in poses:", "A loop inside that loop. It takes the poses one by one, in order. While it's busy with one, `pose` is that one's name."],
      ["robot.move_to(robot.pose(pose), seconds)", "Look that pose up and go there. The next one has to wait until the robot arrives."],
    ],
    example: (ctx) => {
      const away = elsewhere(ctx), names = Object.keys(ctx.poses);
      return away.length ? away.map((there) => ({ steps: [["play_sequence", { poses: [there, ...names.filter((name) => name !== there).slice(0, 1)], seconds: 2, times: 1 }]] })) : NO_OTHER_POSE;
    },
    tasks: [
      { ask: "Go round three times.", solve: () => [{ times: 3 }], see: "One number changed, and the first loop does the rest." },
      { ask: "Put the first pose in the list twice in a row. What does the robot do?", solve: (v) => [{ poses: [(v.poses as string[])[0], ...(v.poses as string[])] }], see: "The second time it holds still for as long as a move takes, because it's already there." },
    ],
    trouble: [
      ["It waits before its first move", "The first pose in the list is where the robot already is. Take it off the front."],
      ["It stops at every pose", "Every move here begins and ends standing still. That makes it predictable, but it can't run through a pose without stopping."],
    ],
  },
};
