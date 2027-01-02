// The open robot and everything that belongs to it: its 3D files, poses, program, history and
// the saved copy. The panel reads from here and sends changes here. Nothing here draws.
import type { Assets } from "./assets";
import { type Finding, checkUp, fixAll } from "./checkup";
import { type Block, blockFor } from "./block";
import { LIBRARY } from "./library";
import { measureMeshes, meshNames } from "./meshes";
import { type Moment, type Segment, timeline, totalTime } from "./motion";
import { PRESETS, type Preset, defaultsOf } from "./presets";
import { contextOf, starterPoses, starterSteps, stepsUnderFloor } from "./project";
import { type Robot, drivenJoints, fromShown, parseUrdf, tidyShown } from "./robot";
import { type Context, type Poses, type Step, type Values, problems, snippetById } from "./snippets";
import { type CameraSpot, type Sight, TAG_RANGE, type TagSpot, sightOf } from "./sight";
import { looksFixed, standOf } from "./stance";
import { type Wheels, drive } from "./wheels";
import { type Measures, boundsOf } from "./solids";

/** Everything undo restores and the browser remembers. */
export interface Doc {
  source:
    | { kind: "preset"; id: string; vars: Record<string, number> }
    /** `files` says which set of 3D files is this robot's. `original` is the text as imported, once a fix has changed it. */
    | { kind: "import"; xml: string; files: number; original?: string; /** Which robot of the library this is. */ library?: string };
  poses: Poses;
  steps: Step[];
  repeat: boolean;
  speed: number;
  /** Whether the base is held still: bolted down, or hung up. */
  fixed: boolean;
  /** The part its camera is on and which way that looks. Left out, it's the camera the robot comes with. */
  camera?: CameraSpot;
  /** Where the tag stands that the camera may look for. Left out, it's where looking around finds it. */
  tag?: TagSpot;
}
/** What a change did, for the view to follow. */
export interface Change {
  /** "filled" means that 3D files it lacked have arrived. */
  robot: "same" | "edited" | "filled" | "new";
  /** The robot's size changed so much that the camera has to move. */
  resized: boolean;
  /** Something the person should hear about. Empty if nothing. */
  note: string;
}
/** What a program makes the robot do. */
export interface Outcome {
  /** The moves of all steps, one after another and timed. Empty while any step has a problem. If the program repeats, it's here twice. */
  segments: Segment[];
  /** Where playing goes back to at the end of a program that repeats. */
  loopFrom: number | null;
  /** What's wrong with each step's answers. */
  problems: string[][];
  /** The steps that would put part of the robot through the floor. */
  low: Set<number>;
  /** What there is to pick up, or why there can't be anything. Null if the program doesn't pick anything up. */
  block: Block | string | null;
  /** What it looks for the tag with. Null if the program doesn't look for it. */
  sight: Sight | null;
  /** Why it's played only once although the program repeats. Null if it isn't so. */
  onceOnly: string | null;
  /** The step that gives up, which ends the program, and why. */
  lost: { step: number; says: string } | null;
}
export type Store = Pick<Storage, "getItem" | "setItem">;
const SAVE_KEY = "robotsketch-v1", UNREADABLE_KEY = "robotsketch-unreadable";
const MOVED = "Poses and steps were adjusted to fit the new limits.";

const presetById = (id: string): Preset => {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`There's no starting robot called "${id}".`);
  return p;
};
const urdfOf = ({ source: s }: Doc) => (s.kind === "import" ? s.xml : presetById(s.id).urdf(s.vars));
const identity = ({ source: s }: Doc) => (s.kind === "import" ? s.files : s.id);
const presetSource = (id: string): Doc["source"] => ({ kind: "preset", id, vars: defaultsOf(presetById(id)) });

/** The poses and steps any robot opens with. */
function starter(robot: Robot, measures: Measures, fixed: boolean): Pick<Doc, "poses" | "steps"> {
  const poses = starterPoses(robot, measures, fixed), ctx = contextOf(robot, poses, measures, fixed), steps = starterSteps(ctx, robot, fixed);
  const moves = steps.map((s) => planOf(s, ctx)), low = stepsUnderFloor(robot, measures, fixed, timeline(robot, moves, 0.5, typeof ctx.wheels === "string" ? null : ctx.wheels));
  return { poses, steps: steps.filter((_, i) => !low.has(i)) };
}
function docFor(source: Doc["source"], files: Assets = new Map(), fixed?: boolean): Doc {
  const d: Doc = { source, poses: {}, steps: [], repeat: false, speed: 0.5, fixed: true };
  const robot = parseUrdf(urdfOf(d));
  d.fixed = fixed ?? looksFixed(robot);
  return Object.assign(d, starter(robot, measureMeshes(robot, files), d.fixed));
}

/** The moves of a step, once it's known where the robot is when it begins. */
const planOf = (s: Step, ctx: Context) => (now: Moment) => snippetById(s.snippet).plan(s.values, ctx, now);

/** Works out what a program makes a robot do. */
function outcomeOf(robot: Robot, measures: Measures, given: Context, { steps, repeat, speed, fixed }: Pick<Doc, "steps" | "repeat" | "speed" | "fixed">): Outcome {
  const wheels = typeof given.wheels === "string" ? null : given.wheels, found = steps.map((s) => problems(s, given)), seeking = steps.findIndex((s) => snippetById(s.snippet).seeks);
  let ctx = given;
  if (typeof ctx.sight !== "string" && seeking > 0 && !found.flat().length) { // what comes before may have left the camera looking elsewhere
    const before = timeline(robot, steps.slice(0, seeking).map((s) => planOf(s, given)), speed, wheels).at(-1);
    if (before) ctx = { ...ctx, sight: ctx.sight.from({ positions: before.to, place: drive(before.place, before.distance, before.turn) }) };
  }
  const moves = found.some((p) => p.length) ? [] : steps.map((s) => planOf(s, ctx));
  const once = timeline(robot, moves, speed, wheels), end = once.at(-1), lost = end?.move.ends ? { step: end.step, says: end.move.ends } : null, twice = repeat && !lost ? timeline(robot, [...moves, ...moves], speed, wheels) : once;
  // A robot that drove away sees the tag from somewhere else each time round, so that can't be shown as the same round over and over. It plays once.
  const astray = seeking >= 0 && !!end && (({ x, y, facing }) => Math.hypot(x, y) > 0.001 || Math.abs(Math.sin(facing / 2)) > 0.001)(drive(end.place, end.distance, end.turn)), loses = twice.at(-1)?.move.ends, again = repeat && !lost && !astray && !loses;
  const onceOnly = !repeat || lost || again ? null : loses ? "Played once here. The next time round it no longer sees the tag, so the robot would stop there." : "Played once here. The robot repeats it, but starts each round from where it has got to, and may lose sight of the tag.";
  // The first pass starts from rest and later ones from wherever the last ended, so they can differ.
  const segments = again ? twice.map((s) => ({ ...s, step: s.step % moves.length })) : once;
  return { segments, loopFrom: again && once.length ? totalTime(once) : null, problems: found, low: stepsUnderFloor(robot, measures, fixed, once), block: blockFor(robot, measures, standOf({ robot, measures, doc: { fixed }, wheels }), steps, segments), sight: typeof ctx.sight !== "string" && seeking >= 0 ? ctx.sight : null, lost, onceOnly };
}

export class Session implements Outcome {
  doc!: Doc;
  robot!: Robot;
  ctx!: Context;
  segments: Segment[] = [];
  loopFrom: number | null = null;
  problems: string[][] = [];
  low = new Set<number>();
  block: Block | string | null = null;
  sight: Sight | null = null;
  lost: Outcome["lost"] = null;
  onceOnly: string | null = null;
  findings: Finding[] = [];
  /** 3D files the robot names that aren't here or can't be read. */
  missing: string[] = [];
  /** Said once, when the saved robot couldn't be opened exactly as it was left. */
  readonly welcome: string;
  /** Whether nothing was saved here before. */
  readonly first: boolean;

  measures: Measures = new Map();
  private files = new Map<number, Assets>(); // by import, so undo always finds the right robot's files
  private past: Doc[] = [];
  private future: Doc[] = [];

  /** Opens the robot that was saved here last, or the arm. */
  constructor(private store: Store | null) {
    const text = this.read();
    this.first = !text;
    let note = "";
    if (text) {
      try {
        const restored = repair(JSON.parse(text));
        this.adopt(restored.doc);
        note = restored.note;
      } catch {
        this.write(UNREADABLE_KEY, text); // kept, so it isn't lost if a later version can read it
        note = "Your last robot couldn't be opened, so here's a fresh start.";
      }
    }
    if (!this.doc) this.adopt(docFor(presetSource("arm")));
    this.welcome = note;
  }

  /** What people call the open robot. */
  get title(): string {
    const s = this.doc.source;
    return s.kind === "preset" ? presetById(s.id).title : LIBRARY.find((r) => r.id === s.library)?.title ?? this.robot.name.replaceAll("_", " ");
  }
  /** The open robot's 3D files. */
  get assets(): Assets { return (this.doc.source.kind === "import" && this.files.get(this.doc.source.files)) || new Map(); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  /** Edits the document. Throws, changing nothing, if the result isn't a valid robot. */
  change(edit: (d: Doc) => void): Change {
    const next = structuredClone(this.doc);
    edit(next);
    const moved = fitToLimits(next, this.robot, this.ctx);
    return { ...this.commit(next), note: moved ? MOVED : "" };
  }
  /** What the robot would be after an edit, without making it. */
  tryOut(edit: (d: Doc) => void): Robot {
    const next = structuredClone(this.doc);
    edit(next);
    return parseUrdf(urdfOf(next));
  }
  /** What another program would make this robot do, with these poses to go to and the tag here. The open one stays as it is. */
  rehearse(steps: Step[], poses = this.ctx.poses, tag: TagSpot | null = null): Outcome {
    return outcomeOf(this.robot, this.measures, { ...this.ctx, poses, sight: this.sightWith(tag) }, { ...this.doc, steps, repeat: false });
  }
  /** Its camera with the tag here, or with null where looking around finds it. */
  sightWith(tag: TagSpot | null): Sight | string {
    if (tag === (this.doc.tag ?? null)) return this.ctx.sight;
    const last = this.lastSight;
    if (last?.ctx === this.ctx && last.tag === tag) return last.sight;
    const sight = sightOf(this.robot, this.measures, standOf(this), this.doc.camera ?? null, tag);
    this.lastSight = { ctx: this.ctx, tag, sight };
    return sight;
  }
  private lastSight: { ctx: Context; tag: TagSpot | null; sight: Sight | string } | null = null;
  /** Adds a step at the end, and any of these poses that it goes to and that aren't saved yet. */
  add(snippet: string, values: Values, poses: Poses = {}): Change {
    const needed = Object.entries(poses).filter(([name]) => Object.values(values).flat().includes(name));
    return this.change((d) => {
      d.poses = { ...Object.fromEntries(needed), ...d.poses };
      d.steps.push({ id: Math.max(0, ...d.steps.map((s) => s.id)) + 1, snippet, values: structuredClone(values) });
    });
  }
  openPreset(id: string): Change { return this.commit(docFor(presetSource(id))); }

  /** Opens an imported robot with the files it came with. If it's the robot that's already open
   *  with files missing, the files are filled in and the work on it is kept. */
  openUrdf(xml: string, files: Assets, known: { library?: string; fixed?: boolean } = {}): Change {
    if (this.isOpen(xml) && this.missing.length) return this.addFiles(files);
    const id = Math.max(Date.now(), ...this.files.keys()) + 1;
    const next = docFor({ kind: "import", xml, files: id, ...(known.library && { library: known.library }) }, files, known.fixed);
    this.files.set(id, files);
    return this.commit(next);
  }
  /** Whether this is the text the open robot was imported from. */
  isOpen(xml: string): boolean {
    const s = this.doc.source;
    return s.kind === "import" && (s.original ?? s.xml) === xml;
  }
  /** Gives the open robot more 3D files. Not a step to undo: the robot itself doesn't change. */
  addFiles(files: Assets): Change {
    if (this.doc.source.kind !== "import") throw new Error("3D files can only be added to an imported robot.");
    this.files.set(this.doc.source.files, new Map([...this.assets, ...files]));
    this.inspect();
    this.adopt(this.doc); // sizes that are known now may reveal wheels
    const n = this.missing.length;
    return { robot: "filled", resized: true, note: n ? `${n} 3D file${n > 1 ? "s are" : " is"} still missing.` : "All 3D files found." };
  }

  /** Applies one check-up fix, or with no id every fix that needs no judgement. */
  fix(id?: string): Change {
    const found = this.findings.length, one = this.findings.find((f) => f.id === id)?.fix;
    if (id && !one) throw new Error("There's nothing to fix there any more.");
    const xml = one ? one.apply() : fixAll(this.robot, this.measures);
    const next = structuredClone(this.doc), s = next.source;
    if (s.kind !== "import") throw new Error("The starting robots have nothing to fix.");
    next.source = { ...s, xml, original: s.original ?? s.xml };
    // An untouched starting program is made again. One someone has worked on is kept, and only brought within limits.
    const untouched = JSON.stringify(starter(this.robot, this.measures, next.fixed)) === JSON.stringify({ poses: next.poses, steps: next.steps });
    let moved = false;
    if (untouched) { const fixed = parseUrdf(xml); Object.assign(next, starter(fixed, measureMeshes(fixed, this.assets), next.fixed)); }
    else moved = fitToLimits(next, this.robot, this.ctx);
    const change = this.commit(next);
    const said = one ? one.done : `${found} found, ${this.findings.length} left. Undo brings the original back.`;
    return { ...change, note: moved ? `${said} ${MOVED}` : said };
  }

  undo(): Change | null { return this.travel(this.past, this.future); }
  redo(): Change | null { return this.travel(this.future, this.past); }

  private travel(from: Doc[], to: Doc[]): Change | null {
    const d = from.at(-1);
    if (!d) return null;
    const before = this.doc, change = this.adopt(d);
    from.pop();
    to.push(before);
    return change;
  }
  private commit(next: Doc): Change {
    const before = this.doc, change = this.adopt(next);
    this.past = [...this.past.slice(-99), before];
    this.future = [];
    const used = new Set([...this.past, this.doc].map(identity));
    for (const id of this.files.keys()) if (!used.has(id)) this.files.delete(id);
    return change;
  }

  /** Makes a document current and brings everything worked out from it up to date. */
  private adopt(next: Doc): Change {
    const before = this.doc as Doc | undefined, size = before ? this.size() : 0;
    const xml = urdfOf(next), isNew = !before || identity(before) !== identity(next);
    const edited = isNew || xml !== urdfOf(before);
    const robot = edited ? parseUrdf(xml) : this.robot;
    const files = (next.source.kind === "import" && this.files.get(next.source.files)) || new Map();
    const measures = edited ? measureMeshes(robot, files) : this.measures;
    const ctx = contextOf(robot, next.poses, measures, next.fixed, next), outcome = outcomeOf(robot, measures, ctx, next);
    // Nothing above changes the session, so a robot that can't be used leaves it as it was.
    Object.assign(this, { doc: next, robot, ctx }, outcome);
    if (edited) this.inspect();
    this.write(SAVE_KEY, JSON.stringify(next));
    const ratio = size && this.size() ? this.size() / size : 1;
    return { robot: isNew ? "new" : edited ? "edited" : "same", resized: ratio > 5 || ratio < 0.2, note: "" };
  }
  private inspect(): void {
    this.measures = measureMeshes(this.robot, this.assets);
    this.missing = [...meshNames(this.robot)].filter((m) => !this.measures.has(m));
    this.findings = checkUp(this.robot, this.measures);
  }
  get wheels(): Wheels | null { return typeof this.ctx.wheels === "string" ? null : this.ctx.wheels; }
  /** Whether there is anything a program could move. */
  get canMove() { return this.ctx.joints.length > 0 || !!this.wheels; }

  /** How far across the biggest part is. */
  private size(): number {
    return Math.max(0, ...this.robot.links.map((l) => { const b = boundsOf(l.shapes, this.measures); return b ? b.min.distanceTo(b.max) : 0; }));
  }

  private read(): string | null { try { return this.store?.getItem(SAVE_KEY) ?? null; } catch { return null; } }
  private write(key: string, text: string): void { try { this.store?.setItem(key, text); } catch { /* private mode or full: carry on unsaved */ } }
}

/** After limits change, brings poses and step answers that used to be allowed back into range.
 *  Answers that were already wrong are left for the person to see. */
function fitToLimits(next: Doc, was: Robot, before: Context): boolean {
  const xml = urdfOf(next);
  if (xml === was.xml) return false;
  const joints = drivenJoints(parseUrdf(xml));
  let moved = false;
  for (const pose of Object.values(next.poses)) for (const j of joints) {
    if (pose[j.name] === undefined) continue;
    const v = tidyShown(j, fromShown(j, pose[j.name]));
    if (Math.abs(v - pose[j.name]) > 1e-9) { pose[j.name] = v; moved = true; }
  }
  for (const step of next.steps) {
    const { fields } = snippetById(step.snippet), old = fields(before, step.values);
    for (const f of fields({ ...before, joints, poses: next.poses }, step.values)) {
      const v = step.values[f.key], o = old.find((x) => x.key === f.key);
      if (f.kind !== "number" || o?.kind !== "number" || typeof v !== "number" || v < o.min || v > o.max) continue;
      const fitted = Math.min(f.max, Math.max(f.min, v));
      if (fitted !== v) { step.values[f.key] = fitted; moved = true; }
    }
  }
  return moved;
}

/** Makes a document saved by any earlier version usable: what's missing or unusable gets its
 *  starting value, and steps whose snippet is gone are dropped. Throws if the robot can't be read. */
function repair(saved: Partial<Doc> | null): { doc: Doc; note: string } {
  let source = saved?.source;
  if (source?.kind === "preset") {
    const vars = source.vars ?? {}, ok = (v: unknown, min: number, max: number) => typeof v === "number" && v >= min && v <= max;
    source = { ...source, vars: Object.fromEntries(presetById(source.id).variables.map((v) => [v.key, ok(vars[v.key], v.min, v.max) ? vars[v.key] : v.value])) };
  } else if (source?.kind === "import") source = { ...source, files: source.files ?? 0 };
  else throw new Error("No robot was saved.");

  const doc = docFor(source);
  const isNumbers = (p: unknown) => !!p && typeof p === "object" && Object.values(p).every((v) => typeof v === "number");
  if (saved!.poses) doc.poses = Object.fromEntries(Object.entries(saved!.poses).filter(([, p]) => isNumbers(p)));
  if (typeof saved!.repeat === "boolean") doc.repeat = saved!.repeat;
  if (typeof saved!.fixed === "boolean") doc.fixed = saved!.fixed;
  const { camera, tag } = saved!, links = parseUrdf(urdfOf(doc)).links;
  if (camera && /^-?[xyz]$/.test(camera.way) && links.some((l) => l.name === camera.link)) doc.camera = camera;
  if (isNumbers(tag) && Object.entries(TAG_RANGE).every(([k, { min, max }]) => { const v = tag![k as keyof TagSpot]; return v >= min && v <= max; })) doc.tag = tag;
  if (saved!.speed! > 0 && saved!.speed! <= 1) doc.speed = saved!.speed!;
  let dropped = 0;
  if (Array.isArray(saved!.steps)) {
    const ctx = contextOf(parseUrdf(urdfOf(doc)), doc.poses, new Map(), doc.fixed, doc);
    const kind = (v: unknown) => (Array.isArray(v) ? "list" : typeof v);
    doc.steps = saved!.steps.flatMap((s, i) => {
      try {
        const snippet = snippetById(s.snippet);
        const values: Values = snippet.defaults(ctx);
        for (const k of Object.keys(values)) if (kind(s.values?.[k]) === kind(values[k])) values[k] = s.values[k];
        return [{ id: i + 1, snippet: s.snippet, values }];
      } catch { dropped++; return []; }
    });
  }
  return { doc, note: dropped ? `${dropped} step${dropped > 1 ? "s" : ""} from last time can't be used any more and ${dropped > 1 ? "were" : "was"} left out.` : "" };
}
