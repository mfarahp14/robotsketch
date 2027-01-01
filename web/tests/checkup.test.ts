import { effortNeeded } from "../src/stance";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { checkUp, fixAll } from "../src/checkup";
import { measureMeshes } from "../src/meshes";
import { PRESETS } from "../src/presets";
import { type Shape, parseUrdf } from "../src/robot";
import { boundsOf, estimate, principal } from "../src/solids";
import { box as stl } from "./stl";

const files = new Map([["bot/m/arm.stl", stl(300, 40, 60)], ["bot/m/small.stl", stl(0.3, 0.04, 0.06)], ["bot/m/wheel.stl", stl(0.1, 0.03, 0.1)]]);
const BOX = `<geometry><box size="0.1 0.1 0.1"/></geometry>`, SHAPES = `<visual>${BOX}</visual><collision>${BOX}</collision>`;
const weight = (m: number, a: number, b = a, c = a) => `<inertial><mass value="${m}"/><inertia ixx="${a}" ixy="0" ixz="0" iyy="${b}" iyz="0" izz="${c}"/></inertial>`;
const GOOD = weight(1, 0.002) + SHAPES;
const mesh = (f: string, tags = ["visual", "collision"]) => tags.map((t) => `<${t}><origin xyz="0 0 0.1" rpy="0 0 1.5707963"/><geometry><mesh filename="package://x/m/${f}"/></geometry></${t}>`).join("");
const LIMIT = `<limit lower="-1" upper="1" effort="5" velocity="1"/>`, AXIS = `<axis xyz="0 0 1"/>`;
const bot = (arm: string, joint = AXIS + LIMIT, type = "revolute") => `<robot name="t"><!-- mine --><link name="base">${GOOD}</link><link name="arm">${arm}</link>
  <joint name="j" type="${type}"><parent link="base"/><child link="arm"/>${joint}</joint><gazebo reference="arm"><mu1>0.3</mu1></gazebo></robot>`;
const look = (xml: string) => { const r = parseUrdf(xml), m = measureMeshes(r, files); return { r, m, found: checkUp(r, m) }; };
const ids = (xml: string) => look(xml).found.map((f) => f.id);

describe("check-up", () => {
  it("finds nothing wrong with the starting robots, whatever their variables", () => {
    for (const p of PRESETS) for (const end of ["min", "value", "max"] as const) {
      expect(ids(p.urdf(Object.fromEntries(p.variables.map((v) => [v.key, v[end]]))))).toEqual([]);
    }
  });
  it.each([
    ["nothing", bot(GOOD), []],
    ["no weight", bot(SHAPES), ["weight"]],
    ["zero weight", bot(weight(0, 0.01) + SHAPES), ["weight"]],
    ["helper links", bot(""), ["ghost"]],
    ["zero inertia", bot(weight(1, 0) + SHAPES), ["inertia"]],
    ["negative inertia", bot(weight(1, -0.002, 0.002, 0.002) + SHAPES), ["inertia"]],
    ["one axis too big", bot(weight(1, 0.001, 0.001, 0.0021) + SHAPES), ["inertia"]],
    ["missing inertia", bot(`<inertial><mass value="1"/></inertial>${SHAPES}`), ["inertia"]],
    ["copied inertia", bot(weight(1, 1) + SHAPES), ["misfit"]],
    ["grams", bot(weight(900, 1.5) + SHAPES), ["heavy"]],
    ["no collision shape", bot(weight(1, 0.002) + `<visual>${BOX}</visual>`), ["collision"]],
    ["degrees", bot(GOOD, AXIS + `<limit lower="-90" upper="90" effort="5" velocity="1"/>`), ["degrees"]],
    ["no strength", bot(GOOD, AXIS + `<limit lower="-1" upper="1" effort="0" velocity="1"/>`), ["effort"]],
    ["no axis", bot(GOOD, LIMIT), ["axis"]],
    ["tilted axis", bot(GOOD, `<axis xyz="0.02 0 -0.9998"/>${LIMIT}`), ["tilt"]],
    ["a deliberate angle", bot(GOOD, `<axis xyz="0 0.5 0.8660254"/>${LIMIT}`), []],
    ["distances in millimetres", bot(GOOD, `<origin xyz="0 0 300"/>${AXIS}${LIMIT}`), ["distance"]],
    ["missing 3D files", bot(mesh("gone.stl")), ["weight", "files"]],
  ])("recognises %s", (_, xml, expected) => {
    const { r, m, found } = look(xml);
    expect(found.map((f) => f.id)).toEqual(expected);
    // Every fix on offer settles its own finding and causes no other.
    for (const f of found) if (f.fix) expect(checkUp(parseUrdf(f.fix.apply()), m).map((x) => x.id)).toEqual([]);
    expect(r.xml).toBe(xml);
  });

  it("fixes sizes first, then works out the rest from them", () => {
    const { r, m, found } = look(bot(mesh("arm.stl", ["visual"])));
    expect(found.map((f) => f.id)).toEqual(["scale", "weight", "collision"]);
    expect(found[1].fix).toBeUndefined(); // no guessing from a size that's wrong
    expect(found[1].waiting).toContain("once the sizes are right");
    expect(look(bot(mesh("gone.stl"))).found[0].waiting).toContain("files are imported");
    const xml = fixAll(r, m), arm = parseUrdf(xml).links[1];
    expect(checkUp(parseUrdf(xml), m)).toEqual([]);
    expect(arm.inertial!.mass).toBeCloseTo(600 * 0.3 * 0.04 * 0.06, 6);
    // The box lands where the turned 3D model is: x 0.3, y 0.04 turned a quarter about z.
    const box = boundsOf(arm.collisions, m)!;
    expect(arm.collisions[0].geometry.kind).toBe("box");
    [-0.04, 0, 0.1].forEach((v, k) => expect(box.min.getComponent(k)).toBeCloseTo(v, 5));
    [0, 0.3, 0.16].forEach((v, k) => expect(box.max.getComponent(k)).toBeCloseTo(v, 5));
  });
  it("leaves everything else in the file alone", () => {
    const { r, m } = look(bot(SHAPES));
    const xml = fixAll(r, m);
    expect(xml).toMatch(/^<\?xml/);
    expect(xml).toContain("<!-- mine -->");
    expect(xml).toContain(`<gazebo reference="arm"><mu1>0.3</mu1></gazebo>`);
    expect(xml.match(/<inertial>/g)).toHaveLength(2);
  });
  it("keeps rolling parts round", () => {
    const { r, m, found } = look(bot(weight(1, 0.001) + mesh("wheel.stl", ["visual"]), `<axis xyz="0 1 0"/>`, "continuous"));
    expect(found.map((f) => f.id)).toEqual(["collision", "endless"]);
    const shape = parseUrdf(fixAll(r, m)).links[1].collisions[0];
    expect(shape.geometry).toMatchObject({ kind: "cylinder", radius: 0.05, length: 0.03 });
    expect(boundsOf([shape], m)!.getSize(new Vector3()).z).toBeCloseTo(0.1, 5);
  });
  it("never includes fixes that need judgement in the combined one", () => {
    const { r, m } = look(bot(GOOD, `<axis xyz="0.02 0 -0.9998"/>${LIMIT}`));
    expect(fixAll(r, m)).toBe(r.xml);
  });
});

describe("weights and inertia", () => {
  const box = (size: [number, number, number], xyz: [number, number, number], rpy: [number, number, number] = [0, 0, 0]): Shape => ({ pose: { xyz, rpy }, color: null, geometry: { kind: "box", size } });
  it("adds parts up to the same answer as one solid", () => {
    const whole = estimate([box([0.2, 0.1, 0.1], [0, 0, 0])], new Map(), 2)!;
    const halves = estimate([box([0.1, 0.1, 0.1], [-0.05, 0, 0]), box([0.1, 0.1, 0.1], [0.05, 0, 0])], new Map(), 2)!;
    for (const k of ["mass", "ixx", "iyy", "izz", "ixy"] as const) expect(halves[k]).toBeCloseTo(whole[k], 12);
  });
  it("turns inertia with the part", () => {
    const flat = estimate([box([0.3, 0.1, 0.05], [0, 0, 0])], new Map(), 1)!, turned = estimate([box([0.3, 0.1, 0.05], [0, 0, 0], [0.4, -0.7, 1.1])], new Map(), 1)!;
    expect(turned.ixy).not.toBeCloseTo(0, 5);
    principal(flat).forEach((v, k) => expect(principal(turned)[k]).toBeCloseTo(v, 10));
    expect(principal(flat)).toEqual([...principal(flat)].sort((a, b) => a - b));
  });

  it("spots a motor too weak to hold its arm up, and leaves the decision to the user", () => {
    // 2 kg held 0.5 m out needs 9.81 N·m.
    const arm = (effort: number) => parseUrdf(`<robot name="r"><link name="a"><inertial><mass value="1"/><inertia ixx="1" iyy="1" izz="1" ixy="0" ixz="0" iyz="0"/></inertial></link>
      <link name="b"><inertial><origin xyz="0.5 0 0"/><mass value="2"/><inertia ixx="1" iyy="1" izz="1" ixy="0" ixz="0" iyz="0"/></inertial></link>
      <joint name="j" type="revolute"><parent link="a"/><child link="b"/><axis xyz="0 1 0"/><limit lower="-1" upper="1" velocity="1" effort="${effort}"/></joint></robot>`);
    expect(effortNeeded(arm(1)).get("j")!.hold).toBeCloseTo(9.81, 6);
    const weak = checkUp(arm(9), new Map()).find((f) => f.id === "strength")!;
    expect(weak.fix!.judgement).toBe(true);
    expect(checkUp(parseUrdf(weak.fix!.apply()), new Map()).some((f) => f.id === "strength")).toBe(false);
    // Starting and stopping takes more: its inertia is 1 + 2 x 0.5^2, sped up by 1 rad/s in a second.
    expect(effortNeeded(arm(1)).get("j")!.move).toBeCloseTo(9.81 + 1.5, 6);
    expect(checkUp(arm(10.5), new Map()).find((f) => f.id === "strength")!.title).toContain("too weak to move");
    expect(checkUp(arm(12), new Map()).some((f) => f.id === "strength")).toBe(false);
  });
});
