// What a snippet's lesson shows: an example that plays on a robot, and what it makes that robot do, in words.
// The lesson's own text is in the snippet's file. Nothing here draws.
import { type Segment, totalTime } from "./motion";
import { type Playable, Player } from "./player";
import { tidy, withUnit } from "./robot";
import { type Outcome, Session } from "./session";
import { standOf } from "./stance";
import type { Sight, TagSpot } from "./sight";
import { trace } from "./trace";
import { type Context, LONGEST, type Lesson, type Poses, SNIPPETS, type Scene, type Snippet, type Step, type Timed, type Values, answer, withinFields } from "./snippets";

/** The address of a snippet's lesson within the page, such as #learn-pick-and-place. */
export const addressOf = (id: string) => `#learn-${id.replaceAll("_", "-")}`;
/** The snippet whose lesson has this address, if there is one. */
export const lessonAt = (address: string) => SNIPPETS.find((s) => addressOf(s.id) === address)?.id ?? null;

const MOTION = { name: "joint trajectory controller", url: "https://control.ros.org/jazzy/doc/ros2_controllers/joint_trajectory_controller/doc/userdoc.html" };
const WHEELS = { name: "differential drive controller", url: "https://control.ros.org/jazzy/doc/ros2_controllers/diff_drive_controller/doc/userdoc.html" };
/** What the exported project's `robot` can do, as far as snippets ask it to (see ros/robot.py), and the part of ROS that does it. */
export const CALLS: Record<string, { does: string; /** It takes time: the program waits for it. */ moves: boolean; /** What a move made by it is called, if the move alone doesn't say. */ says?: string; ros?: typeof MOTION }> = {
  move_to: { does: "Sends joints to new positions and waits until they arrive. Joints it isn't told about stay where they are.", moves: true, ros: MOTION },
  pose: { does: "Looks up a saved pose. Your poses travel with the project, in `config/settings.yaml`.", moves: false },
  drive: { does: "Rolls straight ahead this many metres, and waits until the robot is there.", moves: true, ros: WHEELS },
  turn: { does: "Turns on the spot this many degrees, and waits until the robot has turned.", moves: true, ros: WHEELS },
  sees_tag: { does: "Waits for a fresh picture from the camera and says whether the tag is in it: `True` or `False`.", moves: false, ros: { name: "AprilTag detector", url: "https://github.com/christianrauch/apriltag_ros" } },
  face_tag: { does: "Turns the camera so that the tag it just saw is in the middle of the picture. It works out the angles from where the camera saw it.", moves: true, says: "There it is: turns to face the tag", ros: MOTION },
  wait: { does: "Holds still for this many seconds, then carries on.", moves: true },
};
/** The calls of `robot` in a piece of Python, each once, in the order they come. */
export const callsIn = (python: string) => [...new Set([...python.matchAll(/\brobot\.(\w+)\(/g)].map((m) => m[1]))];

/**
 * The line of a snippet's Python that makes each of its moves, counted from 0. Snippets make some moves once and then others
 * over and over in a loop, and may travel by way of a helper of their own. Moves that say which call makes them are found by that.
 * The tests compare this with the Python running.
 */
function linesOf(python: string, moves: Segment[]): number[] {
  const named = new Set(moves.flatMap((m) => m.move.by ?? [])), lines = python.split("\n");
  const calls = Object.keys(CALLS).filter((name) => CALLS[name].moves && !named.has(name)).map((name) => `robot\\.${name}`), helpers = [...python.matchAll(/^ {4}def (\w+)/gm)].map((m) => m[1]);
  const moving = new RegExp(`^ *(${[...calls, ...helpers].join("|")})\\(`), once: number[] = [], again: number[] = [];
  let within = "";
  lines.forEach((line, i) => {
    within = /^ {4}(\w+)/.exec(line)?.[1] ?? within;
    if (within !== "def" && moving.test(line)) (within === "for" ? again : once).push(i);
  });
  return moves.map(({ move: { by } }, k) => (by ? lines.findIndex((l) => l.includes(`robot.${by}(`)) : once[k] ?? again[(k - once.length) % again.length]));
}

function inWords({ from, to, move: { targets = {}, distance, turn, by } }: Segment, { joints, poses }: Context): string {
  const says = by && CALLS[by].says;
  if (says) return says;
  if (distance) return `Rolls ${tidy(Math.abs(distance), 2)} m ${distance < 0 ? "backwards" : "forwards"}`;
  if (turn) return `Turns ${tidy(Math.abs(turn), 1)}° to the ${turn < 0 ? "right" : "left"}`;
  const asked = joints.filter((j) => j.name in targets);
  if (!asked.length) return "Holds still";
  if (asked.every((j) => from[j.name] === to[j.name])) return "Stays where it is: it's already there";
  if (asked.length <= 3) return asked.map((j) => `${j.name} to ${withUnit(j, targets[j.name])}`).join(", ");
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
interface Rehearsal extends Omit<Outcome, "onceOnly"> { moves: ExampleMove[] }

/** What these steps make a robot do, with a word for every move. */
function rehearse(snippet: Snippet, session: Session, steps: Step[], poses: Poses, tag: TagSpot | null): Rehearsal {
  const ctx = { ...session.ctx, poses }, outcome = session.rehearse(steps, poses, tag), { segments } = outcome;
  const own = segments.filter((x) => steps[x.step].snippet === snippet.id), lines = linesOf(snippet.python.source, own);
  return { ...outcome, moves: segments.map((seg) => ({
    says: inWords(seg, ctx), step: seg.step, line: lines[own.indexOf(seg)] ?? null,
    seconds: seg.duration, asked: seg.move.seconds, late: Number(seg.duration.toFixed(1)) > Number(seg.move.seconds.toFixed(1)), // as they're shown
  })) };
}
/** The same steps with the time this robot needs for each, in half seconds, so that what it does is what they ask for. */
function unhurried(session: Session, steps: Step[], poses: Poses): Step[] {
  const { segments } = session.rehearse(steps, poses), longer = steps.map(() => 1);
  for (const s of segments) longer[s.step] = Math.max(longer[s.step], s.duration / s.move.seconds);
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
    const steps = unhurried(session, first, poses), { problems, low, lost, segments } = session.rehearse(steps, poses), long = totalTime(segments);
    const trouble = problems.flat()[0] ?? lost?.says ?? (low.size ? "It would go through the floor." : long > TOO_LONG ? `It's slow: that would take ${Math.round(long / 60) || 1} minute${long < 90 ? "" : "s"}.` : "");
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
  segments: Segment[] = [];
  loopFrom: number | null = null;
  problems: string[][] = [];
  low = new Set<number>();
  block: Outcome["block"] = null;
  sight: Sight | null = null;
  lost: Outcome["lost"] = null;
  /** Where the tag stands in this example, if it was moved. */
  private tag: TagSpot | null = null;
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
        const { problems, low, lost, moves } = rehearse(this.snippet, this.session, this.with(values), this.poses, null), says = typeof see === "string" ? see : see(moves);
        if (!problems.flat().length && !low.size && !lost && says) return [{ ask, see: says, values }];
      }
      return [];
    });
  }

  /** Changes one answer, as the form on the program tab does. */
  answer(key: string, value: Values[string]): void {
    answer(this.step, key, value, this.ctx);
    this.restart();
  }
  /** Puts the tag somewhere else, without changing the answers. */
  moveTag(tag: TagSpot): void {
    this.tag = tag;
    this.restart();
  }
  /** Goes back to the answers it began with, apart from these. */
  fill(values: Values): void {
    this.tag = null;
    this.steps.splice(0, this.steps.length, ...this.with(values));
    this.restart();
  }
  /** Takes in a change to the open robot, such as 3D files that arrived. The answers stay, unless the open robot `isNew` or another one has to show it now. */
  follow(isNew: boolean): Example {
    this.known = null;
    if (isNew || (typeof sceneFor(this.snippet, this.open) === "string") !== !!this.why) return new Example(this.snippet, this.open);
    this.work();
    this.player.follow(false);
    return this;
  }

  /** The steps with other answers, kept within what the form allows, and with time enough for them unless they're about time. */
  private with(values: Values): Step[] {
    const next = withinFields(this.snippet.id, { ...structuredClone(this.first), ...values }, this.ctx), steps = this.steps.map((s) => (s === this.step ? { ...s, values: next } : s));
    return "seconds" in values ? steps : unhurried(this.session, steps, this.poses);
  }
  private work(): void { Object.assign(this, rehearse(this.snippet, this.session, this.steps, this.poses, this.tag)); }
  private restart(): void {
    this.work();
    this.player.follow(false);
    this.player.seek(0);
  }
}
