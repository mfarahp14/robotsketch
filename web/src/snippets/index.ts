// The snippets library. To add one: write a file like sweep.ts and list it here.
// The form, checks, preview, Python export and tests all pick it up from this list.
import { driveShape, driveStraight, turnOnTheSpot } from "./drive";
import { goToPose } from "./go-to-pose";
import { playSequence } from "./play-sequence";
import { sweep } from "./sweep";
import { wait } from "./wait";
import type { Context, Snippet, Values } from "./types";

export * from "./types";
export const SNIPPETS: Snippet[] = [goToPose, sweep, playSequence, driveStraight, turnOnTheSpot, driveShape, wait];
export const snippetById = (id: string): Snippet => {
  const s = SNIPPETS.find((x) => x.id === id);
  if (!s) throw new Error(`There's no snippet called "${id}".`);
  return s;
};

/** One filled-in snippet in the user's program. */
export interface Step { id: number; snippet: string; values: Values }

/** What's wrong with a step's answers, in words to show next to it. Empty means it can run. */
export function problems(step: Step, ctx: Context): string[] {
  const s = snippetById(step.snippet);
  const unfit = s.unfit(ctx);
  if (unfit) return [unfit];
  const out: string[] = [];
  for (const f of s.fields(ctx, step.values)) {
    const v = step.values[f.key];
    if (f.kind === "joint" && !ctx.joints.some((j) => j.name === v)) out.push(`This robot has no joint called "${v}".`);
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
