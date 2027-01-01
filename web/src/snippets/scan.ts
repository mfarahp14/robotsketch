import type { Move } from "../motion";
import { type Snippet, byName, partWay, rangeOf, seconds } from "./types";

export const scan: Snippet = {
  id: "scan", title: "Scan an area", blurb: "Sweep side to side in rows, as a camera looks around",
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
};
