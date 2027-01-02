import type { Move } from "../motion";
import { type Context, NOWHERE, type Snippet, byName, elsewhere, partWay, rangeOf, seconds, tidyIn } from "./types";

/** The joint that looks most like a gripper, by name. */
const gripperOf = (ctx: Context) => ctx.joints.findLast((j) => /grip|jaw|finger|claw|thumb/i.test(`${j.name} ${j.child}`));

export const pickAndPlace: Snippet = {
  id: "pick_and_place", title: "Pick up and put down", blurb: "Close a gripper at one pose and open it at another",
  unfit: (ctx) => (ctx.joints.length > 1 ? null : "It needs a gripper, and another joint to carry it."),
  defaults: (ctx) => {
    const grip = gripperOf(ctx) ?? ctx.joints.at(-1)!, poses = Object.keys(ctx.poses), home = poses[0] ?? "";
    return { joint: grip.name, open: partWay(grip, 0.8), closed: partWay(grip, 0.2), pick: poses[1] ?? home, over: home, place: poses[2] ?? poses[1] ?? home, seconds: 2 };
  },
  fields: (ctx, v) => {
    const range = rangeOf(byName(ctx, v.joint));
    return [
      { key: "joint", label: "Gripper", kind: "joint" },
      { key: "open", label: "Open at", kind: "number", ...range }, { key: "closed", label: "Closed at", kind: "number", ...range },
      { key: "pick", label: "Pick up at", kind: "pose" }, { key: "place", label: "Put down at", kind: "pose" },
      { key: "over", label: "Travel by way of", kind: "pose" }, seconds("Each move takes"),
    ];
  },
  plan: (v, ctx) => {
    const joint = v.joint as string, each = v.seconds as number;
    const go = (key: string): Move => { const { [joint]: _, ...targets } = ctx.poses[v[key] as string]; return { targets, seconds: each }; };
    const grip = (key: string): Move => ({ targets: { [joint]: v[key] as number }, seconds: each / 2 });
    return [grip("open"), go("over"), go("pick"), grip("closed"), go("over"), go("place"), grip("open"), go("over")];
  },
  python: {
    name: "pick_and_place",
    source: `def pick_and_place(robot, joint, open, closed, pick, over, place, seconds):
    """Close the gripper \`joint\` at one saved pose and open it at another, travelling by way of \`over\`."""
    def go(pose):
        # The pose's own gripper position is left out, so travelling doesn't let go.
        robot.move_to({name: at for name, at in robot.pose(pose).items() if name != joint}, seconds)

    robot.move_to({joint: open}, seconds / 2)
    go(over)
    go(pick)
    robot.move_to({joint: closed}, seconds / 2)
    go(over)
    go(place)
    robot.move_to({joint: open}, seconds / 2)
    go(over)
`,
    args: (v) => ({ joint: v.joint, open: v.open, closed: v.closed, pick: v.pick, over: v.over, place: v.place, seconds: v.seconds }),
  },
  lesson: {
    on: "slide_gripper",
    poses: { between: { slide: 0.2 }, tray: { slide: 0.03 }, box: { slide: 0.42 } },
    use: "Use it to carry something from one place to another. Save a pose for each place first, and one in between that's clear of everything.",
    how: [
      "Opens the gripper.",
      "Travels by way of the pose in between to the thing you want, and closes on it.",
      "Goes back through the pose in between, and on to where you want it.",
      "Opens the gripper to let go, and moves clear again.",
    ],
    code: [
      ["def go(pose):", "A small helper, because the robot travels five times and it's the same each time."],
      ["if name != joint", "Leaves the gripper out of the pose. Otherwise it would open or close on the way, to where it was when you saved the pose."],
      ["robot.move_to({joint: open}, seconds / 2)", "Opening and closing take half as long as travelling."],
      ["robot.move_to({joint: closed}, seconds / 2)", "It's at the thing now, so this is where it takes hold."],
    ],
    example: (ctx) => {
      const v = pickAndPlace.defaults(ctx);
      if (!gripperOf(ctx)) return "None of its joints is named like a gripper.";
      return elsewhere(ctx) ? [["pick_and_place", v.pick === v.place ? { ...v, place: v.over } : v]] : NOWHERE; // not where it came from, so you can see it being carried
    },
    tasks: [
      { ask: "Close only halfway, as you would on something thick.", solve: (v, ctx) => ({ closed: tidyIn(rangeOf(byName(ctx, v.joint)), ((v.open as number) + (v.closed as number)) / 2) }), see: "The gripper stops halfway. That's where it would be holding on." },
      { ask: "Trade the open and closed positions. When would you need that?", solve: (v) => ({ open: v.closed, closed: v.open }), see: "On a gripper where a bigger number means closed. If yours opens when it should close, this is the cure." },
    ],
    trouble: [
      ["It knocks things over on the way", "Save a pose higher up, and travel by way of that one."],
      ["It closes on nothing in Gazebo", "There's nothing in there to pick up yet. You can still see whether it reaches every pose."],
    ],
  },
};
