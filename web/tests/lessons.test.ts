// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { CALLS, Example, addressOf, callsIn, lessonAt } from "../src/lesson";
import { PRESETS } from "../src/presets";
import robotPy from "../src/ros/robot.py?raw";
import { Session } from "../src/session";
import { SNIPPETS, shownLimits, snippetById } from "../src/snippets";

const open = (id: string) => { const s = new Session(null); s.openPreset(id); return s; };
/** Robots that not every snippet suits: names in the way, one joint, no joints, wheels only, no pose but the one it starts in. */
function odd(): Session[] {
  const link = (n: string) => `<link name="${n}"/>`, joint = (name: string, parent: string, child: string, limit: string) =>
    `<joint name="${name}" type="revolute"><parent link="${parent}"/><child link="${child}"/><axis xyz="0 0 1"/><limit ${limit} velocity="0.01" effort="1"/></joint>`;
  const imported = (xml: string) => { const s = new Session(null); s.openUrdf(xml, new Map()); return s; };
  const wheelsOnly = open("rover"), still = open("arm");
  wheelsOnly.openUrdf(wheelsOnly.robot.xml.replace(/<joint name="look" type="revolute">/, '<joint name="look" type="fixed">'), new Map());
  still.change((d) => { d.poses = { home: d.poses.home }; d.steps = []; });
  return [
    imported(`<robot name="slow">${link("a")}${link("b")}${joint("it's &quot;odd&quot;", "a", "b", 'lower="0.50001" upper="0.9"')}</robot>`),
    imported(`<robot name="stone">${link("a")}</robot>`), wheelsOnly, still,
  ];
}
const robots = () => [...PRESETS.map((p) => open(p.id)), ...odd()];

describe.each(SNIPPETS)("the lesson on $id", (snippet) => {
  const { lesson, python } = snippet;

  it("explains Python that's really there, in order", () => {
    let at = 0;
    for (const [piece] of lesson.code) { const found = python.source.indexOf(piece, at); expect(found, piece).toBeGreaterThanOrEqual(0); at = found + piece.length; }
    for (const call of callsIn(python.source)) { expect(CALLS[call], call).toBeTruthy(); expect(robotPy).toContain(`def ${call}(self`); }
  });
  it("has code marked up properly", () => {
    const words = [lesson.use, ...lesson.how, ...lesson.code.map((x) => x[1]), ...lesson.trouble.flat(), ...lesson.tasks.flatMap((t) => [t.ask, typeof t.see === "string" ? t.see : ""])];
    for (const text of words) { expect(text.split("`").length % 2, text).toBe(1); expect(text.trim()).toBe(text); }
  });
  it("can be shown on the robot it names", () => {
    const e = new Example(snippet, open(lesson.on)), { poses } = lesson;
    expect(e.why).toBe("");
    expect(e.tasks.length).toBeGreaterThan(0);
    for (const pose of Object.values(poses ?? {})) for (const [name, at] of Object.entries(pose)) { // whatever that robot is made like later on
      const { min, max } = shownLimits(e.ctx.joints.find((j) => j.name === name)!);
      expect(at).toBeGreaterThanOrEqual(min); expect(at).toBeLessThanOrEqual(max);
    }
  });
  it("has no task that no robot can do", () => {
    const asked = new Set(robots().flatMap((s) => new Example(snippet, s).tasks.map((t) => t.ask)));
    expect([...asked].sort()).toEqual(lesson.tasks.map((t) => t.ask).sort());
  });
  it("plays on any robot, and so does everything it asks you to try", () => {
    for (const session of robots()) {
      const was = JSON.stringify([session.doc, session.canUndo]), e = new Example(snippet, session), first = JSON.stringify(e.step.values);
      expect(e.session === session).toBe(!e.why);
      expect(e.moves.length).toBeGreaterThan(0);
      expect(e.moves.filter((m) => m.late), session.robot.name).toEqual([]);
      expect(e.low.size).toBe(0);
      expect(e.player.total).toBeLessThanOrEqual(60);
      expect(e.moves.filter((m) => m.says.startsWith("Stays where it is")), session.robot.name).toEqual([]);
      for (const { ask, see, values } of e.tasks) {
        e.fill(values);
        expect(e.problems.flat(), `${session.robot.name}: ${ask}`).toEqual([]);
        expect(e.low.size).toBe(0);
        expect(see).toBeTruthy();
        expect(JSON.stringify(e.step.values), `${session.robot.name}: ${ask}`).not.toBe(first);
      }
      expect(JSON.stringify([session.doc, session.canUndo])).toBe(was);
    }
  });
  it("has an address of its own", () => {
    expect(addressOf(snippet.id)).toMatch(/^#learn(-[a-z]+)+$/);
    expect(lessonAt(addressOf(snippet.id))).toBe(snippet.id);
  });
});

describe("an example", () => {
  it("knows which line of Python makes each move", () => {
    const runs = SNIPPETS.flatMap((s) => {
      const e = new Example(s, open("arm")), { name, source, args } = s.python;
      const run = () => ({ name, source, args: args(e.step.values), poses: e.ctx.poses, stops: e.moves.length - 1, lines: e.moves.filter((m) => e.steps[m.step] === e.step).map((m) => m.line) });
      return [run(), ...e.tasks.map((t) => { e.fill(t.values); return run(); })];
    });
    const code = `
import json, sys
class Robot:
    def __init__(self, run): self.run, self.lines = run, []
    def pose(self, name): return self.run["poses"][name]
    def note(self, *_):
        at = sys._getframe(1)
        while at.f_code.co_name != self.run["name"]: at = at.f_back
        self.lines.append(at.f_lineno - 1)
    def sees_tag(self): return len(self.lines) == self.run["stops"]
    move_to = drive = turn = wait = face_tag = note
out = []
for run in json.load(sys.stdin):
    scope, robot = {}, Robot(run)
    exec(run["source"], scope)
    scope[run["name"]](robot, **run["args"])
    out.append(robot.lines)
print(json.dumps(out))`;
    expect(runs.map((r) => r.lines)).toEqual(JSON.parse(execFileSync("python3", ["-c", code], { input: JSON.stringify(runs), encoding: "utf8" })));
  });
  it("says in words what the robot does", () => {
    const on = (robot: string, snippet: string) => new Example(snippetById(snippet), open(robot));
    const says = (e: Example) => e.moves.map((m) => m.says);
    expect(says(on("arm", "sweep"))[0]).toMatch(/^shoulder to −\d+°$/);
    expect(says(on("rover", "drive"))).toEqual(["Rolls 0.5 m forwards"]);
    expect(says(on("rover", "turn"))).toEqual(["Turns 90° to the left"]);
    expect(says(on("arm", "wait"))[1]).toBe("Holds still");
    const e = on("arm", "go_to_pose");
    e.fill({ seconds: 0.1 });
    expect(e.moves[0]).toMatchObject({ asked: 0.1, late: true });
  });
  it("follows the robot that's open", () => {
    const s = open("arm"), e = new Example(snippetById("sweep"), s);
    e.answer("times", 3);
    expect(e.follow(false)).toBe(e); // the answers stay
    s.openPreset("pan_tilt");
    const next = e.follow(true);
    expect([next.problems.flat(), next.moves.length > 0, next.ctx.joints.map((j) => j.name)]).toEqual([[], true, s.ctx.joints.map((j) => j.name)]);
    const drive = new Example(snippetById("drive"), s);
    expect(drive.why).not.toBe("");
    s.openPreset("rover");
    expect(drive.follow(false)).toMatchObject({ why: "", session: s }); // it can show it itself now
  });
  it("stops when an answer is wrong, and says what's wrong", () => {
    const e = new Example(snippetById("sweep"), open("arm"));
    e.player.play();
    e.answer("end", 999);
    expect([e.player.playing, e.moves, e.problems.flat().length]).toEqual([false, [], 1]);
    e.fill({});
    expect(e.moves.length).toBeGreaterThan(0);
  });
  it("keeps a borrowed robot for itself", () => {
    const arm = open("arm"), e = new Example(snippetById("drive"), arm);
    expect([e.why, e.session.robot.name]).toEqual(["It has no wheels.", "rover"]);
    expect(new Example(snippetById("turn"), arm).session).toBe(e.session);
    expect(new Example(snippetById("pick_and_place"), open("rover")).ctx.poses).toHaveProperty("tray");
    expect(new Example(snippetById("sweep"), open("slide_gripper")).ctx.poses).not.toHaveProperty("tray");
  });
});
