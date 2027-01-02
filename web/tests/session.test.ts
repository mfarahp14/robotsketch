import { describe, expect, it } from "vitest";
import { type Doc, Session, type Store } from "../src/session";
import { standOf } from "../src/stance";
import { box } from "./stl";

const WEIGHT = `<inertial><mass value="1"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.01" iyz="0" izz="0.01"/></inertial>`;
const PART = `${WEIGHT}<visual><geometry><mesh filename="package://p/meshes/part.stl"/></geometry></visual><collision><geometry><box size=".1 .1 .1"/></geometry></collision>`;
const bot = (name: string, limit = `lower="-1" upper="1"`, part = PART) => `<?xml version="1.0"?>\n<robot name="${name}"><link name="base">${part}</link><link name="arm">${part}</link>
<joint name="j" type="revolute"><parent link="base"/><child link="arm"/><axis xyz="0 0 1"/><limit ${limit} effort="5" velocity="1"/></joint></robot>`;
const files = (size: number) => new Map([["bot/meshes/part.stl", box(size, size, size)]]);
const DEGREES = `lower="-90" upper="90"`;

function store(start: Record<string, string> = {}) {
  const held = { ...start };
  const s: Store = { getItem: (k) => held[k] ?? null, setItem: (k, v) => { held[k] = v; } };
  return { s, held, saved: () => JSON.parse(held["robotsketch-v1"]) as Doc };
}
/** The same browser, opened again later, with the saved document changed by `edit`. */
function reopened(from: ReturnType<typeof store>, edit: (d: any) => void = () => {}) {
  const d = from.saved();
  edit(d);
  from.held["robotsketch-v1"] = JSON.stringify(d);
  return new Session(from.s);
}
const rename = (s: Session) => s.change((d) => { d.poses.mine = { j: 10 }; });

describe("history", () => {
  it("keeps each robot with its own 3D files", () => {
    const s = new Session(null), a = files(0.1), b = files(0.2);
    s.openUrdf(bot("a"), a);
    s.openUrdf(bot("b"), b);
    expect(s.undo()).toMatchObject({ robot: "new" });
    expect([s.robot.name, s.assets]).toEqual(["a", a]);
    s.redo();
    expect([s.robot.name, s.assets]).toEqual(["b", b]);
  });
  it("keeps files added later when undoing earlier edits", () => {
    const s = new Session(null);
    s.openUrdf(bot("a"), new Map());
    rename(s);
    expect(s.addFiles(files(0.1)).note).toBe("All 3D files found.");
    s.undo();
    expect(s.robot.name).toBe("a");
    expect(s.missing).toEqual([]);
  });
  it("leaves everything alone when a change fails", () => {
    const s = new Session(null), before = s.doc;
    expect(() => s.openUrdf("<robot", new Map())).toThrow("valid XML");
    expect(() => s.change((d) => { d.source = { kind: "import", xml: "<sdf/>", files: 1 }; })).toThrow("isn't a URDF");
    expect(s.doc).toBe(before);
    expect(s.canUndo).toBe(false);
  });
  it("says what a change did to the robot", () => {
    const s = new Session(null);
    expect(s.change((d) => { d.speed = 1; }).robot).toBe("same");
    expect(s.change((d) => { if (d.source.kind === "preset") d.source.vars.upper = 0.5; }).robot).toBe("edited");
    expect(s.openPreset("pan_tilt").robot).toBe("new");
    expect(s.undo()!.robot).toBe("new");
    expect(s.undo()!.robot).toBe("edited");
  });
});

describe("limits that change", () => {
  const bend = (s: Session, v: number) => s.change((d) => { if (d.source.kind === "preset") d.source.vars.bend = v; });
  it("brings poses and steps back into range, but not answers that were already wrong", () => {
    const s = new Session(null);
    s.change((d) => { const sweep = d.steps.find((x) => x.snippet === "sweep")!; Object.assign(sweep.values, { joint: "elbow", start: -60, end: 999 }); });
    expect(bend(s, 20).note).toContain("adjusted");
    const { values } = s.doc.steps.find((x) => x.snippet === "sweep")!;
    expect([values.start, values.end]).toEqual([-20, 999]);
    expect(Math.abs(s.doc.poses.reach.elbow)).toBeLessThanOrEqual(20);
    expect(s.problems.flat()).toHaveLength(1);
  });
  it("makes an untouched program again after converting degrees", () => {
    const s = new Session(null);
    s.openUrdf(bot("a", DEGREES), files(0.1));
    expect(s.fix("degrees").note).toBe("Limits converted to radians.");
    expect(s.problems.flat()).toEqual([]);
    expect(s.segments.length).toBeGreaterThan(0);
    expect(s.doc.poses).toEqual(new Session(opened(bot("b", `lower="-1.5707963" upper="1.5707963"`))).doc.poses);
  });
  it("keeps a program someone has worked on", () => {
    const s = new Session(null);
    s.openUrdf(bot("a", DEGREES), files(0.1));
    rename(s);
    expect(s.fix("degrees").note).toContain("adjusted");
    expect(s.doc.poses.mine).toEqual({ j: 10 });
    expect(s.problems.flat()).toEqual([]);
  });
  const opened = (xml: string) => { const t = store(); new Session(t.s).openUrdf(xml, files(0.1)); return t.s; };
});

describe("coming back later", () => {
  it("keeps the work when the same robot's folder is added again", () => {
    const t = store(), xml = bot("a", `lower="-1" upper="1"`, PART.replace(WEIGHT, ""));
    const s = new Session(t.s);
    s.openUrdf(xml, files(0.1));
    s.fix(); // the text now differs from the file in the folder
    rename(s);
    const later = reopened(t);
    expect(later.missing).toHaveLength(1);
    expect(later.findings.map((f) => f.id)).toEqual(["files"]); // never a false all-clear
    later.openUrdf(xml, files(0.1));
    expect(later.doc.poses.mine).toEqual({ j: 10 });
    expect([later.missing, later.findings]).toEqual([[], []]);
  });
  it("starts over when a robot with all its files is opened again", () => {
    const s = new Session(null);
    s.openUrdf(bot("a"), files(0.1));
    rename(s);
    s.openUrdf(bot("a"), files(0.1));
    expect(s.doc.poses.mine).toBeUndefined();
  });
  it("fills in what an older save lacks", () => {
    const t = store();
    new Session(t.s).change((d) => { d.speed = 0.8; });
    const s = reopened(t, (d) => {
      delete d.steps.find((x: any) => x.snippet === "play_sequence").values.poses;
      delete d.source.vars.fore;
      d.source.vars.base = 99;
      d.steps.push({ id: 9, snippet: "gone", values: {} });
    });
    expect(s.welcome).toContain("1 step from last time");
    expect(s.problems.flat()).toEqual([]);
    expect(s.doc.speed).toBe(0.8);
    expect(s.doc.source).toMatchObject({ vars: { base: 0.15, fore: 0.25 } });
  });
  it("keeps the camera and the tag, unless they make no sense any more", () => {
    const t = store(), s = new Session(t.s), camera = { link: "hand", way: "y" as const }, tag = { away: 1, left: 30, up: 0.5 };
    s.change((d) => { d.camera = camera; d.tag = tag; });
    expect(reopened(t).doc).toMatchObject({ camera, tag });
    for (const [what, wrong] of [["camera", { link: "gone", way: "y" }], ["camera", { link: "hand", way: "up" }], ["tag", { away: 99, left: 30, up: 0.5 }], ["tag", { away: 1 }], ["tag", null]] as const) {
      const t = store(); new Session(t.s).change((d) => { d.camera = camera; d.tag = tag; });
      expect(reopened(t, (d) => { d[what] = wrong; }).doc[what], JSON.stringify(wrong)).toBeUndefined();
    }
  });
  it("opens saves from before files were tracked", () => {
    const t = store();
    new Session(t.s).openUrdf(bot("a"), files(0.1));
    const s = reopened(t, (d) => { delete d.source.files; });
    expect(s.openUrdf(bot("a"), files(0.1)).note).toBe("All 3D files found.");
  });
  it.each(["nonsense", "null", "[]", "{}", `{"source":{"kind":"preset","id":"gone"}}`, `{"source":{"kind":"import","xml":"<robot"}}`])("survives an unreadable save: %s", (text) => {
    const t = store({ "robotsketch-v1": text }), s = new Session(t.s);
    expect(s.robot.name).toBe("arm");
    expect(s.welcome).toContain("fresh start");
    expect(t.held["robotsketch-unreadable"]).toBe(text);
  });
  it("works where the browser won't store anything", () => {
    const no = () => { throw new Error("denied"); };
    const s = new Session({ getItem: no, setItem: no });
    expect([s.robot.name, s.welcome]).toEqual(["arm", ""]);
  });

  it("plays a repeating program again from where it ended, not from rest", () => {
    const s = new Session(null);
    s.change((d) => { d.repeat = true; });
    const half = s.segments.length / 2, again = s.segments[half];
    expect(again.step).toBe(0);
    expect(again.from).toEqual(s.segments[half - 1].to);
    expect(s.segments[half].start).toBeCloseTo(s.loopFrom!, 9);
    s.change((d) => { d.repeat = false; });
    expect([s.segments.length, s.loopFrom]).toEqual([half, null]);
  });
});

describe("the floor", () => {
  const MASS = `<inertial><mass value="0.2"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.01" iyz="0" izz="0.01"/></inertial>`;
  const rod = (z: number) => `${MASS}<collision><origin xyz="0 0 ${z}"/><geometry><box size="0.05 0.05 0.5"/></geometry></collision>`;
  /** A rod on a hinge, pointing up from a 20 cm block or hanging below it. */
  const hinge = (z: number) => `<robot name="r"><link name="base">${MASS}<collision><origin xyz="0 0 0.1"/><geometry><box size="0.2 0.2 0.2"/></geometry></collision></link><link name="rod">${rod(z)}</link>
    <joint name="j" type="revolute"><origin xyz="0 0.2 0.1"/><parent link="base"/><child link="rod"/><axis xyz="0 1 0"/><limit lower="-3" upper="3" effort="20" velocity="2"/></joint></robot>`;
  it("holds hanging robots high enough to swing, and leaves arms on the ground", () => {
    const s = new Session(null);
    s.openUrdf(hinge(-0.25), new Map(), { fixed: true });
    expect(standOf(s).height).toBeGreaterThanOrEqual(0.4);
    s.openUrdf(hinge(0.25), new Map(), { fixed: true });
    expect(standOf(s).height).toBe(0);
  });
  it("starts robots off clear of it, and points out steps that aren't", () => {
    const s = new Session(null);
    s.openUrdf(hinge(0.25), new Map(), { fixed: true });
    expect(s.doc.steps.length).toBeGreaterThan(0);
    expect(s.low.size).toBe(0);
    const reach = s.doc.poses.reach.j;
    expect(Math.abs(reach)).toBeLessThan(115);
    s.change((d) => { d.poses.reach.j = 170; });
    const at = s.doc.steps.findIndex((x) => x.snippet === "play_sequence");
    expect(s.low.has(at)).toBe(true);
  });
  it("doesn't take a rolling wheel for a part in the floor", () => {
    const s = new Session(null);
    s.openPreset("rover");
    expect(s.doc.steps.map((x) => x.snippet)).toEqual(["drive_shape", "play_sequence", "sweep"]);
    expect(s.low.size).toBe(0);
  });
});

describe("adding a step", () => {
  it("brings the poses it goes to, but never changes one that's there", () => {
    const s = new Session(null), { reach } = s.doc.poses, steps = s.doc.steps.length;
    s.add("play_sequence", { poses: ["reach", "over there"], seconds: 2, times: 1 }, { reach: { elbow: 1 }, "over there": { elbow: 20 }, unused: { elbow: 30 } });
    expect(s.doc.poses).toEqual({ "over there": { elbow: 20 }, home: s.doc.poses.home, reach });
    expect(s.problems.flat()).toEqual([]);
    expect(new Set(s.doc.steps.map((x) => x.id)).size).toBe(steps + 1);
    s.undo(); // both at once
    expect([s.doc.steps.length, Object.keys(s.doc.poses)]).toEqual([steps, ["home", "reach"]]);
  });
});

it("calls a robot what people call it", () => {
  const s = new Session(null);
  expect(s.title).toBe("Arm");
  s.openUrdf(bot("my_first_robot"), files(0.1));
  expect(s.title).toBe("my first robot");
  s.openUrdf(bot("ur5_robot"), files(0.1), { library: "ur5" });
  expect(s.title).toBe("UR5");
});
