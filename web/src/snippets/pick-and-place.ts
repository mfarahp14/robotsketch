import type { Move } from "../motion";
import { type Snippet, byName, partWay, rangeOf, seconds } from "./types";

export const pickAndPlace: Snippet = {
  id: "pick_and_place", title: "Pick up and put down", blurb: "Close a gripper at one pose and open it at another",
  unfit: (ctx) => (ctx.joints.length > 1 ? null : "It needs a gripper, and another joint to carry it."),
  defaults: (ctx) => {
    const grip = ctx.joints.findLast((j) => /grip|jaw|finger|claw|thumb/i.test(`${j.name} ${j.child}`)) ?? ctx.joints.at(-1)!, poses = Object.keys(ctx.poses), home = poses[0] ?? "";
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
};
