// @vitest-environment jsdom
import { START } from "../src/wheels";
import { describe, expect, it } from "vitest";
import { PRESETS, defaultsOf } from "../src/presets";
import { contextOf, starterPoses } from "../src/project";
import { parseUrdf } from "../src/robot";
import { type Step, answer, problems, shownLimits, snippetById, wrongAnswers } from "../src/snippets";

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
  it("say which box is wrong, unless the robot can't do any of it", () => {
    const ctx = open("arm"), s = step("sweep", ctx);
    Object.assign(s.values, { end: 999, times: NaN });
    expect(wrongAnswers(s, ctx).map((p) => p.key)).toEqual(["end", "times"]);
    const [all, ...rest] = wrongAnswers({ id: 1, snippet: "drive", values: {} }, ctx);
    expect([all.key, all.says, rest]).toEqual([undefined, snippetById("drive").unfit(ctx), []]);
  });
});

it("starts joints that only slide millimetres with a move you can see", () => {
  const robot = parseUrdf(`<robot name="r"><link name="a"/><link name="b"/><joint name="kick" type="prismatic"><parent link="a"/><child link="b"/><limit lower="0" upper="0.006" velocity="1" effort="1"/></joint></robot>`);
  const poses = starterPoses(robot), ctx = contextOf(robot, poses, new Map(), true), s = step("sweep", ctx);
  expect(poses.reach.kick).toBeCloseTo(0.004, 9);
  expect(s.values.start).not.toBe(s.values.end);
});

describe("picking up and putting down", () => {
  it("finds the gripper, and keeps it closed on the way", () => {
    const ctx = open("slide_gripper"), s = step("pick_and_place", ctx), moves = snippetById(s.snippet).plan(s.values, ctx, { positions: {}, place: START }), grip = s.values.joint as string;
    expect(grip).toMatch(/jaw|finger|grip/i);
    const asked = moves.map((m) => m.targets![grip]);
    expect(asked.filter((x) => x !== undefined)).toEqual([s.values.open, s.values.closed, s.values.open]);
  });
});
