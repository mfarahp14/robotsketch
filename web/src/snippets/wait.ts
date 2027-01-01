import { type Snippet, needsJoint, seconds } from "./types";

export const wait: Snippet = {
  id: "wait", title: "Wait", blurb: "Hold still for a while",
  unfit: needsJoint,
  defaults: () => ({ seconds: 1 }),
  fields: () => [seconds("Wait for")],
  plan: (v) => [{ targets: {}, seconds: v.seconds as number }],
  python: {
    name: "wait",
    source: `def wait(robot, seconds):
    """Hold still."""
    robot.move_to({}, seconds)
`,
    args: (v) => ({ seconds: v.seconds }),
  },
};
