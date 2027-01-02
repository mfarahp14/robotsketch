// The form for a step's answers: the program tab has one for each step, and a lesson one for its example.
import { button, h, iconButton, numberBox, picker } from "../dom";
import { type Context, type Field, type Step, type Values, snippetById, wrongAnswers } from "../snippets";

/** A box for every answer the step needs, with what's wrong right below it, and then what's wrong with the step as a whole:
 *  `low` if the robot would go through the floor. The ids of its controls begin with `id`. */
export function answersForm(id: string, step: Step, ctx: Context, low: boolean, set: (key: string, v: Values[string]) => void): HTMLElement {
  const { snippet, values } = step, joints = ctx.joints.map((j) => j.name), poses = Object.keys(ctx.poses), found = wrongAnswers(step, ctx);
  const bad = (says: string) => h("p", { className: "bad" }, says);
  const field = (f: Field) => {
    const own = `${id}-${f.key}`, v = values[f.key], put = (x: Values[string]) => set(f.key, x), wrong = found.filter((p) => p.key === f.key).map((p) => bad(p.says));
    const below = wrong.length > 0 && h("div", { id: `${own}-wrong` }, ...wrong);
    if (f.kind === "poses") {
      const list = v as string[];
      return h("div", { className: "field wide", role: "group", "aria-label": f.label }, h("span", {}, f.label),
        h("div", { className: "row" }, ...list.map((p, i) => h("span", { className: "chip" },
          picker(`${own}-${i}`, poses, p, (x) => put(list.with(i, x)), `${f.label}: number ${i + 1}`),
          iconButton(`${own}-x-${i}`, "close", `Remove ${p}`, () => put(list.toSpliced(i, 1))))),
        button(`${own}-add`, "Add pose", () => put([...list, poses[0] ?? ""]), {}, "plus")), below);
    }
    const box = f.kind === "number" ? numberBox(own, v, f, put) : picker(own, f.kind === "joint" ? f.only ?? joints : poses, v as string, put);
    if (below) { box.setAttribute("aria-invalid", "true"); box.setAttribute("aria-describedby", below.id); }
    return h("div", { className: f.kind === "joint" ? "field wide" : "field" }, h("label", { for: own }, f.label, f.kind === "number" && f.unit && ` (${f.unit})`), box, below);
  };
  return h("div", { className: "answers" }, h("div", { className: "pair" }, ...snippetById(snippet).fields(ctx, values).map(field)),
    ...found.filter((p) => !p.key).map((p) => bad(p.says)), low && bad("Part of the robot goes through the floor in this step. A real or simulated one would get stuck."));
}
