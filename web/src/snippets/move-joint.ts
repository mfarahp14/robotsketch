import { restOf, toShown } from "../robot";
import { type Context, type Snippet, type Values, byName, needsJoint, partWay, rangeOf, seconds, tidyIn, withAnyJoint } from "./types";

/** As far to the other side of where the joint starts, if it can go there. */
function mirrored(v: Values, ctx: Context): number | null {
  const j = byName(ctx, v.joint)!, range = rangeOf(j), to = 2 * toShown(j, restOf(j)) - (v.to as number);
  return to < range.min || to > range.max ? null : tidyIn(range, to);
}

export const moveJoint: Snippet = {
  id: "move_joint", title: "Move a joint", blurb: "Move one joint to a position and stop there",
  icon: { line: "M3.5 20.5l4.7-6.3M12.7 12a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0zM10 9.3V4M15 4.5A9 9 0 0 1 19 13M15.6 11.3 19 13.4l2.3-3.3", pen: [10, 4] },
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
    code: [["{joint: to}", "The joint's name, and where it should go: degrees for a joint that turns, metres for one that slides. In a program of your own you can name several, and they move together: `robot.move_to({\"shoulder\": 30, \"elbow\": 45}, 2)`."]],
    example: (ctx) => [0.7, 0.3].flatMap((part) => withAnyJoint(ctx, (j) => ({ steps: [["move_joint", { joint: j.name, to: partWay(j, part), seconds: 1.5 }]] }))),
    tasks: [
      { ask: "Send it the other way.", solve: (v, ctx) => { const to = mirrored(v, ctx); return to === null ? [] : [{ to }]; }, see: "The same line of Python, with another number in it." },
      { ask: "Send it somewhere else.", solve: (v, ctx) => (mirrored(v, ctx) === null ? [0.3, 0.5].map((part) => ({ to: partWay(byName(ctx, v.joint)!, part) })) : []), see: "The same line of Python, with another number in it." },
      { ask: "Now do it with another joint.", solve: (v, ctx) => [0.7, 0.3].flatMap((part) => ctx.joints.filter((j) => j.name !== v.joint).slice(0, 8).map((j) => ({ joint: j.name, to: partWay(j, part) }))), see: "The snippet doesn't care which joint it gets. That's why it works on any robot." },
    ],
    trouble: [
      ["It won't go as far as I ask", "Every joint has limits, written in the robot's URDF. The message under the step says what they are."],
      ["It doesn't go where I expected", "The number is a position, not how far to go: 20 means the 20° mark, wherever the joint is now. Which side counts as plus was up to whoever made the robot, so you may need a minus."],
    ],
  },
};
