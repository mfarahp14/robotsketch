// The first tab: choosing a robot, importing one or opening a real one, its check-up and its variables.
import type { Assets } from "../assets";
import { $, attempt, button, count, h, notify, stepper, whileUsed } from "../dom";
import { readFiles } from "../files";
import { icon } from "../icons";
import { KINDS, LIBRARY, type RealRobot, download, offered } from "../library";
import { rangeChanged, rangeMark, sizeMark } from "../marks";
import { PRESETS, type Variable } from "../presets";
import { type Way, cameraParts, outwards, ownCamera, waysOf } from "../sight";
import { standOf, twoLegged } from "../stance";
import type { App } from "./app";

/** One picture out of a sheet of them, which has ten to a row (library/pictures.mjs). */
const shot = (i: number, of: number) => h("span", { className: "shot", style: `background-size:${Math.min(10, of) * 100}% auto;background-position:${((i % 10) * 100) / (Math.min(10, of) - 1)}% ${(Math.floor(i / 10) * 100) / Math.max(1, Math.ceil(of / 10) - 1)}%` });
const realShot = (r: RealRobot) => shot(LIBRARY.indexOf(r), LIBRARY.length);
/** What the button to the library shows of it. */
const TASTERS = ["go2", "ur5", "g1", "fetch"];

export function robotTab(app: App) {
  const { session, player, follow, change, render } = app;
  let choices: string[] = []; // URDFs to pick from, when a folder holds several
  let chosenFiles: Assets = new Map();
  let real = LIBRARY; // the real robots this copy can open
  let browsing = false; // through the library of real robots
  let fetching: { robot: RealRobot; part: number } | null = null;
  let pointedAt = ""; // the finding whose parts stand out on the robot

  // ---------- importing ----------

  async function openFiles(files: { path: string; file: File }[]): Promise<void> {
    if (!files.length) return;
    const all = await readFiles(files);
    const urdfs = [...all.keys()].filter((p) => /\.urdf$/i.test(p)).sort();
    app.toTop();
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
      const got = await download(robot, (part) => { mine.part = part; if (fetching !== mine || !$("fetched")) return; $("fetched").textContent = arrived(mine); $("loading").style.setProperty("--part", String(part)); });
      if (fetching !== mine) return; // another was chosen meanwhile
      fetching = null;
      browsing = false;
      choices = [];
      app.toTop();
      follow(session.openUrdf(got.xml, got.files, { library: robot.id, fixed: robot.fixed }));
    } finally {
      if (fetching === mine) { fetching = null; render(); }
    }
  }
  const arrived = ({ robot, part }: NonNullable<typeof fetching>) => `Downloading ${robot.title}: ${Math.round(part * 100)}%`;
  const realOpen = () => { const s = session.doc.source; return s.kind === "import" ? LIBRARY.find((r) => r.id === s.library) : undefined; };

  /** An imported robot: what it is, how it's held and what's missing. */
  function importedSection() {
    const s = session.doc.source, known = realOpen();
    if (s.kind !== "import") return null;
    return h("section", {}, h("h2", {}, session.title),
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
    const s = session.doc.source, open = s.kind === "preset" ? PRESETS.find((p) => p.id === s.id) : undefined, tasters = TASTERS.flatMap((id) => real.find((r) => r.id === id) ?? []);
    const browse = () => { browsing = true; app.toTop(); render(); if (matchMedia?.("(pointer: fine)").matches) setTimeout(() => $("find").focus()); /* on a phone that would open the keyboard */ };
    return h("section", {}, h("h2", {}, s.kind === "import" ? "Choose another robot" : "What does your robot look like?"),
      session.first && s.kind === "preset" && h("p", { className: "soft" }, "Start from one of these, or open a real one. Then pose it, program it and take it to ROS 2."),
      choices.length > 1 && h("div", { className: "stack asked" }, h("h3", {}, "Which robot?"), ...choices.map((c, i) => button(`urdf-${i}`, c, () => openUrdf(c)))),
      h("div", { className: "starters" }, ...PRESETS.map((p, i) => h("button", {
        type: "button", id: `preset-${p.id}`, className: "tile", "aria-pressed": p === open, title: p.blurb,
        onclick: () => { if (p === open) return; app.toTop(); follow(session.openPreset(p.id)); },
      }, shot(i, PRESETS.length), h("b", {}, p.title)))),
      h("button", { type: "button", id: "browse", className: "tile wall", onclick: browse }, h("span", { className: "strip" }, ...(tasters.length ? tasters : real.slice(0, 4)).map(realShot)),
        h("b", {}, `Browse ${real.length} real robots`, icon("right"))),
      h("div", { className: "pair" }, button("open-files", "Import URDF", () => $("pick-files").click(), {}, "file"), button("open-folder", "Import folder", () => $("pick-folder").click(), {}, "folder")),
      h("p", { className: "soft hint" }, "A URDF file describes a robot. If yours comes with 3D models, import the whole folder or a zip."));
  }
  /** What's open comes first, unless there's a choice to make. */
  const sections = () => (session.doc.source.kind === "import" && choices.length < 2 ? [importedSection(), checkupSection(), cameraSection(), chooseSection()] : [chooseSection(), importedSection(), checkupSection(), variablesSection(), cameraSection()]);

  let sought = "", soughtKind = "";
  function librarySection() {
    const rows = real.map((r) => {
      const row = h("li", {}, h("button", { type: "button", id: `real-${r.id}`, className: "tile real", "aria-pressed": r === realOpen(), onclick: () => attempt(() => openReal(r)) },
        realShot(r), h("b", {}, r.title), h("span", {}, r.maker ?? ""), h("span", {}, `${count(r.joints, "joint")}, ${(r.bytes / 1e6).toFixed(r.bytes < 1e6 ? 1 : 0)} MB`)));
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
    return h("section", {}, h("div", { className: "row" }, button("browse-back", "Back to your robot", () => { browsing = false; fetching = null; app.toTop(); render(); }, { className: "back" }, "left")),
      h("h2", {}, "Real robots"),
      h("p", { className: "soft" }, "Each comes straight from its maker's own files and has been tested here. Larger ones take a moment to download.",
        real.length < LIBRARY.length && ` This copy comes with ${real.length} of ${LIBRARY.length}, as it can't reach the web. Run the app on your computer to get them all.`),
      h("div", { className: "pair sift" }, find, kinds), none, h("ul", { className: "plain gallery" }, ...rows.map((x) => x.row)));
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
        ...findings.map((f) => h("div", { className: `finding ${f.level}`, id: `finding-${f.id}` },
          h("h3", {}, f.title), h("p", { className: f.level === "breaks" ? "bad" : "soft" }, icon(f.level === "breaks" ? "warn" : "eye"), f.level === "breaks" ? "Breaks simulation" : "Worth a look"),
          h("p", {}, f.why, f.waiting && ` ${f.waiting}`),
          f.names.length > 4 ? h("details", {}, h("summary", {}, `Show all ${f.names.length}`), h("p", { className: "names" }, f.names.join(", "))) : h("p", { className: "names" }, f.names.join(", ")),
          h("div", { className: "row" },
            f.fix && button(`fix-${f.id}`, f.fix.label, () => follow(session.fix(f.id))),
            app.viewer && f.links.length > 0 && button(`point-${f.id}`, pointedAt === f.id ? "Stop showing" : "Show on robot", () => {
              pointedAt = pointedAt === f.id ? "" : f.id;
              app.viewer?.highlight(pointedAt ? f.links : []);
              render();
            }, { "aria-pressed": pointedAt === f.id })),
          f.fix?.note && h("p", { className: "soft" }, f.fix.note))),
        robot.warnings.length > 0 && h("details", {}, h("summary", {}, count(robot.warnings.length, "other note")), h("ul", {}, ...robot.warnings.map((w) => h("li", {}, w))))));
  }

  /** Which part the camera is on, and which way it looks. Using it shows what the camera sees. */
  function cameraSection() {
    const { robot, measures, doc, ctx: { sight } } = session, own = ownCamera(robot), parts = [...new Set([...(own ? [own.link] : []), ...cameraParts(robot)])], spot = doc.camera ?? own;
    if (!parts.length) return null;
    const on = h("select", { id: "camera", onchange: () => { const link = on.value; change((d) => { if (!link || link === own?.link) delete d.camera; else d.camera = { link, way: outwards(robot, measures, link) }; }); } },
      !own && h("option", { value: "" }, "No camera"), ...parts.map((p) => h("option", { value: p }, p === own?.link ? `${p} (its own)` : p)));
    on.value = spot?.link ?? "";
    const way = spot && h("select", { id: "camera-way", onchange: () => change((d) => { d.camera = { link: spot.link, way: way!.value as Way }; }) }, ...waysOf(robot, spot.link).map(([w, name]) => h("option", { value: w }, name)));
    if (way) way.value = spot.way;
    const out = h("section", {}, h("h2", {}, "Where's its camera?"), h("p", { className: "soft" }, "With one, it can look for things. Ways are as the robot stands at rest."),
      h("div", { className: "pair" }, h("div", { className: "field" }, h("label", { for: "camera" }, "On this part"), on), way && h("div", { className: "field" }, h("label", { for: "camera-way" }, "Looking"), way)));
    if (typeof sight !== "string") whileUsed(out, () => { app.viewer?.watch(sight, true); app.moved(); }, () => { app.viewer?.watch(session.sight); app.moved(); });
    return out;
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
      h("div", { className: "dials" }, ...preset.variables.map((v) =>
        variableView(v, s.vars[v.key], (x) => set(v, x)))));
  }

  function variableView(v: Variable, value: number, set: (x: number) => void) {
    const as = (x: number) => session.tryOut((d) => { if (d.source.kind === "preset") d.source.vars[v.key] = x; });
    /** Writes this on the robot: a size beside the part that has it, or the range of a joint. */
    const mark = (x: number, robot = session.robot) => {
      const other = as(x < v.max ? x + v.step : x - v.step), bends = v.unit === "°" && rangeChanged(robot, other);
      app.viewer?.mark(v.unit === "m" ? sizeMark(robot, other, x, `${x} m`) : bends ? rangeMark(robot, session.measures, bends) : null);
    };
    // Only the view changes until the button is let go, so undo takes back the whole change.
    const live = (x: number) => {
      player.stop();
      const robot = as(x);
      app.viewer?.show(robot, session.assets, standOf(session, robot));
      app.viewer?.plan({ times: [], limbs: [], way: null, size: 1 }); // what it will draw changes with it
      mark(x, robot);
      app.moved();
    };
    const row = h("div", { className: "dial" }, h("span", {}, v.label), stepper(`var-${v.key}`, `${v.label} in ${v.unit}`, value, v, v.step, { live, set }), h("span", { className: "unit" }, v.unit));
    whileUsed(row, () => mark(value), () => app.viewer?.mark(null));
    return row;
  }

  offered().then((some) => { if (some.length !== real.length) { real = some; render(); } });
  return {
    openFiles,
    draw: () => (browsing ? [librarySection()] : sections()),
    get browsing() { return browsing; },
    /** Nothing stands out any more: the robot or the tab changed. */
    unpoint() { pointedAt = ""; },
    /** Shown over the robot while another downloads. */
    progress(): Node[] {
      const coming = fetching;
      return coming ? [h("span", { id: "fetched", role: "status" }, arrived(coming)), button("fetch-stop", "Cancel", () => { fetching = null; render(); })] : [];
    },
    /** Fetches the 3D files of a real robot that was open last time: only its text is kept between visits. */
    resume() { const left = realOpen(); if (left && session.missing.length) attempt(() => openReal(left)); },
  };
}
