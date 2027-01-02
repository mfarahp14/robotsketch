import { Matrix4, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { type Block, blockAt, partsAt } from "../src/block";
import { sample } from "../src/motion";
import { rosWorkspace } from "../src/ros/export";
import { Session } from "../src/session";
import type { Values } from "../src/snippets";
import { standOf } from "../src/stance";
import { CARRIES, PINCERS } from "./carry";

const open = (id: string) => { const s = new Session(null); s.openPreset(id); return s; };
/** The sliding gripper, carrying something from one end of its rail to the other. */
function carrying(values: Values = {}, repeat = false): Session {
  const s = open("slide_gripper");
  s.change((d) => {
    d.poses = { middle: { slide: 0.2, grip: 0 }, tray: { slide: 0.03, grip: 0 }, box: { slide: 0.42, grip: 0 } };
    d.steps = [{ id: 1, snippet: "pick_and_place", values: { joint: "grip", open: 0.032, closed: 0.008, pick: "tray", over: "middle", place: "box", seconds: 2, ...values } }];
    d.repeat = repeat;
  });
  return s;
}
const there = (s: Session): Block => { if (!s.block || typeof s.block === "string") throw new Error(String(s.block)); return s.block; };
const at = (s: Session, t: number) => { const { positions, place } = sample(s.segments, t)!; return new Vector3().setFromMatrixPosition(blockAt(there(s), t, partsAt(s.robot, standOf(s), positions, place))); };
beforeAll(() => { URL.createObjectURL = () => "blob:x"; });

describe("something to pick up", () => {
  it("is only there for programs that pick something up", () => {
    expect(open("slide_gripper").block).toBeNull();
    expect(typeof carrying().block).toBe("object");
  });
  it("is a little wider than the gripper closes, by less than a joint may fall short", () => {
    const s = carrying(), { size } = there(s), gap = 2 * (0.01 + 0.008 - 0.0075); // between the jaws of the preset
    expect(size[0]).toBeGreaterThan(gap + 0.002);
    expect(size[0]).toBeLessThan(gap + 2 * 0.01); // the goal in controllers.yaml
  });
  it("stands on a table, below the jaws, and goes along from one to the other", () => {
    const s = carrying(), { tables, size } = there(s), [first, second] = tables, half = s.segments[4].start + s.segments[4].duration / 2, end = s.segments.at(-1)!;
    expect(tables.length).toBe(2);
    expect(at(s, 0).z - size[2] / 2).toBeCloseTo(first.size[2], 6);
    expect(first.size[2]).toBeLessThan(0.4 - 0.05 - 0.09); // where the jaws end
    expect(at(s, half).x).toBeGreaterThan(at(s, 0).x + 0.02);
    expect(at(s, end.start + end.duration).x).toBeCloseTo(at(s, 0).x + 0.39, 6);
    expect(second.at[0]).toBeCloseTo(first.at[0] + 0.39, 6);
  });
  it("is picked up again when the program repeats, if it was put back", () => {
    expect(carrying({}, true).block).toBe("The robot would run into the block after putting it down."); // it comes back with an empty, closed gripper
    expect(there(carrying({ place: "tray" }, true)).trips.length).toBe(2);
  });
  it("says why when there can't be one", () => {
    expect(carrying({ open: 0.008, closed: 0.032 }).block).toMatch(/hardly opens|No two sides/); // the wrong way round
    const arm = open("arm");
    arm.change((d) => { d.steps = [{ id: 1, snippet: "pick_and_place", values: { joint: "elbow", open: 40, closed: 0, pick: "home", over: "home", place: "home", seconds: 2 } }]; });
    expect(typeof arm.block).toBe("string");
  });
  it("won't stand where the robot would knock it over", () => {
    const s = carrying(), sweep = structuredClone(s.doc.steps);
    s.change((d) => { d.steps = [{ id: 2, snippet: "go_to_pose", values: { pose: "tray", seconds: 1 } }, ...sweep]; }); // gets there with the jaws shut
    expect(s.block).toBe("The robot would knock a block over on the way.");
  });
  it("fits between fingers that turn, and lies straight", () => {
    const s = new Session(null), { poses, values } = CARRIES.pincers;
    s.openUrdf(PINCERS, new Map());
    s.change((d) => { d.poses = poses; d.steps = [{ id: 1, snippet: "pick_and_place", values }]; });
    const b = there(s);
    expect(Math.abs(Math.sin(b.yaw))).toBeCloseTo(1, 3); // they close along y
    expect(b.at[1]).toBeCloseTo(0, 3);
    expect(b.size[0]).toBeGreaterThan(0.024);
  });
  it("travels with the project, for Gazebo only", () => {
    const s = carrying(), block = there(s), files = rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, block }), things = [...files].filter(([p]) => p.includes("/things/"));
    expect(things.map(([p]) => p.split("/").at(-1))).toEqual(["block.sdf", "table_1.sdf", "table_2.sdf"]);
    const listed = (all: Map<string, string | Uint8Array>) => /^THINGS = (.*?)  #/m.exec([...all].find(([p]) => p.endsWith("motors.py"))![1] as string)![1];
    expect(listed(files)).toBe('["block", "table_1", "table_2"]');
    expect(listed(rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc }))).toBe("[]"); // one left behind by an earlier export stays out
    const [thing, table] = things.map(([, x]) => new DOMParser().parseFromString(x as string, "application/xml"));
    expect(Number(thing.querySelector("mass")!.textContent)).toBeGreaterThan(0.005);
    expect(thing.querySelector("static")).toBeNull();
    expect(table.querySelector("static")!.textContent).toBe("true");
    const [x, y, z, , , yaw] = thing.querySelector("pose")!.textContent!.split(" ").map(Number);
    expect(new Matrix4().makeRotationZ(yaw).setPosition(x, y, z).elements.every((v, i) => Math.abs(v - blockAt(block, 0, new Map()).elements[i]) < 1e-5)).toBe(true);
    expect([...rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc }).keys()].some((p) => p.includes("things"))).toBe(false);
  });
});
