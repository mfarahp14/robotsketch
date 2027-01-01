import "./style.css";
import type { Assets } from "./assets";
import { $, attempt, button, count, h, icon, iconButton, holdButton, notify, numberBox, picker, stepper } from "./dom";
import { dropped, picked, readFiles, save, zip } from "./files";
import { Player } from "./player";
import { KINDS, LIBRARY, type RealRobot, download, offered } from "./library";
import pictures from "./library.webp";
import { PRESETS, type Variable } from "./presets";
import { type DrivenJoint, type Vec3, fromShown, tidyShown, unitOf } from "./robot";
import { Vector3 } from "three";
import { packageName, rosWorkspace } from "./ros/export";
import { type Change, type Doc, Session, type Store } from "./session";
import { type Field, SNIPPETS, type Step, type Values, answer, shownLimits, snippetById } from "./snippets";
import { middleOf, spaceOf, standing, twoLegged } from "./stance";
import { along, movers } from "./reach";
import { Viewer } from "./viewer";

// Draws the panel and passes on what people do. The session owns what's open; the player owns playing it.

function browserStore(): Store | null { try { return localStorage; } catch { return null; } }

const session = new Session(browserStore());
const player = new Player(session);
let choices: string[] = []; // URDFs to pick from, when a folder holds several
let chosenFiles: Assets = new Map();
let real = LIBRARY; // the real robots this copy can open
let browsing = false; // through the library of real robots
let fetching: { robot: RealRobot; part: number } | null = null;
let pointedAt = ""; // the finding whose parts stand out on the robot
let lastFrame = 0;
let viewer: Viewer | null = null;
/** The stages of making a robot, in order. One shows at a time. */
const TABS = [["robot", "Robot"], ["poses", "Poses"], ["program", "Program"], ["export", "Export"]] as const;
let tab: (typeof TABS)[number][0] = "robot";

/** Brings the view in line with the session after a change to it. */
function follow(change: Change | null): void {
  if (!change) return;
  const fresh = change.robot === "new";
  player.follow(fresh);
  if (change.robot !== "same") { viewer?.show(session.robot, session.assets, stand()); pointedAt = ""; }
  showRobot();
  viewer?.plan(player.path);
  if (fresh || change.resized) viewer?.fit(fresh);
  if (change.note) notify(change.note);
  render();
}
const showRobot = () => viewer?.pose(player.positions, player.place);
const stand = (robot = session.robot) => ({ height: standing(robot, session.measures, session.doc.fixed), centre: session.wheels?.centre ?? [0, 0] as [number, number] });
const change = (edit: (d: Doc) => void) => follow(session.change(edit));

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

/** Opens a robot from the library, or fetches the 3D files of one that was open before a reload. */
async function openReal(robot: RealRobot): Promise<void> {
  const mine = fetching = { robot, part: 0 };
  render();
  try {
    const got = await download(robot, (part) => { mine.part = part; if (fetching === mine && $("fetched")) $("fetched").textContent = arrived(mine); });
    if (fetching !== mine) return; // another was chosen meanwhile
    fetching = null;
    browsing = false;
    choices = [];
    toTop = true;
    follow(session.openUrdf(got.xml, got.files, { library: robot.id, fixed: robot.fixed }));
  } finally {
    if (fetching === mine) { fetching = null; render(); }
  }
}
const arrived = ({ robot, part }: NonNullable<typeof fetching>) => `Downloading ${robot.title}: ${Math.round(part * 100)}%`;
const realOpen = () => { const s = session.doc.source; return s.kind === "import" ? LIBRARY.find((r) => r.id === s.library) : undefined; };

// ---------- drawing the panel ----------

/** An imported robot: what it is, how it's held and what's missing. */
function importedSection() {
  const s = session.doc.source, known = realOpen();
  if (s.kind !== "import") return null;
  return h("section", {}, h("h2", {}, known?.title ?? session.robot.name),
    h("div", { className: "stack gap" },
      h("p", { id: "imported" }, `${count(session.robot.links.length, "part")}, ${count(session.ctx.joints.length, "joint")} you can move${session.wheels ? `, drives on ${session.wheels.left.length + session.wheels.right.length} wheels` : ""}.`),
      known && h("p", { className: "soft" }, `${known.maker ? `Made by ${known.maker}. ` : ""}Licence: ${known.licence}. `, h("a", { href: known.home, target: "_blank", rel: "noopener" }, "See the original files")),
      session.robot.root !== "world" && h("label", { className: "check" }, h("input", {
        id: "fixed", type: "checkbox", checked: session.doc.fixed, onchange: (e: Event) => change((d) => { d.fixed = (e.target as HTMLInputElement).checked; }),
      }), "Hold its base still"),
      twoLegged(session.robot) && h("p", { className: "soft" }, session.doc.fixed ? "Nothing here keeps a two-legged robot balanced, so it hangs in the air, as in a lab." : "Nothing here keeps a two-legged robot balanced, so it will fall over in a simulator."),
      session.missing.length > 0 && h("div", {}, h("p", { className: "bad" }, `${session.missing.length} 3D model${session.missing.length > 1 ? "s" : ""} couldn't be shown. Import the files below to add them (STL, DAE or OBJ).`),
        h("details", {}, h("summary", {}, "Show list"), h("ul", {}, ...session.missing.map((m) => h("li", {}, m)))))));
}
function chooseSection() {
  const s = session.doc.source;
  return h("section", {}, h("h2", {}, s.kind === "import" ? "Choose another robot" : "What does your robot look like?"),
    h("div", { className: "stack gap" },
      choices.length > 1 && h("div", { className: "stack" }, h("b", {}, "Which robot?"), ...choices.map((c, i) => button(`urdf-${i}`, c, () => openUrdf(c)))),
      h("div", { className: "pair stretch" }, ...PRESETS.map((p) => h("button", {
        type: "button", id: `preset-${p.id}`, className: "choice", "aria-pressed": s.kind === "preset" && s.id === p.id,
        onclick: () => { if (s.kind === "preset" && s.id === p.id) return; toTop = true; follow(session.openPreset(p.id)); },
      }, h("b", {}, p.title), h("span", {}, p.blurb)))),
      button("browse", `Browse ${real.length} real robots`, () => { browsing = true; toTop = true; render(); if (matchMedia?.("(pointer: fine)").matches) setTimeout(() => $("find").focus()); /* on a phone that would open the keyboard */ }),
      h("div", { className: "row" },
        button("open-files", "Import URDF", () => $("pick-files").click()), button("open-folder", "Import folder", () => $("pick-folder").click())),
      h("p", { className: "soft" }, "If the robot uses 3D model files, import its whole folder or a zip.")));
}
/** What's open comes first, unless there's a choice to make. */
const robotTab = () => (session.doc.source.kind === "import" && choices.length < 2 ? [importedSection(), checkupSection(), chooseSection()] : [chooseSection(), importedSection(), checkupSection(), variablesSection()]);

let sought = "", soughtKind = "";
function librarySection() {
  const rows = real.map((r) => {
    const i = LIBRARY.indexOf(r);
    const row = h("li", {}, h("button", { type: "button", id: `real-${r.id}`, className: "choice real", onclick: () => attempt(() => openReal(r)) },
      h("span", { className: "picture", style: `background-image:url(${pictures});background-size:720px;background-position:${-(i % 10) * 72}px ${-Math.floor(i / 10) * 54}px` }),
      h("b", {}, r.title), h("span", {}, `${r.maker ? `${r.maker}, ` : ""}${count(r.joints, "joint")}, ${(r.bytes / 1e6).toFixed(r.bytes < 1e6 ? 1 : 0)} MB`)));
    return { r, row, text: `${r.title} ${r.maker ?? ""} ${r.id} ${KINDS[r.kind]}`.toLowerCase() };
  });
  const none = h("p", { className: "empty" }, "No robot matches. Try a maker, such as Unitree, or a kind, such as arm.");
  const sift = () => { // hides rows instead of drawing again, so typing isn't interrupted
    let left = 0;
    for (const { r, row, text } of rows) { row.hidden = !(sought.toLowerCase().split(/\s+/).every((w) => text.includes(w)) && (!soughtKind || r.kind === soughtKind)); left += Number(!row.hidden); }
    none.hidden = left > 0;
  };
  const kinds = h("select", { id: "find-kind", "aria-label": "Kind of robot", onchange: () => { soughtKind = kinds.value; sift(); } },
    h("option", { value: "" }, "All kinds"), ...Object.entries(KINDS).filter(([k]) => real.some((r) => r.kind === k)).map(([k, name]) => h("option", { value: k }, name)));
  kinds.value = soughtKind;
  const find = h("input", { id: "find", type: "text", value: sought, placeholder: "Name or maker", "aria-label": "Find a robot", oninput: () => { sought = find.value; sift(); } });
  sift();
  return h("section", {}, h("div", { className: "row" }, h("h2", { className: "push" }, "Real robots"), button("browse-back", "Back", () => { browsing = false; fetching = null; toTop = true; render(); })),
    h("p", { className: "soft" }, "Each comes straight from its maker's own files and has been tested here. Larger ones take a moment to download.",
      real.length < LIBRARY.length && ` This copy comes with ${real.length} of ${LIBRARY.length}, as it can't reach the web. Run the app on your computer to get them all.`),
    h("div", { className: "stack" }, h("div", { className: "pair" }, find, kinds), none, h("ul", { className: "plain stack" }, ...rows.map((x) => x.row))));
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
  return h("section", {}, h("h2", {}, "What are your variables?"), h("p", { className: "soft" }, "Hold − or + to reshape the robot, or type a number."),
    h("div", { className: "stack" }, ...preset.variables.map((v) =>
      variableView(v, s.vars[v.key], (x) => set(v, x)))));
}

function variableView(v: Variable, value: number, set: (x: number) => void) {
  // Only the view changes until the button is let go, so undo takes back the whole change.
  const live = (x: number) => {
    player.stop();
    transport();
    const robot = session.tryOut((d) => { if (d.source.kind === "preset") d.source.vars[v.key] = x; });
    viewer?.show(robot, session.assets, stand(robot));
    showRobot();
  };
  return h("div", { className: "dial" }, h("span", {}, v.label), stepper(`var-${v.key}`, `${v.label} in ${v.unit}`, value, v, v.step, { live, set }), h("span", { className: "unit" }, v.unit));
}

/** Lights up what a joint moves while its control is in use, so its name means something. */
function pointOut(control: HTMLElement, link: string): void {
  for (const on of ["pointerenter", "focusin"]) control.addEventListener(on, () => viewer?.highlight([link]));
  for (const off of ["pointerleave", "focusout"]) control.addEventListener(off, () => viewer?.highlight([]));
}

/** Where a joint is, to a tenth of a degree or a millimetre: as much as fits its box. */
const angleNow = (j: DrivenJoint) => { const k = j.type === "prismatic" ? 1000 : 10; return Math.round(tidyShown(j, player.positions[j.name]) * k) / k || 0; };

/** The part being moved on the poses tab, and the place on it that was tapped. */
let grip: { link: string; point: Vec3 } | null = null;
const WAYS: [string, string, Vec3][] = [["forward", "Forward", [1, 0, 0]], ["up", "Up", [0, 0, 1]], ["left", "Left", [0, 1, 0]], ["back", "Back", [-1, 0, 0]], ["down", "Down", [0, 0, -1]], ["right", "Right", [0, -1, 0]]];

/** Buttons that move one part, working out the joints for it. */
function partSection() {
  const { robot, measures } = session, can = robot.links.filter((l) => movers(robot, l.name).length && (l.shapes.length || l.collisions.length)).map((l) => l.name);
  if (!can.length) return null;
  if (!grip || !can.includes(grip.link)) {
    const link = can.reduce((a, b) => (movers(robot, b).length > movers(robot, a).length ? b : a)); // most often the hand
    grip = { link, point: middleOf(robot, measures, link) };
  }
  const size = spaceOf(robot, measures)?.getSize(new Vector3()).length() || 1, tap = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05].findLast((x) => x <= size / 50) ?? 0.001;
  const { link: held, point } = grip;
  const way = ([id, label, to]: (typeof WAYS)[number]) => {
    let move = along(robot, held, point, to), told = false;
    const go = (far: number) => {
      const { positions, stuck } = move(player.positions, far);
      player.hold(positions);
      if (stuck && !told) { told = true; notify(`That's as far as it goes ${label.toLowerCase()} from here.`); }
      showMoment();
    };
    return holdButton(`part-${id}`, `Move ${held} ${label.toLowerCase()}`, { step: () => { move = along(robot, held, point, to); told = false; go(tap); }, glide: (s) => go(s * size * 0.2) }, {}, label);
  };
  const block = h("div", { className: "stack" }, h("h3", {}, "Move a part"),
    h("label", { className: "field" }, viewer ? "Tap a part of the robot, or choose one" : "Part", picker("part", can, held, (link) => { grip = { link, point: middleOf(robot, measures, link) }; render(); })),
    h("div", { className: "ways" }, ...WAYS.map(way)),
    h("p", { className: "soft" }, `Hold a button to keep moving. One tap is ${tap >= 0.01 ? `${tap * 100} cm` : `${tap * 1000} mm`}. Forward and left are the robot's own.`));
  pointOut(block, held);
  return block;
}

function posesSection() {
  if (!session.ctx.joints.length) return h("section", {}, h("h2", {}, "Poses"), h("p", {}, "This robot has no joints with limits, so there is nothing to pose."));
  const shown = () => Object.fromEntries(session.ctx.joints.map((j) => [j.name, tidyShown(j, player.positions[j.name])]));
  return h("section", {}, h("h2", {}, "Poses"), h("p", { className: "soft" }, "Move the robot how you want it, then save the pose to use in your program."),
    h("div", { className: "stack" },
      partSection(),
      h("h3", { className: "gap" }, "Move one joint"),
      ...session.ctx.joints.map((j, i) => {
        const range = shownLimits(j), live = (v: number) => { player.hold({ [j.name]: fromShown(j, v) }); showMoment(); };
        const set = (v: number) => {
          if (!(v >= range.min && v <= range.max)) { showMoment(); throw new Error(`${j.name} goes from ${range.min} to ${range.max} ${unitOf(j)}.`); }
          live(v);
        };
        const row = h("div", { className: "dial" }, h("span", {}, j.name),
          stepper(`hand-${i}`, `${j.name} in ${j.type === "prismatic" ? "metres" : "degrees"}`, angleNow(j), range, j.type === "prismatic" ? 0.005 : 1, { live, set }),
          h("span", { className: "unit" }, unitOf(j)));
        pointOut(row, j.child);
        return row;
      }),
      h("form", {
        className: "row", onsubmit: (e: Event) => {
          e.preventDefault();
          attempt(() => {
            const name = $<HTMLInputElement>("pose-name").value.trim();
            if (!name) throw new Error("Give the pose a name first.");
            const replaced = Object.hasOwn(session.doc.poses, name);
            change((d) => { d.poses = { ...d.poses, [name]: shown() }; });
            $<HTMLInputElement>("pose-name").value = "";
            notify(replaced ? `Updated "${name}".` : `Saved "${name}".`);
          });
        },
      }, h("input", { id: "pose-name", type: "text", placeholder: "Pose name", "aria-label": "Pose name", maxlength: 40, style: "flex:1;width:auto" }),
        h("button", { type: "submit", id: "pose-save" }, "Save pose")),
      h("div", { className: "row" }, ...Object.entries(session.doc.poses).map(([name, pose], i) => h("span", { className: "chip" },
        button(`pose-${i}`, name, () => {
          player.hold(Object.fromEntries(session.ctx.joints.map((j) => [j.name, fromShown(j, pose[j.name] ?? 0)])));
          showRobot();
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
        onclick: () => change((d) => { d.steps.push({ id: Math.max(0, ...d.steps.map((x) => x.id)) + 1, snippet: s.id, values: s.defaults(session.ctx) }); newStep = true; }),
      }, h("b", {}, icon("plus"), s.title), h("span", {}, s.blurb))),
      unfit.length > 0 && h("details", {}, h("summary", {}, `${count(unfit.length, "snippet")} this robot can't use`),
        h("ul", {}, ...unfit.map((s) => h("li", {}, `${s.title}: ${s.unfit(session.ctx)}`)))),
      h("label", { className: "check" }, h("input", { id: "repeat", type: "checkbox", checked: session.doc.repeat, onchange: (e: Event) => change((d) => { d.repeat = (e.target as HTMLInputElement).checked; }) }), "Repeat until stopped"),
      h("label", { className: "slider" }, h("span", {}, "Top speed, as a share of each joint's limit"), out, speed),
      h("p", { className: "soft" }, "Moves that would go faster than this take longer instead."),
      session.wheels?.skids && h("p", { className: "soft" }, "This robot skids to turn, so a real one turns less far than it does here.")));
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
        { className: "main", disabled: blocked || !session.canMove }),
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
  if (browsing && tab === "robot") return null;
  const next = TABS[TABS.findIndex(([id]) => id === tab) + 1];
  return next ? h("section", { className: "next" }, button("next", `Next: ${next[1]}`, () => open(next[0]))) : null;
}

// Redrawing replaces the panel's elements. Wait until a click in progress has landed, or
// leaving a number box by pressing a button would remove that button before it's released.
let pointerDown = false, queued = false, toTop = false, newStep = false;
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
  const coming = fetching;
  $("loading").replaceChildren(...(coming ? [h("span", { id: "fetched", role: "status" }, arrived(coming)), button("fetch-stop", "Cancel", () => { fetching = null; render(); })] : []));
  const sections = [...{
    robot: () => (browsing ? [librarySection()] : robotTab()), poses: () => [posesSection()],
    program: () => [programSection(found)], export: () => [exportSection(found)],
  }[tab](), nextButton()];
  drawTabs(found);
  const top = $("panel").scrollTop;
  $("panel").replaceChildren(...sections.filter((s) => s !== null));
  $("panel").scrollTop = toTop ? 0 : top;
  // On a phone the page itself scrolls, under the 3D view and the tabs.
  if (toTop) scrollBy(0, Math.min(0, $("panel").getBoundingClientRect().top - $("tabs").getBoundingClientRect().bottom));
  toTop = false;
  if (newStep) $(`step-${session.doc.steps.length - 1}`)?.scrollIntoView({ block: "nearest", behavior: matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  newStep = false;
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
  document.querySelectorAll("#panel .step[id^=step-]").forEach((el, i) => el.classList.toggle("now", playing && i === step));
}
/** Shows the moment the player is at. */
function showMoment(): void {
  showRobot();
  session.ctx.joints.forEach((j, i) => {
    const box = $<HTMLInputElement>(`hand-${i}`), x = String(angleNow(j));
    if (box) box.value = x;
  });
  transport();
}
function frame(ms: number): void {
  if (!player.playing) return;
  const before = player.now;
  player.advance(Math.min(0.1, (ms - lastFrame) / 1000));
  lastFrame = ms;
  if (player.now < before) viewer?.plan(player.path); // went round again, from somewhere else
  showMoment();
  requestAnimationFrame(frame);
}

// ---------- start ----------

$("whole").onclick = () => viewer?.fit();
$("play").onclick = () => {
  if (player.playing) { player.stop(); return transport(); }
  player.play();
  viewer?.plan(player.path);
  lastFrame = performance.now();
  requestAnimationFrame(frame);
  transport();
};
$("time").oninput = (e) => {
  player.seek(Number((e.target as HTMLInputElement).value));
  viewer?.plan(player.path);
  showMoment();
};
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
  $("whole").hidden = true;
  $("view").append(h("p", {}, "This browser can't show 3D graphics (WebGL). You can still build a program and export it."));
}
if (viewer) viewer.tapped = (link, point) => {
  if (tab !== "poses") return;
  if (!movers(session.robot, link).length) return notify(`${link} can't move: no joint carries it.`);
  grip = { link, point };
  render();
  viewer?.highlight([link]);
};
if (import.meta.env.DEV) Object.assign(window, { portrait: (w: number, h: number) => viewer?.portrait(w, h) }); // for library/pictures.mjs
follow({ robot: "new", resized: false, note: session.welcome });
offered().then((some) => { if (some.length !== real.length) { real = some; render(); } });
const left = realOpen();
if (left && session.missing.length) attempt(() => openReal(left)); // only the robot's text is kept between visits
