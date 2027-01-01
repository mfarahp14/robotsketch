// The snippets library. To add one: write a file like sweep.ts and list it here.
// The form, checks, preview, Python export and tests all pick it up from this list.
import { driveShape, driveStraight, turnOnTheSpot } from "./drive";
import { moveJoint } from "./move-joint";
import { pickAndPlace } from "./pick-and-place";
import { scan } from "./scan";
import { goToPose } from "./go-to-pose";
import { playSequence } from "./play-sequence";
import { sweep } from "./sweep";
import { wait } from "./wait";
import type { Context, Snippet, Values } from "./types";

export * from "./types";
export const SNIPPETS: Snippet[] = [goToPose, playSequence, moveJoint, sweep, pickAndPlace, scan, driveStraight, turnOnTheSpot, driveShape, wait];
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
    const near = f.unit === "m" ? 0.01 : 1, there = f.min + (f.max - f.min) * part;
    step.values[f.key] = Math.min(f.max, Math.max(f.min, Number((Math.round(there / near) * near).toFixed(2)))) || 0;
  }
}

/** What's wrong with a step's answers, in words to show next to it. Empty means it can run. */
export function problems(step: Step, ctx: Context): string[] {
  const s = snippetById(step.snippet);
  const unfit = s.unfit(ctx);
  if (unfit) return [unfit];
  const out: string[] = [];
  for (const f of s.fields(ctx, step.values)) {
    const v = step.values[f.key];
    if (f.kind === "joint" && !ctx.joints.some((j) => j.name === v)) out.push(`This robot has no joint called "${v}".`);
    if (f.kind === "joint" && f.not && v === step.values[f.not]) out.push(`${f.label}: choose a different joint from the other one.`);
    if (f.kind === "pose" && !ctx.poses[v as string]) out.push(v ? `There's no saved pose called "${v}".` : "Choose a pose.");
    if (f.kind === "poses") {
      const list = v as string[];
      if (!list.length) out.push("Add at least one pose.");
      for (const p of new Set(list)) if (!ctx.poses[p]) out.push(`There's no saved pose called "${p}".`);
    }
    if (f.kind === "number") {
      if (typeof v !== "number" || !Number.isFinite(v)) out.push(`${f.label}: enter a number.`);
      else if (v < f.min || v > f.max) out.push(`${f.label}: ${v} is outside ${f.min} to ${f.max}${f.unit && ` ${f.unit}`}.`);
      else if (f.whole && !Number.isInteger(v)) out.push(`${f.label}: use a whole number.`);
    }
  }
  return out;
}
