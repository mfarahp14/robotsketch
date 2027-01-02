// A lesson about one snippet, shown in place of the program: what it does, an example to watch and change, and the Python behind it.
import { $, button, h, notify, worded } from "../dom";
import { CALLS, type Example, addressOf, callsIn } from "../lesson";
import { python } from "../python";
import { callOf } from "../ros/export";
import { SNIPPETS, type Values } from "../snippets";
import { answersForm } from "./answers";
import type { App } from "./app";

/** Opens the lesson about a snippet. `id` is the link's own. */
export const lessonLink = (app: App, id: string, { id: snippet, title }: { id: string; title: string }, text = "How it works") =>
  h("a", { id, className: "how", href: addressOf(snippet), "aria-label": text === title ? `How ${title} works` : `${text}: ${title}`, onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); app.read(snippet); } }, text);

export function lessonPage(app: App, add: (snippet: string, values: Values) => void) {
  let drawn: Example | null = null, lit: number | null = null; // whose lesson this is, and the move that's lit up in it
  const shown = new Set<number>(); // the tasks of that example whose answer was asked for

  const changed = () => { app.moved(); app.render(); };

  function opening({ snippet: { title, lesson } }: Example) {
    return h("section", {}, h("div", { className: "row top" }, h("h2", { id: "lesson", className: "push", tabindex: -1 }, title), button("lesson-back", "Back", () => app.read(null))),
      h("p", {}, ...worded(lesson.use)),
      h("ol", { className: "how-list" }, ...lesson.how.map((x) => h("li", {}, ...worded(x)))));
  }

  function watching(example: Example) {
    const { snippet, step, ctx, why, session, moves, low, problems } = example, wrong = problems.flat();
    return h("section", { id: "watch" }, h("h3", {}, "Watch it"),
      why && h("p", { className: "soft", id: "borrowed" }, h("b", {}, "Your robot can't show this one."), ` ${why} So here's the ${session.robot.name.replaceAll("_", " ")} instead. Yours comes back when you leave this page.`),
      h("div", { className: "stack" },
        answersForm("try", step, ctx, (key, v) => { example.answer(key, v); changed(); }),
        ...wrong.map((p) => h("p", { className: "bad" }, p)),
        low.size > 0 && h("p", { className: "bad" }, "Part of the robot goes through the floor here. A real or simulated one would get stuck."),
        h("div", { className: "row" }, button("watch-it", "Watch it", () => app.play(), { className: "main", disabled: wrong.length > 0 }),
          !why && button("lesson-add", "Add to my program", () => { add(snippet.id, structuredClone(step.values)); app.read(null); notify("Added to your program."); }, { disabled: wrong.length > 0 })),
        moves.length > 0 && h("ol", { id: "moves", tabindex: 0, "aria-label": "What the robot does, move by move" }, ...moves.map((m) =>
          h("li", {}, h("span", {}, m.says), h("span", { className: "time" }, m.late && h("s", { "aria-label": `not ${m.asked} seconds` }, `${Number(m.asked.toFixed(1))} s`), ` ${m.seconds.toFixed(1)} s`)))),
        moves.some((m) => m.late) && h("p", { className: "soft" }, "The time you asked for is crossed out: the robot can't go that fast, so it takes longer.")));
  }

  function coding({ snippet: { lesson, python: { source } }, steps, step }: Example) {
    return h("section", {}, h("h3", {}, "The Python"),
      h("p", {}, "In your program, it's one line:"),
      python(steps.map(callOf).join("\n"), "The line in your program", { id: "call", "data-line": steps.indexOf(step) }),
      h("p", {}, ...worded("That line runs the function below. Every project you export has it, in `snippets.py`. The line that's running lights up while you watch.")),
      python(source, "The snippet's Python", { id: "source" }),
      h("dl", {}, ...lesson.code.flatMap(([piece, means]) => [h("dt", {}, h("code", {}, piece)), h("dd", {}, ...worded(means))])),
      h("p", {}, ...worded("`robot` is the part that talks to ROS for you. Here it's asked to:")),
      h("dl", {}, ...callsIn(source).flatMap((name) => {
        const { does, ros } = CALLS[name];
        return [h("dt", {}, h("code", {}, `robot.${name}`)), h("dd", {}, ...worded(does), ros && " In ROS, that's the job of the ", ros && h("a", { href: ros.url, target: "_blank", rel: "noopener" }, ros.name), ros && ".")];
      })));
  }

  function practising(example: Example) {
    return h("section", {}, h("h3", {}, "Your turn"), h("p", { className: "soft" }, "Change the blanks above and watch what happens. Stuck? Have it shown."),
      h("ol", { className: "tasks" }, ...example.tasks.map(({ ask, see, values }, i) => h("li", {}, h("p", {}, ...worded(ask)),
        shown.has(i) && h("p", { className: "see" }, ...worded(see)),
        button(`show-${i}`, shown.has(i) ? "Show me again" : "Show me", () => { shown.add(i); example.fill(values); app.play(); app.render(); })))));
  }

  const troubles = ({ snippet: { lesson } }: Example) => h("section", {}, h("h3", {}, "When it doesn't do what you want"),
    h("dl", {}, ...lesson.trouble.flatMap(([sign, answer]) => [h("dt", {}, ...worded(sign)), h("dd", {}, ...worded(answer))])));

  function onwards({ snippet }: Example) {
    const next = SNIPPETS[SNIPPETS.indexOf(snippet) + 1];
    return h("section", { className: "next" }, next ? button("lesson-next", `Next: ${next.title}`, () => app.read(next.id)) : button("lesson-next", "That was the last one. Back to the program", () => app.read(null)));
  }

  return {
    draw(example: Example) {
      if (example !== drawn) shown.clear();
      drawn = example;
      lit = null;
      return [opening(example), watching(example), coding(example), practising(example), troubles(example), onwards(example)];
    },
    /** Lights up the move being made, and the line of Python that makes it. */
    mark({ player, moves }: Example) {
      const now = player.now < player.total ? player.move : null;
      if (now === lit || !$("source")) return;
      lit = now;
      const { line, step } = now === null ? { line: null, step: null } : moves[now], list = $("moves");
      const light = (all: string, which: number | null) => document.querySelectorAll(all).forEach((el, i) => el.classList.toggle("now", i === which));
      light("#moves li", now);
      light("#source .line", line);
      light("#call .line", step);
      const el = now !== null && list?.children[now]; // keep it in sight, without moving the page
      if (el) list.scrollTop += Math.min(0, el.getBoundingClientRect().top - list.getBoundingClientRect().top) || Math.max(0, el.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom);
    },
  };
}
