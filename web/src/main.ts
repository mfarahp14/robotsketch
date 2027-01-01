import "./style.css";
import { $, attempt, button, count, h, notify } from "./dom";
import { dropped, picked } from "./files";
import { Player } from "./player";
import { Session, type Store } from "./session";
import { snippetById } from "./snippets";
import { standOf } from "./stance";
import type { App } from "./tabs/app";
import { exportSection } from "./tabs/export";
import { posesTab } from "./tabs/poses";
import { programTab } from "./tabs/program";
import { robotTab } from "./tabs/robot";
import { Viewer } from "./viewer";

// Puts the page together: one tab at a time beside the robot, which plays. The session owns what's open, the player
// owns playing it, and each tab draws its own panel.

function browserStore(): Store | null { try { return localStorage; } catch { return null; } }

const session = new Session(browserStore()), player = new Player(session);
/** The stages of making a robot, in order. One shows at a time. */
const TABS = [["robot", "Robot"], ["poses", "Poses"], ["program", "Program"], ["export", "Export"]] as const;
let tab: (typeof TABS)[number][0] = "robot";
let lastFrame = 0;

const app: App = {
  session, player, viewer: null, render,
  follow(change) {
    if (!change) return;
    const fresh = change.robot === "new", { viewer } = app;
    player.follow(fresh);
    if (change.robot !== "same") { viewer?.show(session.robot, session.assets, standOf(session)); robots.unpoint(); }
    viewer?.pose(player.positions, player.place);
    viewer?.plan(player.path);
    if (fresh || change.resized) viewer?.fit(fresh);
    if (change.note) notify(change.note);
    render();
  },
  change: (edit) => app.follow(session.change(edit)),
  moved() {
    app.viewer?.pose(player.positions, player.place);
    poses.moved();
    transport();
  },
  toTop() { top = true; },
};
// Redrawing replaces the panel's elements. Wait until a click in progress has landed, or
// leaving a number box by pressing a button would remove that button before it's released.
let pointerDown = false, queued = false, top = false;
const robots = robotTab(app), poses = posesTab(app), program = programTab(app);

function open(next: typeof tab): void {
  tab = next;
  app.viewer?.highlight([]);
  robots.unpoint();
  app.toTop();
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
      $(`tab-${id}`).focus();
      setTimeout(() => $(`tab-${TABS[to][0]}`).focus());
    },
  }, name, wrong[id] > 0 && h("span", { className: "count", title: "Needs attention" }, String(wrong[id]), h("span", { className: "unseen" }, " to fix")))));
  $("panel").setAttribute("aria-labelledby", `tab-${tab}`);
}
function nextButton() {
  if (robots.browsing && tab === "robot") return null;
  const next = TABS[TABS.findIndex(([id]) => id === tab) + 1];
  return next ? h("section", { className: "next" }, button("next", `Next: ${next[1]}`, () => open(next[0]))) : null;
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
  const focus = document.activeElement?.id;
  const typed = $<HTMLInputElement>("pose-name")?.value ?? "";
  const open = new Set([...document.querySelectorAll("#panel details[open] summary")].map((s) => s.textContent));
  const found = session.problems;
  $("loading").replaceChildren(...robots.progress());
  const sections = [...{ robot: robots.draw, poses: poses.draw, program: () => program.draw(found), export: () => [exportSection(app, found)] }[tab](), nextButton()];
  drawTabs(found);
  const scrolled = $("panel").scrollTop;
  $("panel").replaceChildren(...sections.filter((s) => s !== null));
  $("panel").scrollTop = top ? 0 : scrolled;
  // On a phone the page itself scrolls, under the 3D view and the tabs.
  if (top) scrollBy(0, Math.min(0, $("panel").getBoundingClientRect().top - $("tabs").getBoundingClientRect().bottom));
  top = false;
  program.drawn();
  for (const s of document.querySelectorAll("#panel summary")) if (open.has(s.textContent)) (s.parentElement as HTMLDetailsElement).open = true;
  if ($("pose-name")) $<HTMLInputElement>("pose-name").value = typed;
  if (focus) $(focus)?.focus({ preventScroll: true });
  $<HTMLButtonElement>("undo").disabled = !session.canUndo;
  $<HTMLButtonElement>("redo").disabled = !session.canRedo;
  transport();
}

// ---------- playing ----------

function transport(): void {
  const { now, total, playing, step } = player;
  $<HTMLButtonElement>("play").textContent = playing ? "Pause" : "Play";
  $<HTMLButtonElement>("play").disabled = !session.segments.length;
  const time = $<HTMLInputElement>("time");
  time.max = String(total || 1);
  time.value = String(now);
  time.disabled = !session.segments.length;
  $("clock").textContent = `${now.toFixed(1)} / ${total.toFixed(1)} s`;
  $("doing").textContent = step === null ? count(session.doc.steps.length, "step") : `${step + 1}. ${snippetById(session.doc.steps[step].snippet).title}`;
  program.mark(playing ? step : null);
}
function frame(ms: number): void {
  if (!player.playing) return;
  const before = player.now;
  player.advance(Math.min(0.1, (ms - lastFrame) / 1000));
  lastFrame = ms;
  if (player.now < before) app.viewer?.plan(player.path); // went round again, from somewhere else
  app.moved();
  requestAnimationFrame(frame);
}

/** Opens files that were picked or dropped. What comes of it shows on the robot's tab. */
function openFiles(files: Parameters<typeof robots.openFiles>[0]) { if (files.length) { tab = "robot"; app.toTop(); } return robots.openFiles(files); }

// ---------- start ----------

$("whole").onclick = () => app.viewer?.fit();
$("play").onclick = () => {
  if (player.playing) { player.stop(); return transport(); }
  player.play();
  app.viewer?.plan(player.path);
  lastFrame = performance.now();
  requestAnimationFrame(frame);
  transport();
};
$("time").oninput = (e) => {
  player.seek(Number((e.target as HTMLInputElement).value));
  app.viewer?.plan(player.path);
  app.moved();
};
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

try { app.viewer = new Viewer($("view")); } catch {
  $("whole").hidden = true;
  $("view").append(h("p", {}, "This browser can't show 3D graphics (WebGL). You can still build a program and export it."));
}
if (app.viewer) app.viewer.tapped = (link, point) => { if (tab === "poses") poses.tapped(link, point); };
if (import.meta.env.DEV) Object.assign(window, { portrait: (w: number, h: number) => app.viewer?.portrait(w, h) }); // for library/pictures.mjs
app.follow({ robot: "new", resized: false, note: session.welcome });
robots.resume();
