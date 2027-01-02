import { type Snippet, type Values, needsWheels, partWay, seconds, withAnyJoint } from "./types";

export const wait: Snippet = {
  id: "wait", title: "Wait", blurb: "Hold still for a while",
  icon: { line: "M21 12.5a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 8v4.5l3 2", pen: [12, 3.5] },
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
  lesson: {
    on: "arm",
    use: "Use it to give something else time: a part to stop swinging, a camera to take a sharp picture, or a person to step back.",
    how: [
      "Does nothing for as long as you asked. The next step begins after that.",
      "Keeps the motors on all the while, so the robot holds its position instead of going limp.",
    ],
    code: [["robot.wait(seconds)", "Use this in programs of your own too, and not Python's `time.sleep`. While a program sleeps it hears nothing from the robot, and in Gazebo it goes by the wrong clock."]],
    example: (ctx) => {
      const pause: [string, Values] = ["wait", { seconds: 1 }], roll = (distance: number): [string, Values] => ["drive", { distance, seconds: 2 }];
      if (ctx.joints.length) return withAnyJoint(ctx, (j) => { const go = (part: number): [string, Values] => ["move_joint", { joint: j.name, to: partWay(j, part), seconds: 1.5 }]; return { steps: [go(0.7), pause, go(0.3)] }; });
      return needsWheels(ctx) ? "It has no joints with limits, and no wheels it can drive on." : [{ steps: [roll(0.3), pause, roll(-0.3)] }];
    },
    tasks: [{ ask: "Wait for three seconds.", solve: () => [{ seconds: 3 }], see: "Only the pause gets longer. The moves on either side of it stay as they were." }],
    trouble: [
      ["I want it to wait until something happens", "Steps here are decided beforehand, so they can only wait for a time. In a program of your own you can write a loop that checks where the joints are, with `robot.where()`. The last command on the Export tab gives you one to edit."],
      ["In Gazebo the wait takes longer than it should", "It goes by the simulator's clock. On a busy computer that runs slower than a real one, and the wait with it."],
    ],
  },
};
