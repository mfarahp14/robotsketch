import "./style.css";
import type { Assets } from "./assets";
import { type Finding, checkUp, fixAll } from "./checkup";
import { dropped, picked, readFiles, save, zip } from "./files";
import { measureMeshes, meshNames } from "./meshes";
import { type Segment, sample, timeline, totalTime } from "./motion";
import { PRESETS, type Variable, defaultsOf } from "./presets";
import { starterPoses, starterSteps } from "./project";
import { type Positions, type Robot, drivenJoints, fromShown, parseUrdf, restOf, tidyShown, unitOf } from "./robot";
import { packageName, rosWorkspace } from "./ros/export";
import { type Context, type Field, type Poses, SNIPPETS, type Step, type Values, problems, shownLimits, snippetById } from "./snippets";
import type { Measures } from "./solids";
import { Viewer } from "./viewer";

// ---------- state ----------

/** Everything undo restores and the browser remembers. Imported meshes live outside it. */
interface Doc {
  source: { kind: "preset"; id: string; vars: Record<string, number> } | { kind: "import"; xml: string };
  poses: Poses;
  steps: Step[];
  repeat: boolean;
  speed: number;
}
const SAVE_KEY = "robotsketch-v1";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const urdfOf = (d: Doc) => {
  const s = d.source;
  return s.kind === "import" ? s.xml : PRESETS.find((p) => p.id === s.id)!.urdf(s.vars);
};
function docFor(source: Doc["source"]): Doc {
  const d: Doc = { source, poses: {}, steps: [], repeat: false, speed: 0.5 };
  const robot = parseUrdf(urdfOf(d));
  d.poses = starterPoses(robot);
  d.steps = starterSteps({ joints: drivenJoints(robot), poses: d.poses });
  return d;
}
const presetDoc = (id: string) => docFor({ kind: "preset", id, vars: defaultsOf(PRESETS.find((p) => p.id === id)!) });

let doc: Doc = presetDoc("arm");
let robot: Robot = parseUrdf(urdfOf(doc));
let ctx: Context = { joints: drivenJoints(robot), poses: doc.poses };
let segments: Segment[] = [];
let positions: Positions = {};
let assets: Assets = new Map();
let measures: Measures = new Map();
let missing: string[] = [];
let findings: Finding[] = [];
let pointedAt = ""; // the finding whose parts stand out on the robot
let choices: string[] = []; // URDFs to pick from, when a folder holds several
let chosenFiles: Assets = new Map();
let past: Doc[] = [], future: Doc[] = [];
let playing = false, now = 0, lastFrame = 0;
let viewer: Viewer | null = null;

const rest = (): Positions => Object.fromEntries(ctx.joints.map((j) => [j.name, restOf(j)]));
const allProblems = () => doc.steps.map((s) => problems(s, ctx));

/** Draws the current robot and looks it over. */
function inspect(refit: boolean): void {
  viewer?.show(robot, assets, positions, refit);
  measures = measureMeshes(robot, assets);
  missing = [...meshNames(robot)].filter((m) => !measures.has(m));
  findings = checkUp(robot, measures);
  pointedAt = "";
}
/** Makes a changed document current. Throws, changing nothing, if its robot is invalid. */
function adopt(next: Doc, newRobot: boolean): void {
  const xml = urdfOf(next);
  const changed = xml !== robot.xml || newRobot;
  const nextRobot = changed ? parseUrdf(xml) : robot;
  doc = next;
  robot = nextRobot;
  ctx = { joints: drivenJoints(robot), poses: doc.poses };
  const ready = allProblems().every((p) => !p.length);
  segments = ready ? timeline(robot, doc.steps.map((s) => snippetById(s.snippet).plan(s.values, ctx)), doc.speed) : [];
  now = Math.min(now, totalTime(segments));
  if (!segments.length) playing = false;
  if (newRobot) { positions = rest(); now = 0; playing = false; }
  else positions = Object.fromEntries(ctx.joints.map((j) => [j.name, Math.min(j.limit.upper, Math.max(j.limit.lower, positions[j.name] ?? 0))]));
  if (changed) inspect(newRobot);
  else viewer?.pose(positions);
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(doc)); } catch { /* private mode or full: carry on unsaved */ }
  render();
}
function change(edit: (d: Doc) => void, newRobot = false): void {
  const next = structuredClone(doc);
  const before = doc;
  edit(next);
  // New limits can leave saved poses out of range. Bring them back in, and say so.
  const joints = drivenJoints(parseUrdf(urdfOf(next)));
  let moved = false;
  for (const pose of Object.values(next.poses)) for (const j of joints) {
    const v = pose[j.name] === undefined ? undefined : tidyShown(j, fromShown(j, pose[j.name]));
    if (v !== undefined && Math.abs(v - pose[j.name]) > 1e-9) { pose[j.name] = v; moved = true; }
  }
  adopt(next, newRobot);
  past = [...past.slice(-99), before];
  future = [];
  if (moved) notify("Saved poses were adjusted to fit the new limits.");
  render();
}
function travel(from: Doc[], to: Doc[]): void {
  const d = from.pop();
  if (!d) return;
  to.push(doc);
  adopt(d, JSON.stringify(d.source) !== JSON.stringify(doc.source) && (d.source.kind === "import" || doc.source.kind === "import" || d.source.id !== doc.source.id));
}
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
  if (!urdfs.length) {
    // Meshes picked on their own fill the gaps in the robot that's already open.
    if (missing.length && doc.source.kind === "import") {
      assets = new Map([...assets, ...all]);
      inspect(true);
      notify(missing.length ? "Some 3D models are still missing." : "All 3D models found.");
      render();
      return;
    }
    throw new Error([...all.keys()].some((p) => /\.xacro$/i.test(p))
      ? "That's a Xacro template. Convert it first with: xacro robot.urdf.xacro > robot.urdf" : "No .urdf file found in what you picked.");
  }
  chosenFiles = all;
  choices = urdfs;
  if (urdfs.length === 1) openUrdf(urdfs[0]);
  else { notify("That has several robots. Choose one on the left."); render(); }
}
function openUrdf(path: string): void {
  const next = docFor({ kind: "import", xml: new TextDecoder().decode(chosenFiles.get(path)!) });
  assets = chosenFiles;
  choices = [];
  notify("");
  change((d) => Object.assign(d, next), true);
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
  const s = doc.source;
  return h("section", {}, h("h2", {}, "What does your robot look like?"),
    h("div", { className: "stack gap" },
      ...PRESETS.map((p) => h("button", {
        type: "button", id: `preset-${p.id}`, className: "choice", "aria-pressed": s.kind === "preset" && s.id === p.id,
        onclick: () => { if (s.kind !== "preset" || s.id !== p.id) change((d) => Object.assign(d, presetDoc(p.id)), true); },
      }, h("b", {}, p.title), h("span", {}, p.blurb))),
      s.kind === "import" && h("div", { className: "step now" }, h("b", {}, robot.name),
        h("div", { className: "soft" }, `Imported: ${count(robot.links.length, "link")}, ${count(ctx.joints.length, "joint")} you can move`)),
      h("div", { className: "row" },
        button("open-files", "Import URDF", () => $("pick-files").click()), button("open-folder", "Import folder", () => $("pick-folder").click())),
      h("p", { className: "soft" }, "If the robot uses 3D model files, import its whole folder or a zip."),
      choices.length > 1 && h("div", { className: "stack" }, h("b", {}, "Which robot?"), ...choices.map((c, i) => button(`urdf-${i}`, c, () => openUrdf(c)))),
      missing.length > 0 && h("div", {}, h("p", { className: "bad" }, `${missing.length} 3D model${missing.length > 1 ? "s" : ""} couldn't be shown. Import the files below to add them (STL, DAE or OBJ).`),
        h("details", {}, h("summary", {}, "Show list"), h("ul", {}, ...missing.map((m) => h("li", {}, m)))))));
}

function checkupSection() {
  if (doc.source.kind !== "import") return null; // the starting robots are right by construction
  const fix = (xml: string, resized: boolean, said: string) => {
    change((d) => { d.source = { kind: "import", xml }; });
    if (resized) viewer?.fit();
    notify(said);
  };
  const serious = findings.filter((f) => f.level === "breaks").length, easy = findings.filter((f) => f.fix && !f.fix.judgement);
  return h("section", { id: "checkup" }, h("h2", {}, "Robot check-up"),
    h("p", { className: "soft" }, findings.length
      ? `${serious ? `${count(serious, "problem")} would break a physics simulation. ` : ""}${findings.length > serious ? `${count(findings.length - serious, "thing")} worth a look.` : ""}`
      : "No problems found in the weights, sizes, collision shapes or joints. Only you can tell if the numbers match the real robot."),
    h("div", { className: "stack" },
      easy.length > 1 && button("fix-all", "Fix everything it can", () => {
        const before = findings.length, done = fixAll(robot, measures);
        fix(done, findings.some((f) => f.id === "scale"), "");
        notify(`${before} found, ${findings.length} left. Undo brings the original back.`);
      }, { className: "main" }),
      ...findings.map((f) => h("div", { className: "step", id: `finding-${f.id}` },
        h("h3", {}, f.title), h("p", { className: f.level === "breaks" ? "bad" : "soft" }, f.level === "breaks" ? "Breaks simulation" : "Worth a look"),
        h("p", {}, f.why, f.waiting && ` ${f.waiting}`),
        f.names.length > 4 ? h("details", {}, h("summary", {}, `Show all ${f.names.length}`), h("p", { className: "names" }, f.names.join(", "))) : h("p", { className: "names" }, f.names.join(", ")),
        h("div", { className: "row" },
          f.fix && button(`fix-${f.id}`, f.fix.label, () => fix(f.fix!.apply(), f.id === "scale", f.fix!.done)),
          viewer && button(`point-${f.id}`, pointedAt === f.id ? "Stop showing" : "Show on robot", () => {
            pointedAt = pointedAt === f.id ? "" : f.id;
            viewer?.highlight(pointedAt ? f.links : []);
            render();
          }, { "aria-pressed": pointedAt === f.id })),
        f.fix?.note && h("p", { className: "soft" }, f.fix.note))),
      robot.warnings.length > 0 && h("details", {}, h("summary", {}, count(robot.warnings.length, "other note")), h("ul", {}, ...robot.warnings.map((w) => h("li", {}, w))))));
}

function variablesSection() {
  const s = doc.source;
  if (s.kind !== "preset") return null;
  const preset = PRESETS.find((p) => p.id === s.id)!;
  const set = (v: Variable, value: number) => {
    if (!(value >= v.min && value <= v.max)) { render(); throw new Error(`${v.label} must be between ${v.min} and ${v.max} ${v.unit}.`); }
    change((d) => { if (d.source.kind === "preset") d.source.vars[v.key] = value; });
  };
  return h("section", {}, h("h2", {}, "What are your variables?"),
    h("div", { className: "pair gap" }, ...preset.variables.map((v) =>
      h("label", { className: "field" }, `${v.label} (${v.unit})`, numberBox(`var-${v.key}`, s.vars[v.key], v, (x) => set(v, x))))));
}

function posesSection() {
  if (!ctx.joints.length) return null;
  const shown = () => Object.fromEntries(ctx.joints.map((j) => [j.name, tidyShown(j, positions[j.name])]));
  return h("section", {}, h("h2", {}, "Poses"), h("p", { className: "soft" }, "Move the joints by hand, then save the pose to use in your program."),
    h("div", { className: "stack" },
      ...ctx.joints.map((j, i) => {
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
        return h("label", { className: "slider" }, h("span", {}, j.name), out, slider);
      }),
      h("form", {
        className: "row", onsubmit: (e: Event) => {
          e.preventDefault();
          attempt(() => {
            const name = $<HTMLInputElement>("pose-name").value.trim();
            if (!name) throw new Error("Give the pose a name first.");
            const replaced = name in doc.poses;
            change((d) => { d.poses = { ...d.poses, [name]: shown() }; });
            $<HTMLInputElement>("pose-name").value = "";
            notify(replaced ? `Updated "${name}".` : `Saved "${name}".`);
          });
        },
      }, h("input", { id: "pose-name", type: "text", placeholder: "Pose name", "aria-label": "Pose name", maxlength: 40, style: "flex:1;width:auto" }),
        h("button", { type: "submit", id: "pose-save" }, "Save pose")),
      h("div", { className: "row" }, ...Object.entries(doc.poses).map(([name, pose], i) => h("span", { className: "chip" },
        button(`pose-${i}`, name, () => {
          stop();
          positions = Object.fromEntries(ctx.joints.map((j) => [j.name, fromShown(j, pose[j.name] ?? 0)]));
          viewer?.pose(positions);
          render();
        }, { title: "Show this pose" }),
        button(`pose-x-${i}`, "×", () => change((d) => { delete d.poses[name]; }), { "aria-label": `Delete pose ${name}` }))))));
}

function fieldView(step: Step, f: Field, set: (v: Values[string]) => void) {
  const id = `s${step.id}-${f.key}`, v = step.values[f.key];
  if (f.kind === "joint") return h("label", { className: "field wide" }, f.label, picker(id, ctx.joints.map((j) => j.name), v as string, set));
  if (f.kind === "pose") return h("label", { className: "field" }, f.label, picker(id, Object.keys(ctx.poses), v as string, set));
  if (f.kind === "number") return h("label", { className: "field" }, `${f.label}${f.unit ? ` (${f.unit})` : ""}`, numberBox(id, v, f, set));
  const list = v as string[];
  return h("div", { className: "field wide stack" }, h("span", { className: "soft" }, f.label),
    h("div", { className: "row" }, ...list.map((p, i) => h("span", { className: "chip" },
      picker(`${id}-${i}`, Object.keys(ctx.poses), p, (x) => set(list.with(i, x))),
      button(`${id}-x-${i}`, "×", () => set(list.toSpliced(i, 1)), { "aria-label": `Remove ${p}` }))),
    button(`${id}-add`, "+ Pose", () => set([...list, Object.keys(ctx.poses)[0] ?? ""]))));
}

function programSection(found: string[][]) {
  const edit = (i: number, key: string, v: Values[string]) => change((d) => { d.steps[i].values[key] = v; });
  const swap = (i: number, k: number) => change((d) => { [d.steps[i], d.steps[k]] = [d.steps[k], d.steps[i]]; });
  return h("section", {}, h("h2", {}, "What should it do?"), h("p", { className: "soft" }, "Add snippets and fill in the blanks. They run from top to bottom."),
    h("div", { className: "stack" },
      ...doc.steps.map((step, i) => {
        const s = snippetById(step.snippet);
        return h("div", { className: "step", id: `step-${i}` },
          h("div", { className: "row" }, h("h3", {}, s.title),
            button(`s${step.id}-up`, "↑", () => swap(i, i - 1), { className: "quiet", disabled: i === 0, "aria-label": "Move up" }),
            button(`s${step.id}-down`, "↓", () => swap(i, i + 1), { className: "quiet", disabled: i === doc.steps.length - 1, "aria-label": "Move down" }),
            button(`s${step.id}-x`, "×", () => change((d) => { d.steps.splice(i, 1); }), { className: "quiet", "aria-label": `Remove ${s.title}` })),
          h("div", { className: "pair" }, ...s.fields(ctx, step.values).map((f) => fieldView(step, f, (v) => edit(i, f.key, v)))),
          ...found[i].map((p) => h("p", { className: "bad" }, p)));
      }),
      ...SNIPPETS.map((s) => {
        const unfit = s.unfit(ctx);
        return h("button", {
          type: "button", id: `add-${s.id}`, className: "choice", disabled: !!unfit,
          onclick: () => change((d) => { d.steps.push({ id: Math.max(0, ...d.steps.map((x) => x.id)) + 1, snippet: s.id, values: s.defaults(ctx) }); }),
        }, h("b", {}, `+ ${s.title}`), h("span", {}, unfit ?? s.blurb));
      }),
      h("label", { className: "check" }, h("input", { id: "repeat", type: "checkbox", checked: doc.repeat, onchange: (e: Event) => change((d) => { d.repeat = (e.target as HTMLInputElement).checked; }) }), "Repeat until stopped")));
}

function exportSection(found: string[][]) {
  const blocked = found.some((p) => p.length);
  const pkg = packageName(robot.name);
  const out = h("output", {}, `${Math.round(doc.speed * 100)}%`);
  const speed = h("input", {
    id: "speed", type: "range", min: 5, max: 100, step: 5,
    oninput: (e: Event) => { out.textContent = `${(e.target as HTMLInputElement).value}%`; },
    onchange: (e: Event) => change((d) => { d.speed = Number((e.target as HTMLInputElement).value) / 100; }),
  });
  speed.value = String(Math.round(doc.speed * 100));
  return h("section", {}, h("h2", {}, "Take it to ROS 2"),
    h("p", { className: "soft" }, "You get a project that builds and runs with one command, using pretend motors. Needs ROS 2 Jazzy."),
    h("label", { className: "slider" }, h("span", {}, "Speed, as a share of each joint's limit"), out, speed),
    h("p", { className: "soft" }, "Moves that would go faster than this take longer instead."),
    h("div", { className: "row" },
      button("export-ros", "Export ROS 2 project", () => save(`${pkg}.zip`, zip(rosWorkspace({ robot, assets, poses: doc.poses, steps: doc.steps, repeat: doc.repeat, speed: doc.speed }))),
        { className: "main", disabled: blocked || !ctx.joints.length }),
      button("export-urdf", "Export URDF", () => save(`${robot.name.replace(/[^\w-]+/g, "_")}.urdf`, robot.xml))),
    blocked && h("p", { className: "bad" }, "Fix the steps marked in red before exporting to ROS 2."),
    missing.length > 0 && h("p", { className: "bad" }, "The missing 3D models won't be in the ROS 2 project, so the robot will look incomplete there."),
    h("p", { className: "soft gap" }, "Then unzip it and run: ", h("code", {}, `bash ${pkg}_ws/start.sh`)));
}

// Redrawing replaces the panel's elements. Wait until a click in progress has landed, or
// leaving a number box by pressing a button would remove that button before it's released.
let pointerDown = false, queued = false;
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
  const found = allProblems();
  const sections = [robotSection(), checkupSection(), variablesSection(), posesSection(), programSection(found), exportSection(found)];
  const top = $("panel").scrollTop;
  $("panel").replaceChildren(...sections.filter((s) => s !== null));
  $("panel").scrollTop = top;
  for (const s of document.querySelectorAll("#panel summary")) if (open.has(s.textContent)) (s.parentElement as HTMLDetailsElement).open = true;
  if ($("pose-name")) $<HTMLInputElement>("pose-name").value = typed;
  if (focus) $(focus)?.focus({ preventScroll: true });
  $<HTMLButtonElement>("undo").disabled = !past.length;
  $<HTMLButtonElement>("redo").disabled = !future.length;
  transport();
}

// ---------- playing ----------

function transport(): void {
  const total = totalTime(segments);
  $<HTMLButtonElement>("play").textContent = playing ? "Pause" : "Play";
  $<HTMLButtonElement>("play").disabled = !segments.length;
  const time = $<HTMLInputElement>("time");
  time.max = String(total || 1);
  time.value = String(now);
  time.disabled = !segments.length;
  $("clock").textContent = `${now.toFixed(1)} / ${total.toFixed(1)} s`;
  const step = playing ? sample(segments, now)?.step : undefined;
  document.querySelectorAll("#panel .step[id^=step-]").forEach((el, i) => el.classList.toggle("now", i === step));
}
function seek(t: number): void {
  now = t;
  const at = sample(segments, now);
  if (!at) return;
  positions = at.positions;
  viewer?.pose(positions);
  ctx.joints.forEach((j, i) => {
    const slider = $<HTMLInputElement>(`hand-${i}`), v = tidyShown(j, positions[j.name]);
    if (slider) { slider.value = String(v); $(`hand-out-${i}`).textContent = `${v} ${unitOf(j)}`; }
  });
  transport();
}
function stop(): void { if (playing) { playing = false; transport(); } }
function frame(ms: number): void {
  if (!playing) return;
  const total = totalTime(segments);
  let t = now + Math.min(0.1, (ms - lastFrame) / 1000);
  lastFrame = ms;
  if (t >= total) {
    if (doc.repeat) t = 0;
    else { t = total; playing = false; }
  }
  seek(t);
  requestAnimationFrame(frame);
}

// ---------- start ----------

$("play").onclick = () => {
  if (playing) return stop();
  if (now >= totalTime(segments)) now = 0;
  playing = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
  transport();
};
$("time").oninput = (e) => { playing = false; seek(Number((e.target as HTMLInputElement).value)); };
$("undo").onclick = () => attempt(() => travel(past, future));
$("redo").onclick = () => attempt(() => travel(future, past));
addEventListener("keydown", (e) => {
  const typing = e.target instanceof HTMLInputElement && /text|number/.test(e.target.type);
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
let first = doc;
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as Doc | null;
  if (saved) { parseUrdf(urdfOf(saved)); saved.steps.forEach((s) => snippetById(s.snippet)); first = saved; }
} catch { /* nothing usable saved: start with the arm */ }
adopt(first, true);
