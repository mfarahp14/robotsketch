// The snippets library. To add one: write a file like sweep.ts and list it here.
// The form, checks, preview, Python export and tests all pick it up from this list.
import { findTag } from "./find-tag";
import { driveShape, driveStraight, turnOnTheSpot } from "./drive";
import { moveJoint } from "./move-joint";
import { pickAndPlace } from "./pick-and-place";
import { scan } from "./scan";
import { goToPose } from "./go-to-pose";
import { playSequence } from "./play-sequence";
import { sweep } from "./sweep";
import { wait } from "./wait";
import { type Context, type Snippet, type Values, tidyIn } from "./types";

export * from "./types";
export const SNIPPETS: Snippet[] = [goToPose, playSequence, moveJoint, sweep, pickAndPlace, scan, findTag, driveStraight, turnOnTheSpot, driveShape, wait];
export const snippetById = (id: string): Snippet => {
  const s = SNIPPETS.find((x) => x.id === id);
  if (!s) throw new Error(`There's no snippet called "${id}".`);
  return s;
};

/** One filled-in snippet in the user's program. */
export interface Step { id: number; snippet: string; values: Values }

/** Changes one answer. Numbers that go with a joint move to the same part of the new joint's range when another is chosen. */
export function answer(step: Step, key: string, value: Values[string], ctx: Context): void {
  const { fields } = snippetById(step.snippet), before = fields(ctx, step.values), chosen = before.find((f) => f.key === key)?.kind === "joint";
  step.values[key] = value;
  if (!chosen) return;
  for (const f of fields(ctx, step.values)) {
    const was = before.find((b) => b.key === f.key), v = step.values[f.key];
    if (f.kind !== "number" || was?.kind !== "number" || typeof v !== "number" || (f.min === was.min && f.max === was.max)) continue;
    const part = was.max > was.min && Number.isFinite(was.max - was.min) ? Math.min(1, Math.max(0, (v - was.min) / (was.max - was.min))) : 0.5;
    step.values[f.key] = tidyIn(f, f.min + (f.max - f.min) * part);
  }
}

/** Brings numbers within what the form allows. */
export function withinFields(snippet: string, values: Values, ctx: Context): Values {
  const out = { ...values };
  for (const f of snippetById(snippet).fields(ctx, values)) { const v = values[f.key]; if (f.kind === "number" && typeof v === "number") out[f.key] = Math.min(f.max, Math.max(f.min, v)); }
  return out;
}

/** Something wrong with a step, in words to show next to it, and the answer it's about unless the whole snippet is at fault. */
export interface Problem { says: string; key?: string }
/** What's wrong with a step's answers. Empty means it can run. */
export function wrongAnswers(step: Step, ctx: Context): Problem[] {
  const s = snippetById(step.snippet), unfit = s.unfit(ctx), out: Problem[] = [];
  if (unfit) return [{ says: unfit }];
  for (const f of s.fields(ctx, step.values)) {
    const v = step.values[f.key], add = (says: string) => out.push({ says, key: f.key });
    if (f.kind === "joint" && !ctx.joints.some((j) => j.name === v)) add(`This robot has no joint called "${v}".`);
    else if (f.kind === "joint" && f.only && !f.only.includes(v as string)) add(`${v} doesn't turn the camera. Choose another joint.`);
    if (f.kind === "joint" && f.not && v === step.values[f.not]) add(`${f.label}: choose a different joint from the other one.`);
    if (f.kind === "pose" && !ctx.poses[v as string]) add(v ? `There's no saved pose called "${v}".` : "Choose a pose.");
    if (f.kind === "poses") {
      const list = v as string[];
      if (!list.length) add("Add at least one pose.");
      for (const p of new Set(list)) if (!ctx.poses[p]) add(`There's no saved pose called "${p}".`);
    }
    if (f.kind === "number") {
      const unit = f.unit === "°" ? "°" : f.unit && ` ${f.unit}`;
      if (typeof v !== "number" || !Number.isFinite(v)) add(`${f.label}: enter a number.`);
      else if (v < f.min || v > f.max) add(`${f.label}: ${v}${unit} is outside ${f.min} to ${f.max}${unit}.`);
      else if (f.whole && !Number.isInteger(v)) add(`${f.label}: use a whole number.`);
    }
  }
  return out;
}
export const problems = (step: Step, ctx: Context) => wrongAnswers(step, ctx).map((p) => p.says);
