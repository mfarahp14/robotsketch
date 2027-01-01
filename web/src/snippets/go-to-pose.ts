import { type Snippet, needsJoint, seconds } from "./types";

export const goToPose: Snippet = {
  id: "go_to_pose", title: "Go to a pose", blurb: "Move every joint to a pose you saved",
  unfit: needsJoint,
  defaults: (ctx) => ({ pose: Object.keys(ctx.poses)[0] ?? "", seconds: 2 }),
  fields: () => [{ key: "pose", label: "Pose", kind: "pose" }, seconds("Take")],
  plan: (v, ctx) => [{ targets: ctx.poses[v.pose as string], seconds: v.seconds as number }],
  python: {
    name: "go_to_pose",
    source: `def go_to_pose(robot, pose, seconds):
    """Move every joint to a pose saved in settings.yaml."""
    robot.move_to(robot.pose(pose), seconds)
`,
    args: (v) => ({ pose: v.pose, seconds: v.seconds }),
  },
};
