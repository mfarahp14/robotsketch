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
  lesson: {
    on: "arm",
    use: "Use it when one joint has a job of its own, such as opening a gripper or tilting a camera.",
    how: [
      "Checks that the robot has this joint and that it can go that far. If not, the program stops and says why.",
      "Moves that joint and leaves the others where they are.",
      "Waits until it's there.",
    ],
    code: [["{joint: to}", "The joint's name, and where it should go: degrees for a joint that turns, metres for one that slides. Name several joints here and they move together."]],
    tasks: [
      { ask: "Send it the other way.", solve: (v, ctx) => ({ to: partWay(byName(ctx, v.joint)!, 0.3) }), see: "The same line of Python, with another number in it." },
      { ask: "Now do it with another joint.", solve: (v, ctx) => { const j = ctx.joints.find((x) => x.name !== v.joint); return j ? { joint: j.name, to: partWay(j, 0.7) } : null; }, see: "The snippet doesn't care which joint it gets. That's why it works on any robot." },
    ],
    trouble: [
      ["It won't go as far as I ask", "Every joint has limits, written in the robot's URDF. The message under the step says what they are."],
      ["It goes the wrong way", "Which way counts as up is the choice of whoever made the robot. Try the same number with a minus."],
    ],
  },
};
