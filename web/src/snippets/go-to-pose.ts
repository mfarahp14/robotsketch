import { NO_OTHER_POSE, type Snippet, elsewhere, needsJoint, seconds, tooFast } from "./types";

export const goToPose: Snippet = {
  id: "go_to_pose", title: "Go to a pose", blurb: "Move every joint to a pose you saved",
  icon: { line: "M4 20.5C5 13 9.5 8.2 18 6.3", pen: [18.2, 6.2] },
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
  lesson: {
    on: "arm",
    use: "Use it to start from a position you know, to point the robot at something you lined up on the Poses tab, or to park it at the end.",
    how: [
      "Looks the pose up by its name. A pose is a list of joints, each with the position you saved for it.",
      "Starts every joint at the same moment. They arrive together too: the ones with less far to go move slower.",
      "Waits until they're all there. Only then does the next step begin.",
    ],
    code: [["robot.move_to(robot.pose(pose), seconds)", "One line does it all: look the pose up, then send every joint in it on its way."]],
    example: (ctx) => { const there = elsewhere(ctx); return there.length ? there.map((pose) => ({ steps: [["go_to_pose", { pose, seconds: 2 }]] })) : NO_OTHER_POSE; },
    tasks: [
      { ask: "Take twice as long over it.", solve: (v) => [{ seconds: (v.seconds as number) * 2 }], see: "The joints still start and stop together. They all just go slower." },
      { ask: "Ask for the whole move in 0.1 seconds. Does the robot manage it?", solve: () => [{ seconds: 0.1 }], see: tooFast },
    ],
    trouble: [
      ["Nothing moves", "It's already in that pose. A robot starts out in `home`, so send it somewhere else first."],
      ["It bumps into something on the way", "Each joint goes straight to its new position, and nothing here looks out for obstacles. Save a pose that's clear of them, and go there first."],
      ["I changed a pose, but the exported robot still uses the old one", "Poses are saved into the project when you export it. Export again, or change the pose in `config/settings.yaml`."],
    ],
  },
};
