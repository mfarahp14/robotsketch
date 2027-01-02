// The form for a step's answers: the program tab has one for each step, and a lesson one for its example.
import { button, h, iconButton, numberBox, picker } from "../dom";
import { type Context, type Field, type Step, type Values, snippetById } from "../snippets";

/** A box for every answer the step needs. The ids of its controls begin with `id`. */
export function answersForm(id: string, { snippet, values }: Step, ctx: Context, set: (key: string, v: Values[string]) => void) {
  const joints = ctx.joints.map((j) => j.name), poses = Object.keys(ctx.poses);
  const field = (f: Field) => {
    const own = `${id}-${f.key}`, v = values[f.key], put = (x: Values[string]) => set(f.key, x);
    if (f.kind === "joint") return h("label", { className: "field wide" }, f.label, picker(own, joints, v as string, put));
    if (f.kind === "pose") return h("label", { className: "field" }, f.label, picker(own, poses, v as string, put));
    if (f.kind === "number") return h("label", { className: "field" }, `${f.label}${f.unit ? ` (${f.unit})` : ""}`, numberBox(own, v, f, put));
    const list = v as string[];
    return h("div", { className: "field wide stack" }, h("span", { className: "soft" }, f.label),
      h("div", { className: "row" }, ...list.map((p, i) => h("span", { className: "chip" },
        picker(`${own}-${i}`, poses, p, (x) => put(list.with(i, x))),
        iconButton(`${own}-x-${i}`, "close", `Remove ${p}`, () => put(list.toSpliced(i, 1))))),
      button(`${own}-add`, "Add pose", () => put([...list, poses[0] ?? ""]))));
  };
  return h("div", { className: "pair" }, ...snippetById(snippet).fields(ctx, values).map(field));
}
