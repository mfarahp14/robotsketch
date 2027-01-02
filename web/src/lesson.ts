// What a snippet's lesson shows: an example that plays on a robot, and what it makes that robot do, in words.
// The lesson's own text is in the snippet's file. Nothing here draws.
import type { Move, Segment } from "./motion";
import { type Playable, Player } from "./player";
import { unitOf } from "./robot";
import { type Outcome, Session } from "./session";
import { type Context, type Lesson, NOWHERE, SNIPPETS, type Snippet, type Step, type Values, answer, problems, snippetById } from "./snippets";

/** The address of a snippet's lesson within the page, such as #learn-pick-and-place. */
export const addressOf = (id: string) => `#learn-${id.replaceAll("_", "-")}`;
/** The snippet whose lesson has this address, if there is one. */
export const lessonAt = (address: string) => SNIPPETS.find((s) => addressOf(s.id) === address)?.id ?? null;

const MOTION = { name: "joint trajectory controller", url: "https://control.ros.org/jazzy/doc/ros2_controllers/joint_trajectory_controller/doc/userdoc.html" };
const WHEELS = { name: "differential drive controller", url: "https://control.ros.org/jazzy/doc/ros2_controllers/diff_drive_controller/doc/userdoc.html" };
/** What the exported project's `robot` can do, as far as snippets ask it to (see ros/robot.py), and the part of ROS that does it. */
export const CALLS: Record<string, { does: string; ros?: typeof MOTION }> = {
  move_to: { does: "Sends joints to new positions and waits until they arrive. Joints it isn't told about stay where they are.", ros: MOTION },
  pose: { does: "Looks up a saved pose. Your poses travel with the project, in `config/settings.yaml`." },
  drive: { does: "Rolls straight ahead this many metres, and waits until the robot is there.", ros: WHEELS },
  turn: { does: "Turns on the spot this many degrees, and waits until the robot has turned.", ros: WHEELS },
  wait: { does: "Holds still for this many seconds, then carries on." },
};
/** The calls of `robot` in a piece of Python, each once, in the order they come. */
export const callsIn = (python: string) => [...new Set([...python.matchAll(/\brobot\.(\w+)\(/g)].map((m) => m[1]))];

/**
 * The line of a snippet's Python that makes each of its moves, counted from 0. Snippets make some moves once and then others
 * over and over in a loop, and may travel by way of a helper of their own. The tests compare this with the Python running.
 */
export function linesOf(python: string, moves: number): number[] {
  const helpers = [...python.matchAll(/^ {4}def (\w+)/gm)].map((m) => m[1]), moving = new RegExp(`^ *(robot\\.(move_to|drive|turn|wait)${helpers.map((x) => `|${x}`).join("")})\\(`);
  const once: number[] = [], again: number[] = [];
  let within = "";
  python.split("\n").forEach((line, i) => {
    within = /^ {4}(\w+)/.exec(line)?.[1] ?? within;
    if (within !== "def" && moving.test(line)) (within === "for" ? again : once).push(i);
  });
  return Array.from({ length: moves }, (_, k) => once[k] ?? again[(k - once.length) % again.length]);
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

/** The example as a program for this robot, or why it can't show one. */
function programFor({ id, unfit, defaults, lesson }: Snippet, { ctx }: Session): Step[] | string {
  const program = unfit(ctx) ?? lesson.example?.(ctx) ?? [[id, defaults(ctx)] as const];
  if (typeof program === "string") return program;
  const steps = program.map(([snippet, values], i) => ({ id: i, snippet, values }));
  return steps.some((s) => problems(s, ctx).length) ? NOWHERE : steps; // starting answers are right as long as there are poses to choose from
}

const tidy = (v: number, places: number) => String(Number(v.toFixed(places))).replace("-", "−");
function inWords({ targets = {}, distance, turn }: Move, { from, to }: Segment, { joints, poses }: Context): string {
  if (distance) return `Rolls ${tidy(Math.abs(distance), 2)} m ${distance < 0 ? "backwards" : "forwards"}`;
  if (turn) return `Turns ${tidy(Math.abs(turn), 1)}° to the ${turn < 0 ? "right" : "left"}`;
  const asked = joints.filter((j) => j.name in targets);
  if (!asked.length) return "Holds still";
  if (asked.every((j) => from[j.name] === to[j.name])) return "Stays where it is: it's already there";
  if (asked.length <= 3) return asked.map((j) => `${j.name} to ${tidy(targets[j.name], j.type === "prismatic" ? 3 : 1)}${unitOf(j) === "m" ? " m" : "°"}`).join(", ");
  const pose = Object.keys(poses).find((name) => asked.every((j) => poses[name][j.name] === targets[j.name]));
  return pose ? `${asked.length} joints go to “${pose}”` : `${asked.length} joints move together`;
}

/** One move of an example: what the robot does, how long it takes and was asked to take, and the line of the snippet's Python behind it, if it's the snippet's. */
export interface Made { says: string; step: number; seconds: number; asked: number; /** The robot can't do it in the time asked for. */ late: boolean; line: number | null }

/**
 * A short program to watch and to change, kept apart from the person's own: it's never saved and undo doesn't know it.
 * It plays on the open robot, or on a starting robot if that one can't do it.
 */
export class Example implements Playable, Outcome {
  readonly session: Session;
  /** Why it isn't on the open robot. Empty if it is. */
  readonly why: string;
  readonly steps: Step[];
  readonly player: Player;
  segments: Segment[] = [];
  loopFrom: number | null = null;
  problems: string[][] = [];
  low = new Set<number>();
  /** What the robot does, move by move. Empty while an answer is wrong. */
  moves: Made[] = [];
  /** The answers it began with, which tasks go by. */
  private readonly first: Values;

  constructor(readonly snippet: Snippet, open: Session) {
    const mine = programFor(snippet, open);
    this.why = typeof mine === "string" ? mine : "";
    this.session = this.why ? spareFor(snippet.lesson) : open;
    this.steps = (this.why ? programFor(snippet, this.session) : mine) as Step[]; // every lesson names a starting robot that can do it
    this.pace();
    this.first = structuredClone(this.step.values);
    this.player = new Player(this);
  }

  get ctx() { return this.session.ctx; }
  /** The step that the lesson is about. Any others are there to show what it does. */
  get step(): Step { return this.steps.find((s) => s.snippet === this.snippet.id)!; }

  /** The tasks this robot can do, each with the answers that do it. */
  get tasks(): { ask: string; see: string; values: Values }[] {
    return this.snippet.lesson.tasks.flatMap(({ ask, see, solve }) => { const values = solve(this.first, this.ctx); return values ? [{ ask, see, values }] : []; });
  }

  /** Changes one answer, as the form on the program tab does. */
  answer(key: string, value: Values[string]): void {
    answer(this.step, key, value, this.ctx);
    this.restart();
  }
  /** Goes back to the answers it began with, apart from these. Numbers are kept within what the form allows. */
  fill(values: Values): void {
    const next = { ...structuredClone(this.first), ...values };
    for (const f of this.snippet.fields(this.ctx, next)) { const v = next[f.key]; if (f.kind === "number" && typeof v === "number") next[f.key] = Math.min(f.max, Math.max(f.min, v)); }
    this.step.values = next;
    if (!("seconds" in values)) this.pace();
    this.restart();
  }

  private work(): void {
    Object.assign(this, this.session.rehearse(this.steps));
    const asked = this.segments.length ? this.steps.flatMap((s) => snippetById(s.snippet).plan(s.values, this.ctx)) : [];
    const own = this.segments.filter((x) => this.steps[x.step] === this.step), lines = linesOf(this.snippet.python.source, own.length);
    this.moves = this.segments.map((seg, i) => ({
      says: inWords(asked[i], seg, this.ctx), step: seg.step, seconds: seg.duration, asked: asked[i].seconds, late: seg.duration > asked[i].seconds * 1.001, line: lines[own.indexOf(seg)] ?? null,
    }));
  }
  private restart(): void {
    this.work();
    this.player.follow(false);
    this.player.seek(0);
  }
  /** Gives every step the time this robot needs for it, in half seconds, so that what it does is what the example asks for. */
  private pace(): void {
    this.work();
    const longer = this.steps.map(() => 1);
    for (const m of this.moves) if (m.late) longer[m.step] = Math.max(longer[m.step], m.seconds / m.asked);
    this.steps.forEach((s, i) => { if (longer[i] > 1) s.values.seconds = Math.min(120, Math.ceil((s.values.seconds as number) * longer[i] * 2) / 2); });
    this.work();
  }
}
