import { type Snippet, type Values, needsWheels, partWay, seconds } from "./types";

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
  lesson: {
    on: "arm",
    use: "Use it to give something else time: a part to stop swinging, a camera to take a sharp picture, or a person to step back.",
    how: [
      "Does nothing for as long as you asked. The next step begins after that.",
      "Keeps the motors on all the while, so the robot holds its position instead of going limp.",
    ],
    code: [["robot.wait(seconds)", "Use this in programs of your own too, and not Python's `time.sleep`. While a program sleeps it hears nothing from the robot, and in Gazebo it goes by the wrong clock."]],
    example: (ctx) => {
      const pause: [string, Values] = ["wait", { seconds: 1 }], [j] = ctx.joints;
      const turn = (part: number): [string, Values] => ["move_joint", { joint: j.name, to: partWay(j, part), seconds: 1.5 }], roll = (distance: number): [string, Values] => ["drive", { distance, seconds: 2 }];
      return j ? [turn(0.7), pause, turn(0.3)] : needsWheels(ctx) ? "This robot has nothing that moves." : [roll(0.3), pause, roll(-0.3)];
    },
    tasks: [{ ask: "Wait for three seconds.", solve: () => ({ seconds: 3 }), see: "Only the pause gets longer. The moves on either side of it stay as they were." }],
    trouble: [
      ["I want it to wait until something happens", "Steps here are decided beforehand, so they can only wait for a time. In your own copy of the program (`bash start.sh mine`) you can write a loop that checks for something."],
      ["In Gazebo the wait takes longer than it should", "It goes by the simulator's clock. On a busy computer that runs slower than a real one, and the wait with it."],
    ],
  },
};
