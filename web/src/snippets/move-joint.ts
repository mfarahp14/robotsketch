import { type Snippet, byName, needsJoint, partWay, rangeOf, seconds } from "./types";

export const moveJoint: Snippet = {
  id: "move_joint", title: "Move a joint", blurb: "Move one joint to a position and stop there",
  unfit: needsJoint,
  defaults: (ctx) => ({ joint: ctx.joints[0].name, to: partWay(ctx.joints[0], 0.7), seconds: 1.5 }),
  fields: (ctx, v) => [{ key: "joint", label: "Joint", kind: "joint" }, { key: "to", label: "To", kind: "number", ...rangeOf(byName(ctx, v.joint)) }, seconds("Takes")],
  plan: (v) => [{ targets: { [v.joint as string]: v.to as number }, seconds: v.seconds as number }],
  python: {
    name: "move_joint",
    source: `def move_joint(robot, joint, to, seconds):
    """Move one joint to a position, in degrees or metres."""
    robot.move_to({joint: to}, seconds)
`,
    args: (v) => ({ joint: v.joint, to: v.to, seconds: v.seconds }),
  },
};
