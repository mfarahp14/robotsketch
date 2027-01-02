// The camera: which part it's on, what it sees, and turning to face the tag.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { PRESETS } from "../src/presets";
import { type Positions, drivenJoints, forwardKinematics, fromShown, parseUrdf, toShown } from "../src/robot";
import { rosWorkspace } from "../src/ros/export";
import { tagPdf, tagPng } from "../src/ros/tag";
import { Session } from "../src/session";
import { PATTERN, type Sight, type TagSpot, cameraParts, glance, inPicture, ownCamera, tagMatrix, waysOf } from "../src/sight";
import { START, drive } from "../src/wheels";

const open = (id: string) => { const s = new Session(null); s.openPreset(id); return s; };
const sightIn = (s: Session) => { if (typeof s.ctx.sight === "string") throw new Error(s.ctx.sight); return s.ctx.sight; };
const finding = (s: Session, tag?: TagSpot, more = {}) => { s.change((d) => { if (tag) d.tag = tag; d.steps = []; }); s.change((d) => { d.steps = [{ id: 1, snippet: "find_tag", values: { joint: sightIn(s).around!.name, ...sightIn(s).round, seconds: 1, ...more } }]; }); return s; };
/** How many degrees the tag is off the middle of the picture. */
const off = (x: Sight, q: Positions, place = START) => { const p = new Vector3().setFromMatrixPosition(x.eye(q, place).invert().multiply(tagMatrix(x.tag))); return (Math.atan2(Math.hypot(p.y, p.z), p.x) * 180) / Math.PI; };
const arm = (way: "x" | "z" = "z") => { const s = open("arm"); s.change((d) => { d.camera = { link: cameraParts(s.robot)[0], way }; }); return s; };

describe("the camera", () => {
  it("is found by name, or put on by hand", () => {
    expect(ownCamera(open("pan_tilt").robot)).toEqual({ link: "lens", way: "x" });
    expect(ownCamera(open("rover").robot)).toEqual({ link: "camera", way: "x" });
    expect(open("arm").ctx.sight).toMatch(/no camera/);
    expect(typeof arm().ctx.sight).toBe("object");
  });
  it("calls its ways what they are when the robot rests, each once", () => {
    for (const p of PRESETS) { const { robot } = open(p.id); for (const l of robot.links) { const ways = waysOf(robot, l.name); expect(ways.map((w) => w[1])).toEqual(["Forwards", "Backwards", "Left", "Right", "Up", "Down"]); expect(new Set(ways.map((w) => w[0])).size).toBe(6); } }
    expect(waysOf(open("pan_tilt").robot, "lens")[0]).toEqual(["x", "Forwards"]);
  });
  it("doesn't look at the inside of the head it's in", () => {
    const s = new Session(null), box = (size: string) => `<visual><geometry><box size="${size}"/></geometry></visual>`;
    s.openUrdf(`<robot name="r"><link name="base">${box(".1 .1 .1")}</link><link name="head">${box(".2 .3 .1")}</link><link name="eye_camera"/>
      <joint name="neck" type="revolute"><parent link="base"/><child link="head"/><origin xyz="0 0 .5"/><axis xyz="0 0 1"/><limit lower="-1" upper="1" effort="5" velocity="1"/></joint>
      <joint name="in" type="fixed"><parent link="head"/><child link="eye_camera"/><origin xyz=".03 0 0" rpy="0 0 .5"/></joint></robot>`, new Map());
    const x = sightIn(s).eye({}).elements[12], across = Math.cos(0.5);
    expect(x).toBeCloseTo(0.1 + 0.005 * across, 6);
  });
  it("turns round a camera whose file has a sign wrong", () => {
    const way = (rpy: string) => ownCamera(parseUrdf(`<robot name="r"><link name="head"/><link name="rgb_optical_frame"/><joint name="in" type="fixed"><parent link="head"/><child link="rgb_optical_frame"/><origin rpy="${rpy}"/></joint></robot>`))!.way;
    expect([way("-1.5708 0 -1.5708"), way("1.5708 0 -1.5708"), way("0 0 0")]).toEqual(["z", "-z", "z"]);
  });
  it("gets out of every shell it's in, whichever comes first in the file", () => {
    const box = (name: string, at: number, size: number) => `<link name="${name}"><visual><origin xyz="${at} 0 0"/><geometry><box size="${size} .1 .1"/></geometry></visual></link>`;
    const bolt = (child: string) => `<joint name="to_${child}" type="fixed"><parent link="head"/><child link="${child}"/></joint>`, shells = [box("a", 0, 0.2), box("b", 0.18, 0.2)];
    for (const order of [shells, shells.toReversed()]) {
      const s = new Session(null);
      s.openUrdf(`<robot name="r"><link name="base"/>${order.join("")}<link name="head"/><link name="eye_camera"/><joint name="neck" type="revolute"><parent link="base"/><child link="head"/><axis xyz="0 0 1"/><limit lower="-1" upper="1" effort="5" velocity="1"/></joint>${bolt("a")}${bolt("b")}${bolt("eye_camera")}</robot>`, new Map());
      expect(sightIn(s).eye({}).elements[12]).toBeGreaterThan(0.28);
    }
  });
  it("is still one camera after exporting, importing and exporting again", () => {
    const s = finding(open("pan_tilt")), urdf = (s: Session) => [...rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, sight: s.sight })].find(([p]) => p.endsWith("/robot.urdf"))![1] as string;
    const again = new Session(null), first = urdf(s);
    again.openUrdf(first, new Map());
    finding(again);
    const second = parseUrdf(urdf(again)), at = (r: typeof second) => forwardKinematics(r, {}).get("robotsketch_camera")!.elements;
    expect(second.links.filter((l) => l.name === "robotsketch_camera").length).toBe(1);
    expect(urdf(again).match(/<sensor /g)!.length).toBe(1);
    at(parseUrdf(first)).forEach((v, i) => expect(at(second)[i]).toBeCloseTo(v, 5));
  });
  it("only offers joints that turn it", () => {
    const s = open("arm");
    s.change((d) => { d.camera = { link: "turntable", way: "x" }; });
    finding(s);
    expect(s.problems.flat()).toEqual([]);
    finding(s, undefined, { joint: "elbow" });
    expect(s.problems.flat().join()).toContain("doesn't turn the camera");
    expect(open("slide_gripper").ctx.sight).toMatch(/No joint turns any of its parts/);
  });
  it("holds its picture upright", () => {
    const { elements: e } = sightIn(open("pan_tilt")).eye({}); // ahead is x, and up is z
    expect([e[0], e[1], e[2], e[8], e[9], e[10]].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([1, 0, 0, 0, 0, 1]);
  });
});

describe("finding the tag", () => {
  it.each(["pan_tilt", "rover"])("comes across the tag after a while, and looks straight at it (%s)", (id) => {
    const s = finding(open(id)), { segments, lost, sight, problems } = s;
    expect(problems.flat()).toEqual([]);
    expect(lost).toBeNull();
    expect(segments.length).toBeGreaterThan(2);
    expect(segments.length).toBeLessThan((s.doc.steps[0].values.stops as number) + 1);
    expect(off(sight!, segments.at(-1)!.to)).toBeLessThan(id === "rover" ? 1 : 0.01);
  });
  it("gives up when there's no tag to be seen, and then does no more", () => {
    const s = finding(open("pan_tilt"), { away: 5, left: 0, up: 0.3 });
    s.change((d) => { d.steps.push({ id: 2, snippet: "wait", values: { seconds: 1 } }); d.repeat = true; });
    expect(s.lost).toMatchObject({ step: 0 });
    expect(s.segments.length).toBe(s.doc.steps[0].values.stops);
    expect(s.loopFrom).toBeNull();
  });
  it("goes round and round only if every round is the same", () => {
    const rover = finding(open("rover")), pan = finding(open("pan_tilt"));
    for (const s of [rover, pan]) s.change((d) => { d.repeat = true; });
    expect([rover.loopFrom, pan.loopFrom].map((t) => t !== null)).toEqual([true, true]);
    rover.change((d) => { d.steps.unshift({ id: 9, snippet: "drive", values: { distance: 0.3, seconds: 1 } }); });
    expect(rover.lost).toBeNull();
    expect(rover.loopFrom).toBeNull();
    expect([rover.onceOnly, pan.onceOnly]).toEqual([expect.stringContaining("Played once here"), null]);
  });
  it("finds it wherever it's put within sight, from wherever the robot has driven to", () => {
    for (const left of [-80, -30, 0, 45, 90]) { const s = finding(open("pan_tilt"), { away: 1, left, up: 0.4 }); expect(s.lost).toBeNull(); expect(off(s.sight!, s.segments.at(-1)!.to)).toBeLessThan(0.01); }
    const s = finding(open("rover"), { away: 1.5, left: 20, up: 0.2 });
    s.change((d) => { d.steps.unshift({ id: 9, snippet: "turn", values: { angle: 70, seconds: 1 } }, { id: 8, snippet: "drive", values: { distance: -0.3, seconds: 1 } }); });
    const last = s.segments.at(-1)!;
    expect(s.lost).toBeNull();
    expect(off(s.sight!, last.to, drive(drive(START, 0, (70 * Math.PI) / 180), -0.3, 0))).toBeLessThan(5); // it only turns from side to side
  });
  it("stays within the joints' limits", () => {
    const s = arm(), sight = sightIn(s);
    for (const left of [0, 60, 170]) {
      const { ctx } = { ctx: s.sightWith({ away: 1, left, up: 0.3 }) as Sight }, to = ctx.facing(Object.fromEntries(s.ctx.joints.map((j) => [j.name, 0])));
      for (const j of sight.turners) { expect(to[j.name]).toBeGreaterThanOrEqual(j.limit.lower); expect(to[j.name]).toBeLessThanOrEqual(j.limit.upper); }
    }
  });
});

describe("what's drawn", () => {
  it("is the corners of the tag once it's found, and of the picture before", () => {
    const x = sightIn(open("pan_tilt")), eye = x.eye({}), tag = tagMatrix({ away: 1, left: 0, up: 0.3 }), seen = glance(eye, tag, true), not = glance(eye, tag, false);
    expect(seen.ends.map((p) => Number(p.x.toFixed(9)))).toEqual([1, 1, 1, 1]);
    const wide = Math.max(...seen.square.map((p) => p[0])) - Math.min(...seen.square.map((p) => p[0])), away = 1 - eye.elements[12];
    expect(wide).toBeCloseTo((0.16 / away) * 554.256, 2);
    expect(not.square).toEqual([]);
    expect(not.ends.map((p) => inPicture(p.applyMatrix4(eye.clone().invert())).map(Math.round))).toEqual([[0, 0], [640, 0], [640, 480], [0, 480]]);
  });
});

describe("the same on the robot", () => {
  it("sees the tag and turns to it just as the browser does, from anywhere", () => {
    for (const s of [open("pan_tilt"), open("rover"), arm(), arm("x")]) {
      const files = rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, sight: sightIn(s) }), file = (end: string) => [...files].find(([p]) => p.endsWith(end))![1] as string;
      const joints = drivenJoints(s.robot);
      let seed = 7;
      const any = (a: number, b: number) => { seed = (seed * 48271) % 2147483647; return a + ((b - a) * seed) / 2147483647; };
      const cases = Array.from({ length: 60 }, () => {
        const q = Object.fromEntries(joints.map((j) => [j.name, any(j.limit.lower, j.limit.upper)])), place = s.wheels ? { x: any(-0.5, 0.5), y: any(-0.5, 0.5), facing: any(-3, 3) } : START;
        const sight = s.sightWith(null) as Sight, seen = sight.sees(q, place), to = sight.facing(q, place);
        return { at: Object.fromEntries(joints.map((j) => [j.name, toShown(j, q[j.name])])), place: [place.x, place.y, place.facing], seen, to, off: off(sight, { ...q, ...to }, place) };
      });
      const dir = mkdtempSync(join(tmpdir(), "robotsketch-"));
      try {
        for (const name of ["camera.py", "motion.py", "robot.urdf", "camera.yaml"]) writeFileSync(join(dir, name), file(`/${name}`));
        const yaml = Object.fromEntries(file("/camera.yaml").split("\n").flatMap((l) => { const m = /^\s*(\w+): ([^#]+)/.exec(l); return m ? [[m[1], JSON.parse(m[2])]] : []; }));
        const code = `import json,sys,math
sys.path.insert(0, ${JSON.stringify(dir)})
from camera import Camera, back, turned
from motion import read_joints
given = json.load(sys.stdin); text = open(${JSON.stringify(join(dir, "robot.urdf"))}).read(); joints = read_joints(text)
camera = Camera(text, joints, {"tag_size": given["size"], "pretend": given["pretend"]}); out = []
for c in given["cases"]:
    found = camera.pretend_to_see(c["at"], c["place"])
    cx, cy = given["pretend"]["turns_about"]; x, y, f = c["place"]
    base = turned((0, 0, 1), f); base[0][3], base[1][3] = x + cx, y + cy
    spot = [v + s for v, s in zip(back(base, given["pretend"]["tag"]), (cx, cy, 0))]
    out.append({"seen": found is not None, "to": camera.facing(c["at"], spot)})
print(json.dumps(out))`;
        const got = JSON.parse(execFileSync("python3", ["-c", code], { input: JSON.stringify({ size: yaml.tag_size, pretend: yaml, cases }), encoding: "utf8" })) as { seen: boolean; to: Positions }[];
        got.forEach((g, i) => {
          expect(g.seen).toBe(cases[i].seen);
          for (const j of sightIn(s).turners) expect(Math.abs(fromShown(j, g.to[j.name]) - cases[i].to[j.name]), `${s.title} ${i}`).toBeLessThan(cases[i].off < 0.01 ? 0.0005 : 0.05); // one that can't get there may still have been on its way
        });
      } finally { rmSync(dir, { recursive: true }); }
    }
  }, 30000);
  it("hands over a tag to print and to look at, and only if it's looked for", () => {
    const s = finding(open("pan_tilt")), names = (sight: Sight | null) => [...rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, sight }).keys()];
    for (const name of ["tag.pdf", "things/tag.sdf", "things/tag.png", "config/camera.yaml", "config/detector.yaml", "config/world.sdf"]) { expect(names(s.sight).some((p) => p.endsWith(name))).toBe(true); expect(names(null).some((p) => p.endsWith(name))).toBe(false); }
    const sdf = [...rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, sight: s.sight })].find(([p]) => p.endsWith("tag.sdf"))![1];
    expect(sdf).toMatch(/<link name="tag">\s*<pose>/); // the tool that puts models into Gazebo ignores a pose of the model itself
    const png = tagPng(2), at = Buffer.from(png).indexOf("IDAT"), rows = inflateSync(png.slice(at + 4, -16));
    expect(rows.length).toBe(20 * 61);
    expect(Array.from({ length: 10 }, (_, x) => (rows[4 * 61 + 1 + x * 6] ? "1" : "0")).join("")).toBe(PATTERN[2]);
    expect(tagPdf()).toMatch(/^%PDF-1\.4[\s\S]*startxref\n\d+\n%%EOF\n$/);
    expect(new Matrix4().copy(tagMatrix({ away: 1, left: 90, up: 0.5 })).elements.slice(12, 15).map((v) => Number(v.toFixed(9)) + 0)).toEqual([0, 1, 0.5]);
  });
});
