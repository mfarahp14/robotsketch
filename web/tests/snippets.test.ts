// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PRESETS, defaultsOf } from "../src/presets";
import { contextOf, starterPoses } from "../src/project";
import { parseUrdf } from "../src/robot";
import { type Step, answer, problems, shownLimits, snippetById } from "../src/snippets";

const open = (id: string) => { const p = PRESETS.find((x) => x.id === id)!, robot = parseUrdf(p.urdf(defaultsOf(p))); return contextOf(robot, starterPoses(robot), new Map(), true); };
const step = (snippet: string, ctx: ReturnType<typeof open>): Step => ({ id: 1, snippet, values: snippetById(snippet).defaults(ctx) });

describe("answers", () => {
  it("take their numbers along to another joint's range", () => {
    for (const p of PRESETS) {
      const ctx = open(p.id);
      for (const a of ctx.joints) for (const b of ctx.joints) {
        const s = step("sweep", ctx), { min, max } = shownLimits(b);
        answer(s, "joint", a.name, ctx);
        answer(s, "joint", b.name, ctx);
        expect(problems(s, ctx)).toEqual([]);
        expect(Math.abs((s.values.end as number) - (s.values.start as number))).toBeGreaterThan((max - min) * 0.1);
      }
    }
  });
  it("leave numbers alone when the other answers change", () => {
    const ctx = open("arm"), s = step("sweep", ctx), was = { ...s.values };
    answer(s, "seconds", 9, ctx);
    answer(s, "joint", was.joint, ctx);
    expect(s.values).toEqual({ ...was, seconds: 9 });
  });
  it("say when one joint is asked to do two jobs", () => {
    const ctx = open("arm"), s = step("scan", ctx);
    answer(s, "down", s.values.along, ctx);
    expect(problems(s, ctx)).toHaveLength(1);
  });
});

describe("picking up and putting down", () => {
  it("finds the gripper, and keeps it closed on the way", () => {
    const ctx = open("slide_gripper"), s = step("pick_and_place", ctx), moves = snippetById(s.snippet).plan(s.values, ctx), grip = s.values.joint as string;
    expect(grip).toMatch(/jaw|finger|grip/i);
    const asked = moves.map((m) => m.targets![grip]);
    expect(asked.filter((x) => x !== undefined)).toEqual([s.values.open, s.values.closed, s.values.open]);
  });
});
