import type { Drawn } from "../icons";
import type { Move, Moment } from "../motion";
import type { Sight } from "../sight";
import type { Wheels } from "../wheels";
import { type DrivenJoint, placesOf, restOf, toShown, unitOf } from "../robot";

/** Saved poses, in degrees and metres. */
export type Poses = Record<string, Record<string, number>>;
export interface Context {
  joints: DrivenJoint[];
  poses: Poses;
  /** The wheels it drives on, or why it has none. */
  wheels: Wheels | string;
  /** Its camera and the tag it may look for, or why it can't look for anything. */
  sight: Sight | string;
}
export type Values = Record<string, string | number | string[]>;

/** One blank in a snippet. The form, the checks and the error messages all come from this. */
export type Field = { key: string; label: string } & (
  | { kind: "joint"; not?: string; only?: string[] } // `not`: the answer that has to be another joint. `only`: the joints that will do
  | { kind: "number"; min: number; max: number; step: number; unit: string; whole?: boolean }
  | { kind: "pose" }
  | { kind: "poses" } // an ordered list
);

export interface Snippet {
  id: string;
  title: string;
  blurb: string;
  icon: Drawn;
  /** Why this robot can't use the snippet, or null if it can. */
  unfit(ctx: Context): string | null;
  defaults(ctx: Context): Values;
  /** May depend on the other answers, e.g. an angle's range follows the chosen joint. */
  fields(ctx: Context, values: Values): Field[];
  /** What the browser plays, beginning with the robot as it is `now`. */
  plan(values: Values, ctx: Context, now: Moment): Move[];
  /** The Python function that does the same on the robot, and how to call it. */
  python: { name: string; source: string; args(values: Values): Record<string, string | number | string[]> };
  /** If it picks something up: which answer names the gripper, how many moves it makes, and which of them close on the thing and let go, counted from 0. */
  holds?: { joint: string; moves: number; closes: number; opens: number };
  /** Whether it looks for the tag. */
  seeks?: boolean;
  lesson: Lesson;
}

/** What a snippet's teaching page says. Words between `backticks` are code. The moves, the Python call and the way to the
 *  next page aren't written here: they're worked out, so they can't go out of date. */
export interface Lesson {
  /** When to reach for this snippet. */
  use: string;
  /** What the robot does, in order. */
  how: string[];
  /** Pieces of the Python and what each means, in the order they come. What `robot` can do is explained once, in lesson.ts. */
  code: [piece: string, means: string][];
  /** Things to try on the example. */
  tasks: Task[];
  /** What people run into, and what to make of it. */
  trouble: [sign: string, answer: string][];
  /** The starting robot that shows it when the open one can't. */
  on: string;
  /** Poses for that robot, where the ones it starts with don't make a good example. */
  poses?: Poses;
  /** What to watch, best first: some would push part of a robot through the floor, or take a slow one all day. Or why this robot can't show
   *  any. Left out, it's one step with the starting answers. `chosen` is what the person answered where their own program uses the snippet. */
  example?(ctx: Context, chosen?: Values): Scene[] | string;
}
/** A short program with the snippet in it once. `poses` are any it needs that aren't saved for this robot. */
export interface Scene { steps: [snippet: string, values: Values][]; poses?: Poses }
export interface Task {
  ask: string;
  /** What to change in the example's answers, best first as above. Empty if this robot doesn't have what it takes. */
  solve(values: Values, ctx: Context): Values[];
  /** What there is to notice, which may depend on what the robot makes of it. Null if there's nothing to see after all. */
  see: string | ((moves: Timed[]) => string | null);
}
/** How long a move takes, and was asked to take. It's late if the robot can't do it in that. */
export interface Timed { seconds: number; asked: number; late: boolean }

/** What to see when a task asks for more speed than there is. */
export const tooFast = (moves: Timed[]) => {
  const late = moves.find((m) => m.late);
  return late ? `No: it takes ${late.seconds.toFixed(1)} seconds. Nothing goes faster than this robot's top speed allows.` : null;
};
/** A scene for each of the first joints, since one that lies near the floor may not have room to move. */
export const withAnyJoint = (ctx: Context, scene: (j: DrivenJoint) => Scene): Scene[] => ctx.joints.slice(0, 8).map(scene);

export const needsJoint = (ctx: Context) => (ctx.joints.length ? null : "It has no joints with limits to move.");

export const needsWheels = (ctx: Context) => (typeof ctx.wheels === "string" ? ctx.wheels : null);

/** The longest a move can be asked to take, in seconds. */
export const LONGEST = 120;
export const seconds = (label: string): Field => ({ key: "seconds", label, kind: "number", min: 0.1, max: LONGEST, step: 0.1, unit: "s" });
export const times = (label: string): Field => ({ key: "times", label, kind: "number", min: 1, max: 1000, step: 1, unit: "×", whole: true });

/** Shown limits, rounded inwards so a typed limit never lands just outside the real one. */
export function shownLimits(j: DrivenJoint): { min: number; max: number; step: number; unit: string } {
  const k = 10 ** placesOf(j);
  return {
    min: Math.ceil(toShown(j, j.limit.lower) * k - 1e-6) / k, max: Math.floor(toShown(j, j.limit.upper) * k + 1e-6) / k,
    step: 1 / k, unit: unitOf(j),
  };
}
export const NO_OTHER_POSE = "It has no saved pose away from where it starts. You can make one on the Poses tab.";
/** The saved poses that aren't where the robot starts, so that going there is something to see. */
export const elsewhere = (ctx: Context) => Object.keys(ctx.poses).filter((name) => ctx.joints.some((j) => {
  const start = toShown(j, restOf(j)), { min, max } = shownLimits(j);
  return Math.abs((ctx.poses[name][j.name] ?? start) - start) > (max - min) * 0.01;
}));
export const byName = (ctx: Context, name: unknown) => ctx.joints.find((j) => j.name === name);
/** The numbers a joint can be at. Any at all, for one that isn't there: that is a problem of its own. */
export const rangeOf = (j: DrivenJoint | undefined) => (j ? shownLimits(j) : { min: -Infinity, max: Infinity, step: 1, unit: "" });
/** A number in this range as tidy as its size allows: whole degrees or centimetres, or finer if it's only a few of those wide. */
export function tidyIn({ min, max, step }: { min: number; max: number; step: number }, v: number): number {
  const rough = step * 10, k = max - min < rough * 10 ? 1 / step : 1 / rough, r = Math.round(v * k) / k;
  return Math.abs(r) < step / 2 ? 0 : Math.min(max, Math.max(min, r));
}
/** A point part-way through a joint's range, as a tidy number. */
export function partWay(j: DrivenJoint, fraction: number): number {
  const range = shownLimits(j);
  return tidyIn(range, range.min + (range.max - range.min) * fraction);
}
