// What a snippet's lesson shows: an example that plays on a robot, and what it makes that robot do, in words.
// The lesson's own text is in the snippet's file. Nothing here draws.
import { type Move, type Segment, totalTime } from "./motion";
import { type Playable, Player } from "./player";
import { placesOf, unitOf } from "./robot";
import { type Outcome, Session } from "./session";
import { standOf } from "./stance";
import { trace } from "./trace";
import { type Context, LONGEST, type Lesson, type Poses, SNIPPETS, type Scene, type Snippet, type Step, type Timed, type Values, answer, withinFields } from "./snippets";

/** The address of a snippet's lesson within the page, such as #learn-pick-and-place. */
export const addressOf = (id: string) => `#learn-${id.replaceAll("_", "-")}`;
/** The snippet whose lesson has this address, if there is one. */
export const lessonAt = (address: string) => SNIPPETS.find((s) => addressOf(s.id) === address)?.id ?? null;

const MOTION = { name: "joint trajectory controller", url: "https://control.ros.org/jazzy/doc/ros2_controllers/joint_trajectory_controller/doc/userdoc.html" };
const WHEELS = { name: "differential drive controller", url: "https://control.ros.org/jazzy/doc/ros2_controllers/diff_drive_controller/doc/userdoc.html" };
/** What the exported project's `robot` can do, as far as snippets ask it to (see ros/robot.py), and the part of ROS that does it. */
export const CALLS: Record<string, { does: string; /** It takes time: the program waits for it. */ moves: boolean; ros?: typeof MOTION }> = {
  move_to: { does: "Sends joints to new positions and waits until they arrive. Joints it isn't told about stay where they are.", moves: true, ros: MOTION },
  pose: { does: "Looks up a saved pose. Your poses travel with the project, in `config/settings.yaml`.", moves: false },
  drive: { does: "Rolls straight ahead this many metres, and waits until the robot is there.", moves: true, ros: WHEELS },
  turn: { does: "Turns on the spot this many degrees, and waits until the robot has turned.", moves: true, ros: WHEELS },
  wait: { does: "Holds still for this many seconds, then carries on.", moves: true },
};
/** The calls of `robot` in a piece of Python, each once, in the order they come. */
export const callsIn = (python: string) => [...new Set([...python.matchAll(/\brobot\.(\w+)\(/g)].map((m) => m[1]))];

/**
 * The line of a snippet's Python that makes each of its moves, counted from 0. Snippets make some moves once and then others
 * over and over in a loop, and may travel by way of a helper of their own. The tests compare this with the Python running.
 */
function linesOf(python: string, moves: number): number[] {
  const calls = Object.keys(CALLS).filter((name) => CALLS[name].moves).map((name) => `robot\\.${name}`), helpers = [...python.matchAll(/^ {4}def (\w+)/gm)].map((m) => m[1]);
  const moving = new RegExp(`^ *(${[...calls, ...helpers].join("|")})\\(`), once: number[] = [], again: number[] = [];
  let within = "";
  python.split("\n").forEach((line, i) => {
    within = /^ {4}(\w+)/.exec(line)?.[1] ?? within;
    if (within !== "def" && moving.test(line)) (within === "for" ? again : once).push(i);
  });
  return Array.from({ length: moves }, (_, k) => once[k] ?? again[(k - once.length) % again.length]);
}

const tidy = (v: number, places: number) => String(Number(v.toFixed(places))).replace("-", "−");
function inWords({ targets = {}, distance, turn }: Move, { from, to }: Segment, { joints, poses }: Context): string {
  if (distance) return `Rolls ${tidy(Math.abs(distance), 2)} m ${distance < 0 ? "backwards" : "forwards"}`;
  if (turn) return `Turns ${tidy(Math.abs(turn), 1)}° to the ${turn < 0 ? "right" : "left"}`;
  const asked = joints.filter((j) => j.name in targets);
  if (!asked.length) return "Holds still";
  if (asked.every((j) => from[j.name] === to[j.name])) return "Stays where it is: it's already there";
  if (asked.length <= 3) return asked.map((j) => `${j.name} to ${tidy(targets[j.name], placesOf(j))}${unitOf(j) === "m" ? " m" : "°"}`).join(", ");
  const pose = Object.keys(poses).find((name) => asked.every((j) => poses[name][j.name] === targets[j.name]));
  return pose ? `${asked.length} joints go to “${pose}”` : `${asked.length} joints move together`;
}

/** One move of an example. */
export interface ExampleMove extends Timed {
  /** What the robot does. */
  says: string;
  step: number;
  /** The line of the snippet's Python behind it, if it's the snippet's. */
  line: number | null;
}
interface Rehearsal extends Outcome { moves: ExampleMove[] }

/** What these steps make a robot do, with a word for every move. */
function rehearse(snippet: Snippet, session: Session, steps: Step[], poses: Poses): Rehearsal {
  const ctx = { ...session.ctx, poses }, outcome = session.rehearse(steps, poses), { asked, segments } = outcome;
  const own = segments.filter((x) => steps[x.step].snippet === snippet.id), lines = linesOf(snippet.python.source, own.length);
  return { ...outcome, moves: segments.map((seg, i) => ({
    says: inWords(asked[i], seg, ctx), step: seg.step, line: lines[own.indexOf(seg)] ?? null,
    seconds: seg.duration, asked: asked[i].seconds, late: Number(seg.duration.toFixed(1)) > Number(asked[i].seconds.toFixed(1)), // as they're shown
  })) };
}
/** The same steps with the time this robot needs for each, in half seconds, so that what it does is what they ask for. */
function unhurried(session: Session, steps: Step[], poses: Poses): Step[] {
  const { asked, segments } = session.rehearse(steps, poses), longer = steps.map(() => 1);
  segments.forEach((s, i) => { longer[s.step] = Math.max(longer[s.step], s.duration / asked[i].seconds); });
  return steps.map((s, i) => (longer[i] < 1.001 ? s : { ...s, values: { ...s.values, seconds: Math.min(LONGEST, Math.ceil((s.values.seconds as number) * longer[i] * 2) / 2) } }));
}

/** Nobody wants to sit through more than this, in seconds. */
const TOO_LONG = 60;
/** The first of a lesson's scenes that suits this robot, or why there's none. `poses` are those it needs besides the saved ones.
 *  One in which the robot goes somewhere is better than one where a part only turns in place, which you'd hardly see. */
function sceneFor({ id, unfit, defaults, lesson }: Snippet, session: Session): { steps: Step[]; poses: Poses } | string {
  const { ctx } = session, scenes: Scene[] | string = unfit(ctx) ?? lesson.example?.(ctx, session.doc.steps.find((s) => s.snippet === id)?.values) ?? [{ steps: [[id, defaults(ctx)]] }];
  if (typeof scenes === "string") return scenes;
  let why = "", dull: ReturnType<typeof sceneFor> = "";
  for (const scene of scenes) {
    const poses = { ...scene.poses, ...ctx.poses }, first = scene.steps.map(([snippet, values], i) => ({ id: i, snippet, values }));
    const steps = unhurried(session, first, poses), { problems, low, segments } = session.rehearse(steps, poses), long = totalTime(segments);
    const trouble = problems.flat()[0] ?? (low.size ? "It would go through the floor." : long > TOO_LONG ? `It's slow: that would take ${Math.round(long / 60) || 1} minute${long < 90 ? "" : "s"}.` : "");
    if (trouble) { why ||= trouble; continue; }
    const found = { steps, poses: scene.poses ?? {} }, { limbs, way } = trace(session.robot, session.measures, standOf(session), segments);
    if (limbs.length || way) return found;
    dull ||= found;
  }
  return dull || why;
}

/** Robots to show an example on when the open one can't do it. Never saved and never changed, so lessons can share them. */
const spares = new Map<Lesson | string, Session>();
function spareFor(lesson: Lesson): Session {
  const { on, poses } = lesson, key = poses ? lesson : on;
  let s = spares.get(key);
  if (!s) {
    spares.set(key, s = new Session(null));
    s.openPreset(on);
    if (poses) s.change((d) => { d.poses = poses; });
  }
  return s;
}

/**
 * A short program to watch and to change, kept apart from the person's own: it's never saved and undo doesn't know it.
 * It plays on the open robot, or on a starting robot if that one can't do it.
 */
export class Example implements Playable, Rehearsal {
  readonly session: Session;
  /** Why it isn't on the open robot. Empty if it is. */
  readonly why: string;
  readonly steps: Step[];
  readonly player: Player;
  /** The tasks whose answer was asked for. */
  readonly told = new Set<number>();
  asked: Move[] = [];
  segments: Segment[] = [];
  loopFrom: number | null = null;
  problems: string[][] = [];
  low = new Set<number>();
  /** What the robot does, move by move. Empty while an answer is wrong. */
  moves: ExampleMove[] = [];
  /** Poses it goes to that aren't saved for this robot. */
  readonly extra: Poses;
  /** The answers it began with, which tasks go by. */
  private readonly first: Values;

  constructor(readonly snippet: Snippet, private open: Session) {
    const mine = sceneFor(snippet, open);
    this.why = typeof mine === "string" ? mine : "";
    this.session = this.why ? spareFor(snippet.lesson) : open;
    const { steps, poses } = (this.why ? sceneFor(snippet, this.session) : mine) as Exclude<typeof mine, string>; // every lesson names a starting robot that can do it
    this.steps = steps;
    this.extra = poses;
    this.first = structuredClone(this.step.values);
    this.work();
    this.player = new Player(this);
  }

  /** The move being made, or null before the start and after the end. */
  get now(): number | null { const { now, total, move } = this.player; return now < total ? move : null; }
  get ctx(): Context { return { ...this.session.ctx, poses: this.poses }; }
  private get poses(): Poses { return { ...this.extra, ...this.session.ctx.poses }; }
  /** The step that the lesson is about. Any others are there to show what it does. */
  get step(): Step { return this.steps.find((s) => s.snippet === this.snippet.id)!; }

  private known: { ask: string; see: string; values: Values }[] | null = null;
  /** The tasks this robot can do, each with the answers that do it. */
  get tasks() {
    return this.known ??= this.snippet.lesson.tasks.flatMap(({ ask, see, solve }) => {
      for (const values of solve(this.first, this.ctx)) {
        if (Object.entries(values).every(([key, v]) => String(v) === String(this.first[key]))) continue; // that's what it does already
        const { problems, low, moves } = rehearse(this.snippet, this.session, this.with(values), this.poses), says = typeof see === "string" ? see : see(moves);
        if (!problems.flat().length && !low.size && says) return [{ ask, see: says, values }];
      }
      return [];
    });
  }

  /** Changes one answer, as the form on the program tab does. */
  answer(key: string, value: Values[string]): void {
    answer(this.step, key, value, this.ctx);
    this.restart();
  }
  /** Goes back to the answers it began with, apart from these. */
  fill(values: Values): void {
    this.steps.splice(0, this.steps.length, ...this.with(values));
    this.restart();
  }
  /** Takes in a change to the open robot, such as 3D files that arrived. The answers stay, unless another robot has to show it now. */
  follow(): Example {
    this.known = null;
    if ((typeof sceneFor(this.snippet, this.open) === "string") !== !!this.why) return new Example(this.snippet, this.open);
    this.work();
    this.player.follow(false);
    return this;
  }

  /** The steps with other answers, kept within what the form allows, and with time enough for them unless they're about time. */
  private with(values: Values): Step[] {
    const next = withinFields(this.snippet.id, { ...structuredClone(this.first), ...values }, this.ctx), steps = this.steps.map((s) => (s === this.step ? { ...s, values: next } : s));
    return "seconds" in values ? steps : unhurried(this.session, steps, this.poses);
  }
  private work(): void { Object.assign(this, rehearse(this.snippet, this.session, this.steps, this.poses)); }
  private restart(): void {
    this.work();
    this.player.follow(false);
    this.player.seek(0);
  }
}
