import "./style.css";
import { $, attempt, button, count, h, notify } from "./dom";
import { dropped, picked } from "./files";
import { icon } from "./icons";
import { Example, addressOf, lessonAt } from "./lesson";
import { Player } from "./player";
import { Session, type Store } from "./session";
import { snippetById } from "./snippets";
import { type Act, Stage } from "./stage";
import type { App } from "./tabs/app";
import { exportTab } from "./tabs/export";
import { lessonPage } from "./tabs/lesson";
import { posesTab } from "./tabs/poses";
import { programTab } from "./tabs/program";
import { robotTab } from "./tabs/robot";
import type { Eye, Viewer } from "./viewer";

// Puts the page together: one tab at a time beside the robot, which plays. The session owns what's open, the player
// owns playing it, and each tab draws its own panel. A lesson takes the place of both until it's closed.

function browserStore(): Store | null { try { return localStorage; } catch { return null; } }

const session = new Session(browserStore()), player = new Player(session);
/** The stages of making a robot, in order. One shows at a time. */
const TABS = [["robot", "Robot"], ["poses", "Poses"], ["program", "Program"], ["export", "Export"]] as const;
let tab: (typeof TABS)[number][0] = "robot";
/** The example of the lesson being read. While there is one, it's on the stage instead of the person's own work. */
let example: Example | null = null;

function own(): Act {
  const { steps } = session.doc, { step } = player;
  return { session, player, program: session, steps: steps.length, doing: step === null ? count(steps.length, "step") : `${step + 1}. ${snippetById(steps[step].snippet).title}` };
}
/** An example says every move as it makes it. */
const shown = (e: Example): Act => ({ session: e.session, player: e.player, program: e, steps: e.steps.length, doing: e.now === null ? `Example: ${e.snippet.title}` : e.moves[e.now].says });
const stage = new Stage(() => (example ? shown(example) : own()), () => app.moved());

const app: App = {
  session, player, viewer: stage.viewer, render,
  follow(change) {
    if (!change) return;
    player.follow(change.robot === "new");
    if (change.robot !== "same") {
      robots.unpoint();
      example = example && example.follow(change.robot === "new"); // it may play on the robot that changed
      if (before && change.robot === "new") before.eye = undefined; // that was a look at another robot
    }
    stage.follow(example?.why ? "same" : change.robot);
    if (change.resized && change.robot !== "new" && !example) app.viewer?.fit();
    if (change.note) notify(change.note);
    render();
  },
  change: (edit) => app.follow(session.change(edit)),
  add(snippet, values, poses) { app.follow(session.add(snippet, values, poses)); },
  moved() {
    stage.pose();
    if (example) return lesson.mark(example);
    poses.moved();
    const { strayed, now, total, step } = player, { steps } = session.doc;
    for (const t of [program, exporting]) t.mark(strayed || !now || !total ? null : now < total ? step : steps.length); // at the end they're all done
  },
  replan() {
    stage.follow();
    lesson.mark(example!);
    render();
  },
  moveTag(tag) {
    if (!example) return app.change((d) => { d.tag = tag; });
    example.moveTag(tag);
    app.replan();
  },
  play() {
    (example?.player ?? player).seek(0);
    stage.play();
  },
  read(id) {
    if (example?.snippet.id === id) return;
    if (!example) before = { spot: tab === "program" ? spot() : null, eye: app.viewer?.eye };
    tab = "program";
    put(new Example(snippetById(id), session));
    next = top("lesson");
    address(addressOf(id));
  },
  close() {
    if (!example) return;
    const { spot, eye } = before!, { id } = example.snippet;
    put(null, eye);
    next = spot ?? { ...top(`how-${id}`), reveal: true };
    address("");
  },
  toTop() { if (!example && tab === "robot") next = top(spot().focus); },
};

// ---------- lessons ----------

/** Where the person was when they opened a lesson, to go back to. */
let before: { spot: Spot | null; eye: Eye | undefined } | null = null;
/** Puts a lesson's example on the stage, or with null the person's own work again, seen as it was. */
function put(next: Example | null, eye?: Eye): void {
  player.stop();
  example = next;
  robots.unpoint();
  app.viewer?.highlight([]);
  document.body.classList.toggle("reading", !!example);
  stage.follow("same", eye);
  render();
}
/** Keeps the open lesson in the page's address, for links and for the browser's Back button. Closing it goes back to before the
 *  first one, so that Back doesn't open it again. Some embedded pages don't allow any of this. */
function address(hash: string): void {
  const read = history.state?.lessons ?? 0; // how many were opened since, one after another
  if (location.hash === hash) return;
  try {
    if (hash) history.pushState({ lessons: read + 1 }, "", hash);
    else if (read) history.go(-read);
    else history.replaceState(null, "", location.pathname + location.search);
  } catch { /* the lesson opens all the same */ }
}
const byAddress = () => { const id = lessonAt(location.hash); if (id) app.read(id); else app.close(); };

// ---------- the panel ----------

/** Where someone is in the panel: how far down, which lists are open, and the control that has the focus. On a phone the page itself scrolls. */
interface Spot { down: number; page: number | null; open: (string | null)[]; focus: string; /** Scrolls to that control if it's out of sight. */ reveal?: boolean }
const spot = (): Spot => ({ down: $("panel").scrollTop, page: scrollY, open: [...document.querySelectorAll("#panel details[open] > summary")].map((s) => s.textContent), focus: document.activeElement?.id ?? "" });
const top = (focus: string): Spot => ({ down: 0, page: null, open: [], focus });
/** The controls of the panel in order, apart from boxes to type in: getting the focus by surprise would open a phone's keyboard. */
const controls = () => [...document.querySelectorAll<HTMLElement>("#panel :is(button, select, summary, a)[id]")].map((el) => el.id);
/** The control with the focus, or its nearest neighbour if it's gone or can't be used any more, as when a step was removed. */
function nearest(focus: string, were: string[]): string {
  const at = were.indexOf(focus), usable = (id: string) => { const el = $(id); return !!el && !el.matches(":disabled"); };
  return at < 0 || usable(focus) ? focus : [...were.slice(at), ...were.slice(0, at).reverse()].find(usable) ?? focus;
}
/** Where the next drawing puts them, if they're not to stay where they are. */
let next: Spot | null = null;

// Redrawing replaces the panel's elements. Wait until a click in progress has landed, or
// leaving a number box by pressing a button would remove that button before it's released.
let pointerDown = false, queued = false;
const robots = robotTab(app), poses = posesTab(app), program = programTab(app), exporting = exportTab(app), lesson = lessonPage(app);

function open(to: typeof tab): void {
  app.close();
  tab = to;
  app.viewer?.highlight([]);
  robots.unpoint();
  next = top(spot().focus);
  render();
}
function drawTabs(found: string[][]): void {
  const wrong = {
    robot: session.findings.filter((f) => f.level === "breaks").length + Number(session.missing.length > 0), poses: 0,
    program: found.filter((p) => p.length).length, export: 0,
  };
  $("tabs").replaceChildren(...TABS.map(([id, name], i) => h("button", {
    type: "button", role: "tab", id: `tab-${id}`, "aria-selected": tab === id, "aria-controls": "panel", tabindex: tab === id ? 0 : -1,
    onclick: () => open(id),
    onkeydown: (e: KeyboardEvent) => {
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: TABS.length - 1 }[e.key];
      if (to === undefined || !TABS[to]) return;
      e.preventDefault();
      open(TABS[to][0]);
      $(`tab-${TABS[to][0]}`).focus();
    },
  }, name, wrong[id] > 0 && h("span", { className: "count", title: "Needs attention" }, String(wrong[id]), h("span", { className: "unseen" }, " to fix")))));
  $("panel").setAttribute("aria-labelledby", `tab-${tab}`);
}
function nextButton() {
  if (robots.browsing && tab === "robot") return null;
  const to = TABS[TABS.findIndex(([id]) => id === tab) + 1];
  return to ? h("section", { className: "next" }, button("next", `Next: ${to[1]}`, () => open(to[0]))) : null;
}

addEventListener("pointerdown", () => { pointerDown = true; }, true);
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { pointerDown = false; if (queued) setTimeout(draw); }, true);
function render(): void {
  if (queued) return;
  queued = true;
  if (!pointerDown) setTimeout(draw);
}
function draw(): void {
  if (!queued || pointerDown) return;
  queued = false;
  const { down, page, open, focus: last, reveal } = next ?? spot(), elsewhere = !!next, were = controls(), typed = $<HTMLInputElement>("pose-name")?.value ?? "", found = session.problems;
  next = null;
  document.title = `${example?.snippet.title ?? session.title} · Robotsketch`;
  $("loading").replaceChildren(...robots.progress());
  const sections = example ? lesson.draw(example) : [...{ robot: robots.draw, poses: poses.draw, program: program.draw, export: () => exporting.draw(found) }[tab](), nextButton()];
  drawTabs(found);
  $("panel").replaceChildren(...sections.filter((s) => s !== null));
  $("panel").classList.toggle("fresh", elsewhere);
  for (const s of document.querySelectorAll("#panel summary")) if (open.includes(s.textContent)) (s.parentElement as HTMLDetailsElement).open = true;
  $("panel").scrollTop = down;
  if (page !== null) scrollTo(0, page);
  else scrollBy(0, Math.min(0, $("panel").getBoundingClientRect().top - $("tabs").getBoundingClientRect().bottom)); // to the panel's top, under the 3D view and the tabs
  if ($("pose-name")) $<HTMLInputElement>("pose-name").value = typed;
  const focus = nearest(last, were);
  if (focus) $(focus)?.focus({ preventScroll: !reveal });
  if (elsewhere && focus && document.activeElement?.id !== focus) $(`tab-${tab}`).focus({ preventScroll: true });
  if (!example && tab === "program") program.drawn();
  // They'd change the person's own work, which isn't in sight during a lesson.
  $<HTMLButtonElement>("undo").disabled = !!example || !session.canUndo;
  $<HTMLButtonElement>("redo").disabled = !!example || !session.canRedo;
  app.moved();
}

/** Opens files that were picked or dropped. What comes of it shows on the robot's tab. */
function openFiles(files: Parameters<typeof robots.openFiles>[0]) { if (files.length) open("robot"); return robots.openFiles(files); }

// ---------- start ----------

$("whole").onclick = () => app.viewer?.fit();
for (const id of ["undo", "redo", "whole"] as const) $(id).prepend(icon(id === "whole" ? "fit" : id));
if (/Mac|iPhone|iPad/.test(navigator.platform)) { $("undo").title = "Undo (⌘Z)"; $("redo").title = "Redo (⇧⌘Z)"; }
$("undo").onclick = () => attempt(() => app.follow(session.undo()));
$("redo").onclick = () => attempt(() => app.follow(session.redo()));
addEventListener("keydown", (e) => {
  const typing = e.target instanceof HTMLInputElement && /text|number/.test(e.target.type);
  if (e.key === " " && !(e.target as Element).closest?.("button, input, select, summary, a")) { e.preventDefault(); $("play").click(); return; }
  if (typing || !(e.ctrlKey || e.metaKey)) return;
  const key = e.key.toLowerCase();
  if (key === "z" || key === "y") { e.preventDefault(); $(key === "y" || e.shiftKey ? "redo" : "undo").click(); }
});
for (const [id, folder] of [["pick-files", false], ["pick-folder", true]] as const) {
  const input = h("input", { type: "file", id, multiple: true });
  input.webkitdirectory = folder;
  input.onchange = () => { const files = picked(input.files!); input.value = ""; attempt(() => openFiles(files)); };
  document.body.append(input);
}
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dropping"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dropping");
  if (e.dataTransfer) { const files = dropped(e.dataTransfer); attempt(async () => openFiles(await files)); }
});

if (app.viewer) {
  const posing = () => tab === "poses" && !example;
  app.viewer.tapped = (link, point) => { if (posing()) poses.tapped(link, point); };
  app.viewer.tagged = (tag) => app.moveTag(tag);
  app.viewer.hovered = (link) => posing() && poses.hovered(link);
}
if (import.meta.env.DEV) Object.assign(window, { portrait: (...of: Parameters<Viewer["portrait"]>) => app.viewer?.portrait(...of) }); // for library/pictures.mjs
app.follow({ robot: "new", resized: false, note: session.welcome });
history.scrollRestoration = "manual"; // a phone's own idea of where the page was would undo ours
// A link to a lesson goes by way of the page itself, so that Back leads there.
if (lessonAt(location.hash) && !history.state?.lessons) { const { hash } = location; address(""); app.read(lessonAt(hash)!); } else byAddress();
addEventListener("hashchange", byAddress);
robots.resume();
