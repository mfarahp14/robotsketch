import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { findAsset } from "../src/assets";
import { safeDuration, sample, timeline } from "../src/motion";
import { PRESETS, defaultsOf } from "../src/presets";
import { starterPoses, starterSteps } from "../src/project";
import { drivenJoints, forwardKinematics, fromShown, parseUrdf } from "../src/robot";
import { SNIPPETS, problems, snippetById } from "../src/snippets";
import fixture from "./fk-fixture.json";

const urdf = (body: string) => `<robot name="t">${body}</robot>`;
const L = (...names: string[]) => names.map((n) => `<link name="${n}"/>`).join("");
const J = (name: string, parent: string, child: string, type = "revolute", extra = `<limit lower="-1" upper="1" velocity="1" effort="1"/>`) =>
  `<joint name="${name}" type="${type}"><parent link="${parent}"/><child link="${child}"/>${extra}</joint>`;

describe("kinematics", () => {
  it("matches the Python library", () => {
    const lim = `<limit lower="-3" upper="3" velocity="1" effort="1"/>`;
    const robot = parseUrdf(urdf(L("base", "a", "b", "c", "ee") +
      J("j1", "base", "a", "revolute", `<axis xyz="0 0 1"/>${lim}`) +
      J("j2", "a", "b", "revolute", `<origin xyz="0.1 0 0.4"/><axis xyz="0 1 0"/>${lim}`) +
      J("j3", "b", "c", "prismatic", `<origin xyz="0.3 0.05 0"/><axis xyz="1 0 0"/>${lim}`) +
      J("tip", "c", "ee", "fixed", `<origin xyz="0.1 -0.05 -0.1"/>`)));
    for (const { q, points } of fixture) {
      const fk = forwardKinematics(robot, { j1: q[0], j2: q[1], j3: q[2] });
      ["a", "b", "c", "ee"].forEach((link, i) => {
        // The library reports joint origins after their own motion, as link frames are here.
        const p = new Vector3().setFromMatrixPosition(fk.get(link)!).toArray();
        points[i].forEach((v, k) => expect(p[k]).toBeCloseTo(v, 9));
      });
    }
  });
  it("applies rpy as yaw, pitch, roll", () => {
    const r = parseUrdf(urdf(L("a", "b") + J("j", "a", "b", "fixed", `<origin rpy="1.5707963 0 1.5707963"/>`)));
    const y = new Vector3(0, 1, 0).transformDirection(forwardKinematics(r, {}).get("b")!);
    expect(y.z).toBeCloseTo(1, 5); // roll first takes y to z, and yaw leaves z alone
  });
  it("moves copied joints with their source", () => {
    const r = parseUrdf(PRESETS[2].urdf(defaultsOf(PRESETS[2])));
    const fk = forwardKinematics(r, { grip: 0.03 });
    const y = (l: string) => new Vector3().setFromMatrixPosition(fk.get(l)!).y;
    expect(y("left_jaw")).toBeCloseTo(0.04);
    expect(y("right_jaw")).toBeCloseTo(-0.04);
    expect(drivenJoints(r).map((j) => j.name)).toEqual(["slide", "grip"]);
  });
});

describe("reading URDFs", () => {
  it.each([
    ["<robot", "isn't valid XML"],
    ["<sdf/>", "isn't a URDF"],
    [`<robot name="x" xmlns:xacro="http://x"><xacro:include filename="a"/></robot>`, "Xacro"],
    [urdf(L("a", "b")), "separate pieces"],
    [urdf(L("a", "b") + J("j", "a", "b") + J("k", "b", "a")), "form a loop"],
    [urdf(L("r", "a", "b") + J("j", "a", "b") + J("k", "b", "a")), "form a loop"],
    [urdf(L("a", "b") + J("j", "a", "zzz")), `"zzz" that doesn't exist`],
    [urdf(L("a", "a")), "both called"],
    [urdf(L("a", "b") + J("j", "a", "b", "revolute", `<axis xyz="0 0 0"/>`)), "zero length"],
    [urdf(L("a", "b") + J("j", "a", "b", "revolute", `<limit lower="x" upper="1"/>`)), "not a number"],
  ])("explains what's wrong: %#", (xml, message) => expect(() => parseUrdf(xml)).toThrow(message));

  it("puts up with a faulty XML header, and says where a real mistake is", () => {
    const good = urdf(L("a"));
    for (const head of [`<?xml version="0.0" ?>\n`, `\n\n<?xml version="1.0"?>\n`]) expect(parseUrdf(head + good).xml).toBe(good);
    expect(() => parseUrdf(`<robot name="t">\n<link name="a"/>\n<link name=b/>\n</robot>`)).toThrow("near line 3");
  });

  it("finds meshes by the end of their path", () => {
    const files = new Map(["bot/visual/arm.stl", "bot/collision/arm.stl"].map((p) => [p, new Uint8Array()]));
    expect(findAsset(files, "package://some_pkg/collision/arm.stl")).toBe("bot/collision/arm.stl");
    expect(findAsset(files, "../visual/arm.stl")).toBe("bot/visual/arm.stl");
    expect(findAsset(files, "leg.stl")).toBeNull();
  });
});

describe("motion", () => {
  const robot = parseUrdf(PRESETS[0].urdf(defaultsOf(PRESETS[0])));
  it("slows moves that are too fast", () => {
    const joints = drivenJoints(robot);
    const zero = { base_turn: 0, shoulder: 0, elbow: 0 };
    const to = { ...zero, elbow: fromShown(joints[2], 90) };
    expect(safeDuration(joints, zero, to, 0.1, 0.5)).toBeCloseTo(3); // 90 degrees at 45 deg/s, x1.5
    expect(safeDuration(joints, zero, to, 10, 0.5)).toBe(10);
  });
  it("never exceeds a joint's speed while playing", () => {
    const segs = timeline(robot, [[{ targets: { elbow: 90, base_turn: -100 }, seconds: 0.1 }]], 1);
    const limit = drivenJoints(robot)[0].limit.velocity;
    let peak = 0;
    for (let t = 0; t < segs[0].duration; t += 0.01) {
      peak = Math.max(peak, Math.abs(sample(segs, t + 0.001)!.positions.base_turn - sample(segs, t)!.positions.base_turn) / 0.001);
    }
    expect(peak).toBeLessThanOrEqual(limit * 1.001);
    expect(peak).toBeGreaterThan(limit * 0.98);
  });
});

describe.each(PRESETS)("snippets on the $id preset", (preset) => {
  const extremes = [defaultsOf(preset), ...(["min", "max"] as const).map((k) => Object.fromEntries(preset.variables.map((v) => [v.key, v[k]])))];
  it.each(extremes)("work at any size %#", (vars) => {
    const robot = parseUrdf(preset.urdf(vars));
    expect(robot.warnings).toEqual([]);
    const ctx = { joints: drivenJoints(robot), poses: starterPoses(robot) };
    for (const s of SNIPPETS) expect(problems({ id: 1, snippet: s.id, values: s.defaults(ctx) }, ctx)).toEqual([]);
    const segs = timeline(robot, starterSteps(ctx).map((s) => snippetById(s.snippet).plan(s.values, ctx)), 0.5);
    for (const seg of segs) for (const j of ctx.joints) {
      expect(seg.to[j.name]).toBeGreaterThanOrEqual(j.limit.lower - 1e-9);
      expect(seg.to[j.name]).toBeLessThanOrEqual(j.limit.upper + 1e-9);
    }
  });
  it("refuse answers the robot can't do", () => {
    const robot = parseUrdf(preset.urdf(defaultsOf(preset)));
    const ctx = { joints: drivenJoints(robot), poses: starterPoses(robot) };
    const sweep = snippetById("sweep").defaults(ctx);
    const check = (values: object) => problems({ id: 1, snippet: "sweep", values: { ...sweep, ...values } }, ctx).join();
    expect(check({ end: 9999 })).toContain("outside");
    expect(check({ end: NaN })).toContain("enter a number");
    expect(check({ times: 1.5 })).toContain("whole number");
    expect(check({ joint: "nope" })).toContain("no joint");
    expect(problems({ id: 1, snippet: "play_sequence", values: { poses: ["gone"], seconds: 1, times: 1 } }, ctx).join()).toContain("no saved pose");
  });
});
