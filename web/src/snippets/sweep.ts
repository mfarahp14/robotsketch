import type { Move } from "../motion";
import { type Snippet, byName, needsJoint, partWay, rangeOf, seconds, times } from "./types";

export const sweep: Snippet = {
  id: "sweep", title: "Sweep a joint", blurb: "Swing one joint back and forth",
  unfit: needsJoint,
  defaults: (ctx) => {
    const j = ctx.joints[0];
    return { joint: j.name, start: partWay(j, 0.35), end: partWay(j, 0.65), seconds: 1.5, times: 2 };
  },
  fields: (ctx, v) => {
    const range = rangeOf(byName(ctx, v.joint));
    return [
      { key: "joint", label: "Joint", kind: "joint" },
      { key: "start", label: "Between", kind: "number", ...range },
      { key: "end", label: "And", kind: "number", ...range },
      seconds("Each way takes"), times("Back and forth"),
    ];
  },
  plan: (v) => {
    const to = (key: string): Move => ({ targets: { [v.joint as string]: v[key] as number }, seconds: v.seconds as number });
    return [to("start"), ...Array.from({ length: v.times as number }, () => [to("end"), to("start")]).flat()];
  },
  python: {
    name: "sweep",
    source: `def sweep(robot, joint, start, end, seconds, times):
    """Swing one joint between two positions. \`seconds\` is the time each way."""
    robot.move_to({joint: start}, seconds)
    for _ in range(times):
        robot.move_to({joint: end}, seconds)
        robot.move_to({joint: start}, seconds)
`,
    args: (v) => ({ joint: v.joint, start: v.start, end: v.end, seconds: v.seconds, times: v.times }),
  },
  lesson: {
    on: "pan_tilt",
    use: "Use it to look around with a camera, to wave, or to run a joint over and over while you watch for trouble.",
    how: [
      "Goes to the first position, from wherever the joint is.",
      "Swings to the second position and back. That counts as once.",
      "Swings again as often as you asked, and ends at the first position.",
    ],
    code: [
      ["robot.move_to({joint: start}, seconds)", "Go to the first position. It's above the loop, so it happens only once."],
      ["for _ in range(times):", "Do the two lines under this one as many times as you asked."],
      ["robot.move_to({joint: end}, seconds)", "Out to the other end."],
      ["robot.move_to({joint: start}, seconds)", "And back again."],
    ],
    tasks: [
      { ask: "Swing five times.", solve: () => ({ times: 5 }), see: "That makes 11 moves: one to get to the start, then five out and five back." },
      { ask: "Begin at the other end.", solve: (v) => ({ start: v.end, end: v.start }), see: "Trade the two positions and the swing runs the other way round." },
    ],
    trouble: [
      ["It makes one move more than I counted", "The first move only brings the joint to its starting position."],
      ["The whole robot shakes in Gazebo", "A heavy part that turns round quickly pushes back on everything that holds it. Give each way more time."],
    ],
  },
};
