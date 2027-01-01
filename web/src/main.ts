import "./style.css";
import type { Assets } from "./assets";
import { dropped, picked, readFiles, save, zip } from "./files";
import { sample, totalTime } from "./motion";
import { PRESETS, type Variable } from "./presets";
import { type Positions, fromShown, restOf, tidyShown, unitOf } from "./robot";
import { packageName, rosWorkspace } from "./ros/export";
import { type Change, type Doc, Session, type Store } from "./session";
import { type Field, SNIPPETS, type Step, type Values, shownLimits, snippetById } from "./snippets";
import { Viewer } from "./viewer";

// The panel and the player. What's open, and what may be done to it, is the session's business.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function browserStore(): Store | null { try { return localStorage; } catch { return null; } }

const session = new Session(browserStore());
let positions: Positions = {};
let choices: string[] = []; // URDFs to pick from, when a folder holds several
let chosenFiles: Assets = new Map();
let pointedAt = ""; // the finding whose parts stand out on the robot
let playing = false, now = 0, lastFrame = 0;
let viewer: Viewer | null = null;
/** The stages of making a robot, in order. One shows at a time. */
const TABS = [["robot", "Robot"], ["poses", "Poses"], ["program", "Program"], ["export", "Export"]] as const;
let tab: (typeof TABS)[number][0] = "robot";

/** Brings the view in line with the session after a change to it. */
function follow(change: Change | null): void {
  if (!change) return;
  const { joints } = session.ctx, fresh = change.robot === "new";
  now = fresh ? 0 : Math.min(now, totalTime(session.segments));
  if (fresh || !session.segments.length) playing = false;
  positions = Object.fromEntries(joints.map((j) => [j.name, fresh ? restOf(j) : Math.min(j.limit.upper, Math.max(j.limit.lower, positions[j.name] ?? 0))]));
  if (change.robot === "same") viewer?.pose(positions);
  else { viewer?.show(session.robot, session.assets, positions, fresh || change.resized); pointedAt = ""; }
  if (change.note) notify(change.note);
  render();
}
const change = (edit: (d: Doc) => void) => follow(session.change(edit));
let noticeTimer = 0;
function notify(text: string): void {
  $("notice").textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { $("notice").textContent = ""; }, 7000);
}
/** Runs an action and shows its error, if any, in words. */
async function attempt(action: () => unknown): Promise<void> {
  try { await action(); } catch (e) { notify(e instanceof Error ? e.message : String(e)); }
}

// ---------- importing ----------

async function openFiles(files: { path: string; file: File }[]): Promise<void> {
  if (!files.length) return;
  const all = await readFiles(files);
  const urdfs = [...all.keys()].filter((p) => /\.urdf$/i.test(p)).sort();
  tab = "robot"; // where the choice of robot, the check-up and missing files show up
  toTop = true;
  if (!urdfs.length) {
    // 3D files picked on their own fill the gaps in the robot that's already open.
    if (session.missing.length) return follow(session.addFiles(all));
    throw new Error([...all.keys()].some((p) => /\.xacro$/i.test(p))
      ? "That's a Xacro template. Convert it first with: xacro robot.urdf.xacro > robot.urdf" : "No .urdf file found in what you picked.");
  }
  chosenFiles = all;
  choices = urdfs;
  const again = session.missing.length ? urdfs.find((p) => session.isOpen(textOf(p))) : undefined;
  if (again || urdfs.length === 1) openUrdf(again ?? urdfs[0]);
  else { notify("That has several robots. Choose one on the left."); render(); }
}
const textOf = (path: string) => new TextDecoder().decode(chosenFiles.get(path)!);
function openUrdf(path: string): void {
  const opened = session.openUrdf(textOf(path), chosenFiles);
  choices = [];
  notify("");
  follow(opened);
}

// ---------- drawing the panel ----------

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "className" || k === "value" || k === "checked" || k === "disabled" || k === "multiple") (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}
const button = (id: string, text: string, onclick: () => unknown, props: Record<string, unknown> = {}) =>
  h("button", { type: "button", id, onclick: () => attempt(onclick), ...props }, text);
const ICONS = { up: "M8 13V3M3.5 7.5 8 3l4.5 4.5", down: "M8 3v10M3.5 8.5 8 13l4.5-4.5", close: "m4 4 8 8M12 4l-8 8", plus: "M8 3v10M3 8h10" };
function icon(name: keyof typeof ICONS): Node {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  return t.content.firstElementChild!;
}
const iconButton = (id: string, name: keyof typeof ICONS, label: string, onclick: () => unknown, props: Record<string, unknown> = {}) => {
  const el = button(id, "", onclick, { "aria-label": label, title: label, ...props });
  el.append(icon(name));
  return el;
};
const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const showNumber = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

function numberBox(id: string, value: unknown, range: { min: number; max: number; step: number }, set: (v: number) => void) {
  return h("input", {
    id, type: "number", step: "any", min: range.min, max: range.max, value: showNumber(value), inputmode: "text",
    onchange: (e: Event) => { const t = (e.target as HTMLInputElement).value; attempt(() => set(t.trim() === "" ? NaN : Number(t))); },
  });
}
function picker(id: string, options: string[], value: string, set: (v: string) => void) {
  const el = h("select", { id, onchange: (e: Event) => attempt(() => set((e.target as HTMLSelectElement).value)) },
    ...(options.includes(value) ? [] : [h("option", { value }, value ? `${value} (missing)` : "Choose…")]), ...options.map((o) => h("option", { value: o }, o)));
  el.value = value;
  return el;
}

function robotSection() {
  const s = session.doc.source;
  return h("section", {}, h("h2", {}, "What does your robot look like?"),
    h("div", { className: "stack gap" },
      ...PRESETS.map((p) => h("button", {
        type: "button", id: `preset-${p.id}`, className: "choice", "aria-pressed": s.kind === "preset" && s.id === p.id,
        onclick: () => { if (s.kind !== "preset" || s.id !== p.id) follow(session.openPreset(p.id)); },
      }, h("b", {}, p.title), h("span", {}, p.blurb))),
      s.kind === "import" && h("div", { className: "step now" }, h("b", {}, session.robot.name),
        h("div", { className: "soft" }, `Imported: ${count(session.robot.links.length, "link")}, ${count(session.ctx.joints.length, "joint")} you can move`)),
      s.kind === "import" && session.robot.root !== "world" && h("label", { className: "check" }, h("input", {
        id: "fixed", type: "checkbox", checked: session.doc.fixed, onchange: (e: Event) => change((d) => { d.fixed = (e.target as HTMLInputElement).checked; }),
      }), "Its base is bolted down"),
      h("div", { className: "row" },
        button("open-files", "Import URDF", () => $("pick-files").click()), button("open-folder", "Import folder", () => $("pick-folder").click())),
      h("p", { className: "soft" }, "If the robot uses 3D model files, import its whole folder or a zip."),
      choices.length > 1 && h("div", { className: "stack" }, h("b", {}, "Which robot?"), ...choices.map((c, i) => button(`urdf-${i}`, c, () => openUrdf(c)))),
      session.missing.length > 0 && h("div", {}, h("p", { className: "bad" }, `${session.missing.length} 3D model${session.missing.length > 1 ? "s" : ""} couldn't be shown. Import the files below to add them (STL, DAE or OBJ).`),
        h("details", {}, h("summary", {}, "Show list"), h("ul", {}, ...session.missing.map((m) => h("li", {}, m)))))));
}

function checkupSection() {
  if (session.doc.source.kind !== "import") return null; // the starting robots are right by construction
  const { findings, robot } = session;
  const serious = findings.filter((f) => f.level === "breaks").length, easy = findings.filter((f) => f.fix && !f.fix.judgement);
  return h("section", { id: "checkup" }, h("h2", {}, "Robot check-up"),
    h("p", { className: "soft" }, findings.length
      ? `${serious ? `${count(serious, "problem")} would break a physics simulation. ` : ""}${findings.length > serious ? `${count(findings.length - serious, "thing")} worth a look.` : ""}`
      : "No problems found in the weights, sizes, collision shapes or joints. Only you can tell if the numbers match the real robot."),
    h("div", { className: "stack" },
      easy.length > 1 && button("fix-all", "Fix everything it can", () => follow(session.fix()), { className: "main" }),
      ...findings.map((f) => h("div", { className: "step", id: `finding-${f.id}` },
        h("h3", {}, f.title), h("p", { className: f.level === "breaks" ? "bad" : "soft" }, f.level === "breaks" ? "Breaks simulation" : "Worth a look"),
        h("p", {}, f.why, f.waiting && ` ${f.waiting}`),
        f.names.length > 4 ? h("details", {}, h("summary", {}, `Show all ${f.names.length}`), h("p", { className: "names" }, f.names.join(", "))) : h("p", { className: "names" }, f.names.join(", ")),
        h("div", { className: "row" },
          f.fix && button(`fix-${f.id}`, f.fix.label, () => follow(session.fix(f.id))),
          viewer && f.links.length > 0 && button(`point-${f.id}`, pointedAt === f.id ? "Stop showing" : "Show on robot", () => {
            pointedAt = pointedAt === f.id ? "" : f.id;
            viewer?.highlight(pointedAt ? f.links : []);
            render();
          }, { "aria-pressed": pointedAt === f.id })),
        f.fix?.note && h("p", { className: "soft" }, f.fix.note))),
      robot.warnings.length > 0 && h("details", {}, h("summary", {}, count(robot.warnings.length, "other note")), h("ul", {}, ...robot.warnings.map((w) => h("li", {}, w))))));
}

function variablesSection() {
  const s = session.doc.source;
  if (s.kind !== "preset") return null;
  const preset = PRESETS.find((p) => p.id === s.id)!;
  const set = (v: Variable, value: number) => {
    if (!(value >= v.min && value <= v.max)) { render(); throw new Error(`${v.label} must be between ${v.min} and ${v.max} ${v.unit}.`); }
    change((d) => { if (d.source.kind === "preset") d.source.vars[v.key] = value; });
  };
  return h("section", {}, h("h2", {}, "What are your variables?"), h("p", { className: "soft" }, "Drag to reshape the robot, or type a number."),
    h("div", { className: "stack" }, ...preset.variables.map((v) =>
      variableView(v, s.vars[v.key], (x) => set(v, x)))));
}

function variableView(v: Variable, value: number, set: (x: number) => void) {
  const box = numberBox(`var-${v.key}`, value, v, set);
  box.setAttribute("aria-label", `${v.label} in ${v.unit}`);
  const slider = h("input", {
    id: `var-slide-${v.key}`, type: "range", min: v.min, max: v.max, step: v.step, "aria-label": v.label,
    oninput: () => { // only the view changes until the slider is let go, so undo takes back the whole drag
      stop();
      box.value = slider.value;
      viewer?.show(session.tryOut((d) => { if (d.source.kind === "preset") d.source.vars[v.key] = Number(slider.value); }), session.assets, positions, false);
    },
    onchange: () => attempt(() => set(Number(slider.value))),
  });
  slider.value = String(value);
  return h("div", { className: "slider" }, h("span", {}, v.label), h("span", { className: "amount" }, box, h("span", { className: "unit" }, v.unit)), slider);
}

/** Lights up what a joint moves while its control is in use, so its name means something. */
function pointOut(control: HTMLElement, link: string): void {
  for (const on of ["pointerenter", "focusin"]) control.addEventListener(on, () => viewer?.highlight([link]));
  for (const off of ["pointerleave", "focusout"]) control.addEventListener(off, () => viewer?.highlight([]));
}

function posesSection() {
  if (!session.ctx.joints.length) return h("section", {}, h("h2", {}, "Poses"), h("p", {}, "This robot has no joints with limits, so there is nothing to pose yet."));
  const shown = () => Object.fromEntries(session.ctx.joints.map((j) => [j.name, tidyShown(j, positions[j.name])]));
  return h("section", {}, h("h2", {}, "Poses"), h("p", { className: "soft" }, "Move the joints by hand, then save the pose to use in your program."),
    h("div", { className: "stack" },
      ...session.ctx.joints.map((j, i) => {
        const { min, max, step } = shownLimits(j);
        const label = (v: number) => `${v} ${unitOf(j)}`;
        const out = h("output", { id: `hand-out-${i}` }, label(tidyShown(j, positions[j.name])));
        const slider = h("input", {
          id: `hand-${i}`, type: "range", min, max, step,
          oninput: (e: Event) => {
            stop();
            positions = { ...positions, [j.name]: fromShown(j, Number((e.target as HTMLInputElement).value)) };
            out.textContent = label(tidyShown(j, positions[j.name]));
            viewer?.pose(positions);
          },
        });
        slider.value = String(tidyShown(j, positions[j.name]));
        const row = h("label", { className: "slider" }, h("span", {}, j.name), out, slider);
        pointOut(row, j.child);
        return row;
      }),
      h("form", {
        className: "row", onsubmit: (e: Event) => {
          e.preventDefault();
          attempt(() => {
            const name = $<HTMLInputElement>("pose-name").value.trim();
            if (!name) throw new Error("Give the pose a name first.");
            const replaced = name in session.doc.poses;
            change((d) => { d.poses = { ...d.poses, [name]: shown() }; });
            $<HTMLInputElement>("pose-name").value = "";
            notify(replaced ? `Updated "${name}".` : `Saved "${name}".`);
          });
        },
      }, h("input", { id: "pose-name", type: "text", placeholder: "Pose name", "aria-label": "Pose name", maxlength: 40, style: "flex:1;width:auto" }),
        h("button", { type: "submit", id: "pose-save" }, "Save pose")),
      h("div", { className: "row" }, ...Object.entries(session.doc.poses).map(([name, pose], i) => h("span", { className: "chip" },
        button(`pose-${i}`, name, () => {
          stop();
          positions = Object.fromEntries(session.ctx.joints.map((j) => [j.name, fromShown(j, pose[j.name] ?? 0)]));
          viewer?.pose(positions);
          render();
        }, { title: "Show this pose" }),
        iconButton(`pose-x-${i}`, "close", `Delete pose ${name}`, () => change((d) => { delete d.poses[name]; })))))));
}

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
  const edit = (i: number, key: string, v: Values[string]) => change((d) => { d.steps[i].values[key] = v; });
  const swap = (i: number, k: number) => change((d) => { [d.steps[i], d.steps[k]] = [d.steps[k], d.steps[i]]; });
  const out = h("output", {}, `${Math.round(session.doc.speed * 100)}%`);
  const speed = h("input", {
    id: "speed", type: "range", min: 5, max: 100, step: 5,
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
            iconButton(`s${step.id}-up`, "up", `Move step ${i + 1} up`, () => swap(i, i - 1), { className: "quiet", disabled: i === 0 }),
            iconButton(`s${step.id}-down`, "down", `Move step ${i + 1} down`, () => swap(i, i + 1), { className: "quiet", disabled: i === session.doc.steps.length - 1 }),
            iconButton(`s${step.id}-x`, "close", `Remove step ${i + 1}`, () => change((d) => { d.steps.splice(i, 1); }), { className: "quiet" })),
          h("div", { className: "pair" }, ...s.fields(session.ctx, step.values).map((f) => fieldView(step, f, (v) => edit(i, f.key, v)))),
          ...found[i].map((p) => h("p", { className: "bad" }, p)));
      }),
      h("h3", { className: "gap" }, "Add a snippet"),
      ...SNIPPETS.map((s) => {
        const unfit = s.unfit(session.ctx);
        return h("button", {
          type: "button", id: `add-${s.id}`, className: "choice", disabled: !!unfit,
          onclick: () => change((d) => { d.steps.push({ id: Math.max(0, ...d.steps.map((x) => x.id)) + 1, snippet: s.id, values: s.defaults(session.ctx) }); }),
        }, h("b", {}, icon("plus"), s.title), h("span", {}, unfit ?? s.blurb));
      }),
      h("label", { className: "check" }, h("input", { id: "repeat", type: "checkbox", checked: session.doc.repeat, onchange: (e: Event) => change((d) => { d.repeat = (e.target as HTMLInputElement).checked; }) }), "Repeat until stopped"),
      h("label", { className: "slider" }, h("span", {}, "Top speed, as a share of each joint's limit"), out, speed),
      h("p", { className: "soft" }, "Moves that would go faster than this take longer instead.")));
}

function command(id: string, what: string, text: string) {
  const code = h("code", { id }, text);
  return h("div", { className: "command" }, h("span", { className: "soft" }, what), code, button(`copy-${id}`, "Copy", async () => {
    try { await navigator.clipboard.writeText(text); notify("Copied."); } catch { // some browsers and embedded pages don't allow it
      getSelection()?.selectAllChildren(code);
      notify("This page can't copy for you. The command is selected, so press Ctrl-C or Cmd-C.");
    }
  }, { "aria-label": `Copy the command for: ${what}` }));
}

function exportSection(found: string[][]) {
  const { robot, assets } = session;
  const blocked = found.some((p) => p.length);
  const pkg = packageName(robot.name);
  return h("section", {}, h("h2", {}, "Take it to ROS 2"),
    h("p", { className: "soft" }, "You get a project that builds and runs with one command, with pretend motors or in the Gazebo physics simulator. Needs ROS 2 Jazzy."),
    h("div", { className: "row" },
      button("export-ros", "Export ROS 2 project", () => save(`${pkg}.zip`, zip(rosWorkspace({ robot, assets, measures: session.measures, fixed: session.doc.fixed, poses: session.doc.poses, steps: session.doc.steps, repeat: session.doc.repeat, speed: session.doc.speed }))),
        { className: "main", disabled: blocked || !session.ctx.joints.length }),
      button("export-urdf", "Export URDF", () => save(`${robot.name.replace(/[^\w-]+/g, "_")}.urdf`, robot.xml))),
    session.findings.some((f) => f.level === "breaks") && h("p", { className: "bad" }, "The check-up found problems that will show up in Gazebo."),
    blocked && h("p", { className: "bad" }, "Fix the steps marked in red before exporting to ROS 2."),
    session.missing.length > 0 && h("p", { className: "bad" }, "The missing 3D models won't be in the ROS 2 project, so the robot will look incomplete there."),
    h("h3", { className: "gap" }, "Run it"), h("p", { className: "soft" }, "Unzip the project, open a terminal where you unzipped it, and run one of these."),
    command("run", "Pretend motors, to check the moves", `bash ${pkg}_ws/start.sh`),
    command("run-gazebo", "Real physics, in Gazebo", `bash ${pkg}_ws/start.sh gazebo`));
}

function open(next: typeof tab): void {
  tab = next;
  viewer?.highlight([]);
  pointedAt = "";
  toTop = true;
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
  const next = TABS[TABS.findIndex(([id]) => id === tab) + 1];
  return next ? h("section", { className: "next" }, button("next", `Next: ${next[1]}`, () => open(next[0]))) : null;
}

// Redrawing replaces the panel's elements. Wait until a click in progress has landed, or
// leaving a number box by pressing a button would remove that button before it's released.
let pointerDown = false, queued = false, toTop = false;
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
  const sections = [...{
    robot: () => [robotSection(), checkupSection(), variablesSection()], poses: () => [posesSection()],
    program: () => [programSection(found)], export: () => [exportSection(found)],
  }[tab](), nextButton()];
  drawTabs(found);
  const top = $("panel").scrollTop;
  $("panel").replaceChildren(...sections.filter((s) => s !== null));
  $("panel").scrollTop = toTop ? 0 : top;
  // On a phone the page itself scrolls, under the 3D view and the tabs.
  if (toTop) scrollBy(0, Math.min(0, $("panel").getBoundingClientRect().top - $("tabs").getBoundingClientRect().bottom));
  toTop = false;
  for (const s of document.querySelectorAll("#panel summary")) if (open.has(s.textContent)) (s.parentElement as HTMLDetailsElement).open = true;
  if ($("pose-name")) $<HTMLInputElement>("pose-name").value = typed;
  if (focus) $(focus)?.focus({ preventScroll: true });
  $<HTMLButtonElement>("undo").disabled = !session.canUndo;
  $<HTMLButtonElement>("redo").disabled = !session.canRedo;
  transport();
}

// ---------- playing ----------

function transport(): void {
  const total = totalTime(session.segments);
  $<HTMLButtonElement>("play").textContent = playing ? "Pause" : "Play";
  $<HTMLButtonElement>("play").disabled = !session.segments.length;
  const time = $<HTMLInputElement>("time");
  time.max = String(total || 1);
  time.value = String(now);
  time.disabled = !session.segments.length;
  $("clock").textContent = `${now.toFixed(1)} / ${total.toFixed(1)} s`;
  const step = playing ? sample(session.segments, now)?.step : undefined;
  const at = now > 0 ? sample(session.segments, now)?.step : undefined;
  $("doing").textContent = at === undefined ? count(session.doc.steps.length, "step") : `${at + 1}. ${snippetById(session.doc.steps[at].snippet).title}`;
  document.querySelectorAll("#panel .step[id^=step-]").forEach((el, i) => el.classList.toggle("now", i === step));
}
function seek(t: number): void {
  now = t;
  const at = sample(session.segments, now);
  if (!at) return;
  positions = at.positions;
  viewer?.pose(positions);
  session.ctx.joints.forEach((j, i) => {
    const slider = $<HTMLInputElement>(`hand-${i}`), v = tidyShown(j, positions[j.name]);
    if (slider) { slider.value = String(v); $(`hand-out-${i}`).textContent = `${v} ${unitOf(j)}`; }
  });
  transport();
}
function stop(): void { if (playing) { playing = false; transport(); } }
function frame(ms: number): void {
  if (!playing) return;
  const total = totalTime(session.segments);
  let t = now + Math.min(0.1, (ms - lastFrame) / 1000);
  lastFrame = ms;
  if (t >= total) {
    if (session.loopFrom !== null) t = Math.min(total, session.loopFrom + (t - total));
    else { t = total; playing = false; }
  }
  seek(t);
  requestAnimationFrame(frame);
}

// ---------- start ----------

$("play").onclick = () => {
  if (playing) return stop();
  if (now >= totalTime(session.segments)) now = 0;
  playing = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
  transport();
};
$("time").oninput = (e) => { playing = false; seek(Number((e.target as HTMLInputElement).value)); };
$("undo").onclick = () => attempt(() => follow(session.undo()));
$("redo").onclick = () => attempt(() => follow(session.redo()));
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

try { viewer = new Viewer($("view")); } catch {
  $("view").append(h("p", {}, "This browser can't show 3D graphics (WebGL). You can still build a program and export it."));
}
follow({ robot: "new", resized: false, note: session.welcome });
