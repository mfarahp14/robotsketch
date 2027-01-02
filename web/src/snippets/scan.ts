import type { Move } from "../motion";
import { type Snippet, byName, partWay, rangeOf, seconds } from "./types";

export const scan: Snippet = {
  id: "scan", title: "Scan an area", blurb: "Sweep side to side in rows, as a camera looks around",
  icon: { line: "M4 4h16v5.3H4v5.3h16V20h-9", pen: [10.5, 20] },
  unfit: (ctx) => (ctx.joints.length > 1 ? null : "It needs two joints, one for along and one for down."),
  defaults: ({ joints: [a, b] }) => ({ along: a.name, left: partWay(a, 0.35), right: partWay(a, 0.65), down: b.name, top: partWay(b, 0.4), bottom: partWay(b, 0.6), rows: 3, seconds: 2 }),
  fields: (ctx, v) => {
    const along = rangeOf(byName(ctx, v.along)), down = rangeOf(byName(ctx, v.down));
    return [
      { key: "along", label: "Joint that goes side to side", kind: "joint" },
      { key: "left", label: "Between", kind: "number", ...along }, { key: "right", label: "And", kind: "number", ...along },
      { key: "down", label: "Joint that goes from row to row", kind: "joint", not: "along" },
      { key: "top", label: "First row", kind: "number", ...down }, { key: "bottom", label: "Last row", kind: "number", ...down },
      { key: "rows", label: "Rows", kind: "number", min: 2, max: 50, step: 1, unit: "", whole: true }, seconds("Each row takes"),
    ];
  },
  plan: (v) => {
    const n = (key: string) => v[key] as number, along = v.along as string, down = v.down as string;
    return Array.from({ length: n("rows") }, (_, row): Move[] => {
      const [from, to] = row % 2 ? [n("right"), n("left")] : [n("left"), n("right")];
      const height = n("top") + ((n("bottom") - n("top")) * row) / (n("rows") - 1);
      return [{ targets: { [along]: from, [down]: height }, seconds: n("seconds") / 2 }, { targets: { [along]: to }, seconds: n("seconds") }];
    }).flat();
  },
  python: {
    name: "scan",
    source: `def scan(robot, along, left, right, down, top, bottom, rows, seconds):
    """Sweep the joint \`along\` from side to side, moving the joint \`down\` a little between rows."""
    for row in range(rows):
        start, end = (right, left) if row % 2 else (left, right)
        height = top + (bottom - top) * row / (rows - 1)
        robot.move_to({along: start, down: height}, seconds / 2)
        robot.move_to({along: end}, seconds)
`,
    args: (v) => ({ along: v.along, left: v.left, right: v.right, down: v.down, top: v.top, bottom: v.bottom, rows: v.rows, seconds: v.seconds }),
  },
  lesson: {
    on: "pan_tilt",
    use: "Use it to look over a table or a wall with a camera, or to spray or clean one in rows.",
    how: [
      "Moves two joints to the start of the first row: one goes from side to side, the other from row to row.",
      "Sweeps along the row.",
      "Moves on to the next row and sweeps back the other way, so no time goes on returning.",
      "Stops at the end of the last row.",
    ],
    code: [
      ["for row in range(rows):", "A loop that counts the rows. Python starts at 0, so three rows are 0, 1 and 2."],
      ["start, end = (right, left) if row % 2 else (left, right)", "Where this row starts and where it ends. `row % 2` is what's left after dividing by 2: 0 for even rows, 1 for odd ones. Python reads 0 as no and 1 as yes, so every second row runs the other way."],
      ["height = top + (bottom - top) * row / (rows - 1)", "Spread the rows evenly: the first at `top`, the last at `bottom`, the others in between."],
      ["robot.move_to({along: start, down: height}, seconds / 2)", "Go to the start of the row. Both joints move for the first one. After that, only the one that goes from row to row has to."],
      ["robot.move_to({along: end}, seconds)", "Then along the row, with the other joint."],
    ],
    // Rows on both sides of where the second joint starts, or else on one side only. If that's in the floor, two joints further along.
    example: ({ joints }) => joints.slice(0, 6).flatMap((a, i) => joints.slice(i + 1, i + 2).flatMap((b) => [[0.4, 0.6], [0.5, 0.35], [0.5, 0.65]].map(([top, bottom]) =>
      ({ steps: [["scan", { along: a.name, left: partWay(a, 0.35), right: partWay(a, 0.65), down: b.name, top: partWay(b, top), bottom: partWay(b, bottom), rows: 3, seconds: 2 }]] })))),
    tasks: [
      { ask: "Look more closely: use six rows.", solve: () => [{ rows: 6 }], see: "The rows sit closer together, and still cover the same area." },
      { ask: "Begin with the last row.", solve: (v) => [{ top: v.bottom, bottom: v.top }], see: "The line that spreads the rows works in both directions." },
    ],
    trouble: [
      ["The rows are curved", "Each joint turns about its own centre, so what it sweeps is part of a circle. For a camera that's fine. A straight line takes several joints working together, which this snippet doesn't do."],
      ["There are gaps between the rows", "Use more rows, or bring the first and the last closer together."],
    ],
  },
};
