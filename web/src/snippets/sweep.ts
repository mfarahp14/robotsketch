import type { Move } from "../motion";
import { type Snippet, needsJoint, partWay, seconds, shownLimits, times } from "./types";

export const sweep: Snippet = {
  id: "sweep", title: "Sweep a joint", blurb: "Swing one joint back and forth",
  unfit: needsJoint,
  defaults: (ctx) => {
    const j = ctx.joints[0];
    return { joint: j.name, start: partWay(j, 0.35), end: partWay(j, 0.65), seconds: 1.5, times: 2 };
  },
  fields: (ctx, v) => {
    const j = ctx.joints.find((x) => x.name === v.joint);
    const range = j ? shownLimits(j) : { min: -Infinity, max: Infinity, step: 1, unit: "" };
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
};
