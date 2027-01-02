// The third tab: building a program out of snippets.
import { $, count, h, iconButton, still } from "../dom";
import { icon } from "../icons";
import { SNIPPETS, type Values, answer, snippetById } from "../snippets";
import { answersForm } from "./answers";
import type { App } from "./app";
import { lessonLink } from "./lesson";
import { tagForm } from "./tag";

export function programTab(app: App) {
  const { session, change } = app;
  let had: number[] | null = null; // the steps that were here at the last drawing

  function programSection() {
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
      h("div", { className: "rail" },
        ...session.doc.steps.map((step, i) => {
          const s = snippetById(step.snippet);
          return h("div", { className: "step", id: `step-${i}` }, h("span", { className: "node" }, icon(s.icon)),
            h("div", { className: "row" }, h("h3", {}, `${i + 1}. ${s.title}`),
              iconButton(`step-up-${step.id}`, "up", `Move step ${i + 1} up`, () => swap(i, i - 1), { className: "quiet", disabled: i === 0 }),
              iconButton(`step-down-${step.id}`, "down", `Move step ${i + 1} down`, () => swap(i, i + 1), { className: "quiet", disabled: i === session.doc.steps.length - 1 }),
              iconButton(`step-x-${step.id}`, "close", `Remove step ${i + 1}`, () => change((d) => { d.steps.splice(i, 1); }), { className: "quiet" })),
            answersForm(`s${step.id}`, step, session.ctx, session.low.has(i), (key, v) => edit(i, key, v)),
            s.holds && typeof session.block === "string" && h("p", { className: "soft" }, `There's no block to pick up. ${session.block}`),
            session.lost?.step === i && h("p", { className: "bad", id: "lost" }, session.lost.says),
            s.seeks && session.sight && tagForm(`s${step.id}-tag`, session.sight.tag, (tag) => app.moveTag(tag)),
            lessonLink(app, `how-step-${step.id}`, s));
        }),
        h("div", { className: "end" }, h("span", { className: "node" }, icon("plus")), h("h3", {}, "Add a snippet"),
          !session.doc.steps.length && h("p", { className: "empty" }, "No steps yet. Choose what the robot should do first."))),
      h("div", { className: "offers" }, ...SNIPPETS.filter((s) => !s.unfit(session.ctx)).map((s) => h("div", { className: "offer" },
        h("button", { type: "button", id: `add-${s.id}`, title: `Add ${s.title}`, onclick: () => app.add(s.id, s.defaults(session.ctx)) }, icon(s.icon), h("b", {}, s.title), h("span", {}, s.blurb)),
        lessonLink(app, `how-${s.id}`, s)))),
      h("div", { className: "stack" },
        unfit.length > 0 && h("details", {}, h("summary", {}, `${count(unfit.length, "snippet")} this robot can't use`),
          h("ul", {}, ...unfit.map((s) => h("li", {}, lessonLink(app, `how-${s.id}`, s, s.title), `: ${s.unfit(session.ctx)}`)))),
        h("label", { className: "check" }, h("input", { id: "repeat", type: "checkbox", checked: session.doc.repeat, onchange: (e: Event) => change((d) => { d.repeat = (e.target as HTMLInputElement).checked; }) }), "Repeat until stopped"), session.onceOnly && h("p", { className: "soft", id: "once-only" }, session.onceOnly),
        h("label", { className: "slider" }, h("span", {}, "Top speed, as a share of each joint's limit"), out, speed),
        h("p", { className: "soft" }, "Moves that would go faster than this take longer instead."),
        session.wheels?.skids && h("p", { className: "soft" }, "This robot skids to turn, so a real one turns less far than it does here.")));
  }

  return {
    draw: () => [programSection()],
    /** Brings a step that's new into view, once it's on the page. */
    drawn() {
      const ids = session.doc.steps.map((s) => s.id), fresh = had ? ids.filter((id) => !had!.includes(id)) : [];
      if (fresh.length === 1) $(`step-${ids.indexOf(fresh[0])}`).scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
      had = ids;
    },
    /** Marks the step being done, and the ones that are over. */
    mark(now: number | null) { document.querySelectorAll("#panel .step").forEach((el, i) => { el.classList.toggle("now", i === now); el.classList.toggle("done", now !== null && i < now); }); },
  };
}
