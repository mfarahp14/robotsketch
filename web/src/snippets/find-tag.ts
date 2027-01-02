import type { Move } from "../motion";
import { fromShown, toShown } from "../robot";
import { type Context, type Snippet, byName, rangeOf, seconds } from "./types";

const see = (ctx: Context) => { if (typeof ctx.sight === "string") throw new Error(ctx.sight); return ctx.sight; };

export const findTag: Snippet = {
  id: "find_tag", title: "Find the tag", blurb: "Look around until the camera sees a printed tag, then face it",
  icon: { line: "M9 4H4v5M15 4h5v5M20 15v5h-5M9 20H4v-5M8.500 8.500h7v7h-7z", pen: [12, 12] },
  unfit: ({ sight }) => (typeof sight === "string" ? sight : null),
  defaults: (ctx) => { const s = see(ctx); return { joint: s.around!.name, ...s.round, seconds: 1 }; },
  fields: (ctx, v) => {
    const range = rangeOf(byName(ctx, v.joint));
    return [
      { key: "joint", label: "Joint that looks around", kind: "joint", only: see(ctx).turners.map((j) => j.name) },
      { key: "start", label: "From", kind: "number", ...range }, { key: "end", label: "To", kind: "number", ...range },
      { key: "stops", label: "Times it stops to look", kind: "number", min: 2, max: 50, step: 1, unit: "", whole: true }, seconds("Each move takes"),
    ];
  },
  plan: (v, ctx, now) => {
    const sight = see(ctx), n = (key: string) => v[key] as number, j = byName(ctx, v.joint)!, moves: Move[] = [];
    for (let stop = 0; stop < n("stops"); stop++) {
      const to = n("start") + ((n("end") - n("start")) * stop) / (n("stops") - 1), at = { ...now.positions, [j.name]: fromShown(j, to) };
      moves.push({ targets: { [j.name]: to }, seconds: n("seconds") });
      if (!sight.sees(at, now.place)) continue;
      const facing = sight.facing(at, now.place);
      return [...moves, { targets: Object.fromEntries(sight.turners.map((t) => [t.name, toShown(t, facing[t.name])])), seconds: n("seconds"), by: "face_tag" }];
    }
    return [...moves.slice(0, -1), { ...moves.at(-1)!, ends: "It doesn't see the tag from any of its stops, so the program ends here. Move the tag, or first go to a pose where the camera looks out level." }];
  },
  python: {
    name: "find_tag",
    source: `def find_tag(robot, joint, start, end, stops, seconds):
    """Look around with one joint until the camera sees the tag, then turn to face it."""
    for stop in range(stops):
        robot.move_to({joint: start + (end - start) * stop / (stops - 1)}, seconds)
        if robot.sees_tag():
            robot.face_tag(seconds)
            return
    raise RuntimeError("The camera didn't see the tag from any of its stops.")
`,
    args: (v) => ({ joint: v.joint, start: v.start, end: v.end, stops: v.stops, seconds: v.seconds }),
  },
  seeks: true,
  lesson: {
    on: "pan_tilt",
    use: "Use it to have the robot react to what's around it. Every other snippet makes the same moves each time. This one depends on what the camera sees, and nobody tells the program where the tag is.",
    how: [
      "Turns to the first place and holds still, so that the picture isn't blurred.",
      "Looks for the tag in the picture.",
      "If it isn't there, turns on to the next place and looks again.",
      "As soon as it's there, works out where the tag is and turns to look straight at it. It doesn't visit the places that are left.",
    ],
    code: [
      ["for stop in range(stops):", "A loop that counts the stops, beginning with 0."],
      ["robot.move_to({joint: start + (end - start) * stop / (stops - 1)}, seconds)", "Spreads the stops evenly from `start` to `end`, and goes to this one."],
      ["if robot.sees_tag():", "This is where the program reacts. The two lines below it only run if the tag is in the picture."],
      ["robot.face_tag(seconds)", "Turns the camera until the tag is in the middle of its picture."],
      ["return", "Done: leaves the function, and so the loop too, whatever stops are left."],
      ["raise RuntimeError(\"The camera didn't see the tag from any of its stops.\")", "Python only gets here if no stop saw the tag. `raise` ends the program and says why, since steps after this one may count on the tag."],
    ],
    tasks: [
      { ask: "Look around the other way: swap the two ends.", solve: (v) => [{ start: v.end, end: v.start }], see: "It comes to the tag from the other side, after a different number of stops. Where it ends up looking is the same." },
      { ask: "Stop twice as often.", solve: (v) => [{ stops: Math.min(50, (v.stops as number) * 2) }], see: "Smaller turns, and more looking. It can't miss the tag in between two stops, but it takes longer to get there." },
    ],
    trouble: [
      ["It goes right past the tag", "The whole tag has to be in the picture at one of the stops. Stop more often, or bring the tag closer: beyond about 3.5 metres it's too small in the picture."],
      ["It never looks at the right height", "Only one joint looks around. Before this step, go to a pose in which the camera looks level."],
      ["It works here but not with a camera of your own", "Print the tag at full size, with its white rim, and stick it to something flat. Blurred pictures, glare and a fold in the paper all hide it."],
    ],
  },
};
