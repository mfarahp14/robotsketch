import type { Move } from "../motion";
import { tidyShown, fromShown, restOf, toShown } from "../robot";
import { type Context, NO_OTHER_POSE, type Poses, type Snippet, byName, elsewhere, partWay, rangeOf, seconds, tidyIn } from "./types";

/** The joint that looks most like a gripper: by its name, or else a last one that slides a few centimetres at most. */
const gripperOf = ({ joints }: Context) => joints.findLast((j) => /grip|jaw|finger|claw|thumb/i.test(`${j.name} ${j.child}`))
  ?? joints.slice(-1).find((j) => joints.length > 2 && j.type === "prismatic" && j.limit.upper - j.limit.lower < 0.12);

/** A pose halfway between where the robot starts and a saved one, under a name that isn't taken. */
function halfway({ joints, poses }: Context, there: string): { name: string; pose: Poses[string] } {
  let name = "halfway";
  for (let i = 2; Object.hasOwn(poses, name); i++) name = `halfway ${i}`;
  return { name, pose: Object.fromEntries(joints.map((j) => { const start = toShown(j, restOf(j)); return [j.name, tidyShown(j, fromShown(j, start + ((poses[there][j.name] ?? start) - start) / 2))]; })) };
}

export const pickAndPlace: Snippet = {
  id: "pick_and_place", title: "Pick up and put down", blurb: "Close a gripper at one pose and open it at another",
  icon: { line: "M12 2.5V7M8 16l-2-4V9.5A2.5 2.5 0 0 1 8.5 7h7A2.5 2.5 0 0 1 18 9.5V12l-2 4", pen: [12, 18] },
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
  holds: { joint: "joint", moves: 8, closes: 3, opens: 6 },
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
      ["{name: at for name, at in robot.pose(pose).items() if name != joint}", "All of the pose except the gripper: each joint's name and the position saved `at` it, unless it's the gripper's. Otherwise it would open or close on the way, to where it was when you saved the pose."],
      ["robot.move_to({joint: open}, seconds / 2)", "Opening and closing take half as long as travelling."],
      ["robot.move_to({joint: closed}, seconds / 2)", "It's at the thing now, so this is where it takes hold."],
    ],
    example: (ctx, chosen) => {
      const grip = gripperOf(ctx) ?? byName(ctx, chosen?.joint), names = Object.keys(ctx.poses), away = elsewhere(ctx), v = pickAndPlace.defaults(ctx);
      if (!grip) return "None of its joints looks like a gripper. If one is, choose it in a step of your own and open this page from there.";
      if (!away.length) return NO_OTHER_POSE;
      const jaws = { joint: grip.name, open: partWay(grip, 0.8), closed: partWay(grip, 0.2) };
      if (names.length > 2) return [{ steps: [["pick_and_place", { ...v, ...jaws }]] }];
      // With fewer than three poses it would go where it already is, so the one in between is made up.
      return away.map((pick) => { const { name, pose } = halfway(ctx, pick); return { steps: [["pick_and_place", { ...v, ...jaws, pick, over: name, place: names.find((n) => n !== pick) ?? name }]], poses: { [name]: pose } }; });
    },
    tasks: [
      { ask: "Close only halfway, as you would on something thick.", solve: (v, ctx) => [{ closed: tidyIn(rangeOf(byName(ctx, v.joint)), ((v.open as number) + (v.closed as number)) / 2) }], see: "The gripper stops halfway. That's where it would be holding on." },
      { ask: "Trade the open and closed positions. When would you need that?", solve: (v) => [{ open: v.closed, closed: v.open }], see: "On a gripper where a bigger number means closed. If yours opens when it should close, this is the cure." },
    ],
    trouble: [
      ["The program stops when the gripper closes on something", "It tried to close further than the thing allows. Set “Closed at” to just past where it touches: 1 cm further at most, or 1.7° for a gripper that turns."],
      ["It knocks things over on the way", "Save a pose higher up, and travel by way of that one."],
      ["There's no yellow block", "One appears here and in Gazebo when the gripper closes from two sides, level with the floor, and has a clear way in. The step on the Program tab says what stands in the way."],
      ["The block slips out in Gazebo", "The two sides should be flat against it. On a gripper that turns, choose a “Closed at” where they're level with each other."],
    ],
  },
};
