// A lesson about one snippet, shown in place of the program: what it does, an example to watch and change, and the Python behind it.
import { $, button, h, notify, still, worded } from "../dom";
import { icon } from "../icons";
import { CALLS, type Example, addressOf, callsIn } from "../lesson";
import { python } from "../python";
import { callOf } from "../ros/export";
import { SNIPPETS, type Snippet } from "../snippets";
import { answersForm } from "./answers";
import type { App } from "./app";
import { tagForm } from "./tag";

/** Opens a lesson here, and leaves opening one in a new window to the browser. */
const opens = (app: App, { id }: Snippet) => ({ href: addressOf(id), onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); app.read(id); } });
/** A link to the lesson about a snippet. `id` is the link's own. */
export const lessonLink = (app: App, id: string, snippet: Snippet, text = "How it works") =>
  h("a", { id, className: "how", "aria-label": text === snippet.title ? `How ${text} works` : `${text}: ${snippet.title}`, ...opens(app, snippet) }, text);

export function lessonPage(app: App) {
  let drawn: Example | null = null, lit: number | null = null; // whose lesson this is, and the move that's lit up in it

  /** All the lessons in a row, and where in it this one is. */
  const line = (open: Snippet) => h("nav", { className: "lessons", "aria-label": "Lessons" }, ...SNIPPETS.map((s) =>
    h("a", { id: `to-${s.id}`, title: s.title, "aria-label": s.title, ...(s === open && { "aria-current": "page" }), ...opens(app, s) }, icon(s.icon))));

  const opening = ({ snippet }: Example) => h("section", {},
    h("div", { className: "row" }, button("lesson-back", "Back to your program", () => app.close(), { className: "back" }, "left")),
    line(snippet),
    h("div", { className: "title" }, h("span", { className: "plate" }, icon(snippet.icon)), h("h2", { id: "lesson", tabindex: -1 }, snippet.title), h("p", { className: "lead" }, `${snippet.blurb}.`)),
    h("p", {}, ...worded(snippet.lesson.use)),
    h("ol", {}, ...snippet.lesson.how.map((x) => h("li", {}, ...worded(x)))));

  function trying(example: Example) {
    const { snippet, step, steps, ctx, why, session, low, lost, sight, problems, extra } = example, wrong = problems.flat();
    /** Does this unless an answer is wrong. The button stays where it is then, so that the keyboard doesn't lose its place. */
    const unlessWrong = (act: () => void) => () => { const [first] = example.problems.flat(); if (first) notify(first); else act(); }, off = { "aria-disabled": wrong.length > 0 };
    return h("section", { id: "watch" }, h("h3", {}, "Try it"),
      why && h("p", { className: "soft", id: "borrowed" }, h("b", {}, "Your robot can't show this one."), ` ${why} Here's the ${session.title.toLowerCase()} instead. Yours comes back when you leave this page.`),
      h("div", { className: "stack" },
        answersForm("try", step, ctx, low.size > 0, (key, v) => { example.answer(key, v); app.replan(); }),
        lost && h("p", { className: "bad", id: "lost" }, lost.says),
        sight && tagForm("try-tag", sight.tag, (tag) => app.moveTag(tag)),
        h("div", { className: "row" }, button("watch-it", "Watch it", unlessWrong(() => { app.play(); $("source").scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }); }), { className: "main", ...off }, "play"),
          !why && button("lesson-add", "Add to my program", unlessWrong(() => { app.close(); app.add(snippet.id, step.values, extra); notify("Added to your program."); }), off, "plus"))),
      h("p", { className: "gap" }, steps.length > 1 ? "In your program, it's the bright line here. The others are only there to set the scene." : "In your program, it's one line:"),
      python(steps.map(callOf).join("\n"), "The line in your program", "call", steps.indexOf(step)),
      h("p", {}, ...worded("It runs the function below, which comes with every project you export, in `snippets.py`. While you watch, the line that's running lights up.")),
      python(snippet.python.source, "The snippet's Python", "source"));
  }

  const reading = ({ snippet: { lesson, python: { source } } }: Example) => h("section", {}, h("h3", {}, "What the Python says"),
    h("dl", {}, ...lesson.code.flatMap(([piece, means]) => [h("dt", {}, h("code", {}, piece)), h("dd", {}, ...worded(means))])),
    h("p", {}, ...worded("`robot` is the part that talks to ROS for you. Here it's asked to:")),
    h("dl", {}, ...callsIn(source).flatMap((name) => {
      const { does, ros } = CALLS[name];
      return [h("dt", {}, h("code", {}, `robot.${name}`)), h("dd", {}, ...worded(does), ros && " In ROS, that's the job of the ", ros && h("a", { id: `ros-${name}`, href: ros.url, target: "_blank", rel: "noopener" }, ros.name), ros && ".")];
    })));

  function moving({ session: { doc: { speed } }, moves, why }: Example) {
    return h("section", {}, h("h3", {}, "Move by move"),
      moves.length ? h("ol", { id: "moves", tabindex: 0, "aria-label": "What the robot does, move by move" }, ...moves.map((m) =>
        h("li", {}, h("span", {}, m.says), h("span", { className: "time" }, m.late && h("s", { "aria-label": `not ${m.asked} seconds` }, `${m.asked.toFixed(1)} s`), ` ${m.seconds.toFixed(1)} s`)))) : h("p", { className: "soft" }, "First put right what's marked in red above."),
      moves.some((m) => m.late) && h("p", { className: "soft" }, `The time you asked for is crossed out. ${why ? "This robot is kept to" : "It's faster than the top speed on the Program tab allows, which is now"} ${Math.round(speed * 100)}% of what it can do.`));
  }

  function practising(example: Example) {
    return example.tasks.length > 0 && h("section", {}, h("h3", {}, "Your turn"), h("p", { className: "soft" }, "Change the blanks above and watch what happens. Stuck? Have it shown."),
      h("ol", { className: "tasks" }, ...example.tasks.map(({ ask, see, values }, i) => h("li", {}, h("p", {}, ...worded(ask)),
        button(`show-${i}`, example.told.has(i) ? "Again" : "Show me", () => { example.told.add(i); example.fill(values); app.replan(); app.play(); }, { "aria-label": `Show me: ${ask}` }, "eye"),
        example.told.has(i) && h("p", { className: "see" }, ...worded(see))))));
  }

  const troubles = ({ snippet: { lesson } }: Example) => h("section", {}, h("h3", {}, "When it doesn't do what you want"),
    h("dl", { className: "signs" }, ...lesson.trouble.flatMap(([sign, answer]) => [h("dt", {}, ...worded(sign)), h("dd", {}, ...worded(answer))])));

  function last({ snippet }: Example) {
    const next = SNIPPETS[SNIPPETS.indexOf(snippet) + 1];
    return h("section", { className: "next" }, next ? button("lesson-next", `Next: ${next.title}`, () => app.read(next.id)) : button("lesson-next", "That was the last one. Back to your program", () => app.close()));
  }

  return {
    draw(example: Example) {
      drawn = example;
      lit = null;
      return [opening(example), trying(example), reading(example), moving(example), practising(example), troubles(example), last(example)].filter((s) => s !== false);
    },
    /** Lights up the move being made, and the line of Python that makes it. */
    mark(example: Example) {
      const { now, moves } = example;
      if (now === lit || example !== drawn || !$("source")) return;
      lit = now;
      const { line, step } = now === null ? { line: null, step: null } : moves[now];
      for (const [all, which] of [["#moves li", now], ["#source .line", line], ["#call .line", step]] as const) document.querySelectorAll(all).forEach((el, i) => {
        el.classList.toggle("now", i === which);
        if (i !== which) return el.removeAttribute("aria-current");
        el.setAttribute("aria-current", "step");
        const box = el.closest("ol, pre")!, at = el.getBoundingClientRect(), { top, bottom } = box.getBoundingClientRect(); // keep it in sight within its box, without moving the page
        box.scrollTop += Math.min(0, at.top - top) || Math.max(0, at.bottom - bottom);
      });
    },
  };
}
