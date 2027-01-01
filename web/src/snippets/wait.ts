import { type Snippet, seconds } from "./types";

export const wait: Snippet = {
  id: "wait", title: "Wait", blurb: "Hold still for a while",
  unfit: () => null,
  defaults: () => ({ seconds: 1 }),
  fields: () => [seconds("Wait for")],
  plan: (v) => [{ targets: {}, seconds: v.seconds as number }],
  python: {
    name: "wait",
    source: `def wait(robot, seconds):
    """Hold still."""
    robot.wait(seconds)
`,
    args: (v) => ({ seconds: v.seconds }),
  },
};
