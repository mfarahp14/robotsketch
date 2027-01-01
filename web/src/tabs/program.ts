// The third tab: building a program out of snippets.
import { $, button, count, h, icon, iconButton, numberBox, picker } from "../dom";
import { type Field, SNIPPETS, type Step, type Values, answer, snippetById } from "../snippets";
import type { App } from "./app";

export function programTab(app: App) {
  const { session, change } = app;
  let added = false; // a step, just now

  function fieldView(step: Step, f: Field, set: (v: Values[string]) => void) {
    const id = `s${step.id}-${f.key}`, v = step.values[f.key];
    if (f.kind === "joint") return h("label", { className: "field wide" }, f.label, picker(id, session.ctx.joints.map((j) => j.name), v as string, set));
    if (f.kind === "pose") return h("label", { className: "field" }, f.label, picker(id, Object.keys(session.ctx.poses), v as string, set));
    if (f.kind === "number") return h("label", { className: "field" }, `${f.label}${f.unit ? ` (${f.unit})` : ""}`, numberBox(id, v, f, set));
    const list = v as string[];
    return h("div", { className: "field wide stack" }, h("span", { className: "soft" }, f.label),
      h("div", { className: "row" }, ...list.map((p, i) => h("span", { className: "chip" },
        picker(`${id}-${i}`, Object.keys(session.ctx.poses), p, (x) => set(list.with(i, x))),
        iconButton(`${id}-x-${i}`, "close", `Remove ${p}`, () => set(list.toSpliced(i, 1))))),
      button(`${id}-add`, "Add pose", () => set([...list, Object.keys(session.ctx.poses)[0] ?? ""]))));
  }

  function programSection(found: string[][]) {
    const edit = (i: number, key: string, v: Values[string]) => change((d) => answer(d.steps[i], key, v, session.ctx));
    const swap = (i: number, k: number) => change((d) => { [d.steps[i], d.steps[k]] = [d.steps[k], d.steps[i]]; });
    const unfit = SNIPPETS.filter((s) => s.unfit(session.ctx));
    const out = h("output", {}, `${Math.round(session.doc.speed * 100)}%`);
    const speed = h("input", {
      id: "speed", type: "range", min: 5, max: 100, step: 5, "aria-label": "Top speed, percent",
      oninput: (e: Event) => { out.textContent = `${(e.target as HTMLInputElement).value}%`; },
      onchange: (e: Event) => change((d) => { d.speed = Number((e.target as HTMLInputElement).value) / 100; }),
    });
    speed.value = String(Math.round(session.doc.speed * 100));
    return h("section", {}, h("h2", {}, "What should it do?"), h("p", { className: "soft" }, "Snippets run from top to bottom. Press play to watch."),
      h("div", { className: "stack" },
        !session.doc.steps.length && h("p", { className: "empty" }, "No steps yet. Add a snippet below and the robot will do it."),
        ...session.doc.steps.map((step, i) => {
          const s = snippetById(step.snippet);
          return h("div", { className: "step", id: `step-${i}` },
            h("div", { className: "row" }, h("h3", {}, `${i + 1}. ${s.title}`),
              iconButton(`step-up-${step.id}`, "up", `Move step ${i + 1} up`, () => swap(i, i - 1), { className: "quiet", disabled: i === 0 }),
              iconButton(`step-down-${step.id}`, "down", `Move step ${i + 1} down`, () => swap(i, i + 1), { className: "quiet", disabled: i === session.doc.steps.length - 1 }),
              iconButton(`step-x-${step.id}`, "close", `Remove step ${i + 1}`, () => change((d) => { d.steps.splice(i, 1); }), { className: "quiet" })),
            h("div", { className: "pair" }, ...s.fields(session.ctx, step.values).map((f) => fieldView(step, f, (v) => edit(i, f.key, v)))),
            ...found[i].map((p) => h("p", { className: "bad" }, p)),
            session.low.has(i) && h("p", { className: "bad" }, "Part of the robot goes through the floor in this step. A real or simulated one would get stuck."));
        }),
        h("h3", { className: "gap" }, "Add a snippet"),
        ...SNIPPETS.filter((s) => !s.unfit(session.ctx)).map((s) => h("button", {
          type: "button", id: `add-${s.id}`, className: "choice",
          onclick: () => change((d) => { d.steps.push({ id: Math.max(0, ...d.steps.map((x) => x.id)) + 1, snippet: s.id, values: s.defaults(session.ctx) }); added = true; }),
        }, h("b", {}, icon("plus"), s.title), h("span", {}, s.blurb))),
        unfit.length > 0 && h("details", {}, h("summary", {}, `${count(unfit.length, "snippet")} this robot can't use`),
          h("ul", {}, ...unfit.map((s) => h("li", {}, `${s.title}: ${s.unfit(session.ctx)}`)))),
        h("label", { className: "check" }, h("input", { id: "repeat", type: "checkbox", checked: session.doc.repeat, onchange: (e: Event) => change((d) => { d.repeat = (e.target as HTMLInputElement).checked; }) }), "Repeat until stopped"),
        h("label", { className: "slider" }, h("span", {}, "Top speed, as a share of each joint's limit"), out, speed),
        h("p", { className: "soft" }, "Moves that would go faster than this take longer instead."),
        session.wheels?.skids && h("p", { className: "soft" }, "This robot skids to turn, so a real one turns less far than it does here.")));
  }

  return {
    draw: (found: string[][]) => [programSection(found)],
    /** Brings a step that was just added into view, once it's on the page. */
    drawn() {
      if (added) $(`step-${session.doc.steps.length - 1}`)?.scrollIntoView({ block: "nearest", behavior: matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      added = false;
    },
    /** Marks the step being done. */
    mark(now: number | null) { document.querySelectorAll("#panel .step[id^=step-]").forEach((el, i) => el.classList.toggle("now", i === now)); },
  };
}
