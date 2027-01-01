import { afterEach, describe, expect, it, vi } from "vitest";
import { findAsset } from "../src/assets";
import { checkUp } from "../src/checkup";
import { KINDS, LIBRARY, download } from "../src/library";
import { collidable } from "../src/meshes";
import { PRESETS, defaultsOf } from "../src/presets";
import { parseUrdf } from "../src/robot";
import { urdfForRos } from "../src/ros/export";
import { findWheels } from "../src/wheels";
import { looksFixed, twoLegged } from "../src/stance";

describe("the library", () => {
  it("names every robot once, with a licence and an exact version", () => {
    expect(LIBRARY.length).toBeGreaterThan(80);
    expect(new Set(LIBRARY.map((r) => r.id)).size).toBe(LIBRARY.length);
    for (const r of LIBRARY) {
      expect(r.base, r.id).toMatch(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\/$/);
      expect(r.licence, r.id).toBeTruthy();
      expect(KINDS[r.kind], r.id).toBeTruthy();
    }
  });
  afterEach(() => vi.unstubAllGlobals());
  const robot = { ...LIBRARY[0], base: "https://x/", urdf: "a b/r.urdf", files: ["m/1.stl", "m/2.stl"] };
  it("fetches the robot and its files, trying each twice", async () => {
    const asked: string[] = [], parts: number[] = [];
    vi.stubGlobal("fetch", async (url: string) => { asked.push(url); return new Response(asked.filter((a) => a === url).length > 1 || !url.endsWith("2.stl") ? "hi" : null, { status: asked.filter((a) => a === url).length > 1 || !url.endsWith("2.stl") ? 200 : 503 }); });
    const got = await download(robot, (p) => parts.push(p));
    expect(got.xml).toBe("hi");
    expect([...got.files.keys()].sort()).toEqual(robot.files);
    expect(asked).toContain("https://x/a%20b/r.urdf");
    expect(parts.at(-1)).toBe(1);
  });
  it("says so when it can't", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(download(robot, () => {})).rejects.toThrow("couldn't be downloaded");
  });
});

// Each of these was found by trying a real robot.
describe("real robots' habits", () => {
  const link = (n: string, extra = "") => `<link name="${n}">${extra}</link>`;
  const joint = (n: string, a: string, b: string, limit: string, xyz = "0 0 0") => `<joint name="${n}" type="revolute"><origin xyz="${xyz}"/><parent link="${a}"/><child link="${b}"/>${limit}</joint>`;
  const fine = `<limit lower="-1" upper="1" velocity="1" effort="1"/>`;
  it("reads files with names they never introduced", () => {
    const r = parseUrdf(`<?xml version="1.0"?><robot name="r">${link("a")}<gazebo><sensor:camera name="c" xsi:kind="z"/></gazebo></robot>`);
    expect(r.links.length).toBe(1);
    expect(parseUrdf(r.xml).links.length).toBe(1);
  });
  it("takes a range of a million turns as no limits", () =>
    expect(parseUrdf(`<robot name="r">${link("a")}${link("b")}${joint("j", "a", "b", `<limit lower="-1e6" upper="1e6" velocity="9" effort="1"/>`)}</robot>`).joints[0]).toMatchObject({ type: "continuous", limit: null, topSpeed: 9 }));
  it("finds files whatever their capitals, preferring ones nearby", () => {
    const files = new Map(["one/meshes/Arm.STL", "two/meshes/Arm.STL"].map((p) => [p, new Uint8Array()]));
    expect(findAsset(files, "package://x/meshes/arm.stl", "two/urdf/r.urdf")).toBe("two/meshes/Arm.STL");
  });
  it("knows legs from arms", () => {
    const pair = (z: number) => parseUrdf(`<robot name="r">${["a", "b", "c", "d", "e"].map((n) => link(n)).join("")}${joint("l", "a", "b", fine, "0 0.1 0")}${joint("r", "a", "c", fine, "0 -0.1 0")}${joint("l2", "b", "d", fine, `0 0 ${z}`)}${joint("r2", "c", "e", fine, `0 0 ${z}`)}</robot>`);
    expect(twoLegged(parseUrdf(pair(-0.5).xml))).toBe(true);
    expect(twoLegged(pair(0.5))).toBe(false);
    expect(PRESETS.map((p) => looksFixed(parseUrdf(p.urdf(defaultsOf(p)))))).toEqual([true, true, true, false]);
  });
  const fixed = (xml: string, id: string) => parseUrdf(checkUp(parseUrdf(xml), new Map()).find((f) => f.id === id)!.fix!.apply());
  it("lowers friction no motor could overcome", () => {
    const xml = (friction: number) => `<robot name="r">${link("a")}${link("b")}${joint("j", "a", "b", `${fine}<dynamics friction="${friction}"/>`)}</robot>`;
    expect(checkUp(parseUrdf(xml(0.1)), new Map()).some((f) => f.id === "friction")).toBe(false);
    expect(fixed(xml(10), "friction").joints[0].friction).toBe(0.05);
  });
  it("renames joints that share a part's name, wherever they're mentioned", () => {
    const xml = `<robot name="r">${["a", "b", "b_joint"].map((n) => link(n)).join("")}${joint("b", "a", "b", fine)}${joint("k", "a", "b_joint", `${fine}<mimic joint="b"/>`)}<transmission name="t"><joint name="b"/></transmission></robot>`;
    const r = fixed(xml, "twins");
    expect(r.joints.map((j) => j.name)).toEqual(["b_joint_", "k"]);
    expect(r.joints[1].mimic!.joint).toBe("b_joint_");
    expect(r.links.map((l) => l.name)).toEqual(["a", "b", "b_joint"]);
    expect(r.xml).toContain('<transmission name="t"><joint name="b_joint_"/>');
  });
  it("writes collision files again if Gazebo would ignore them", () => {
    const tri = "v 0 0 0\nv 1 0 0\nv 0 1 0\n", files = new Map([["a.OBJ", tri + "f 1 2 3"], ["b.obj", `${tri}vn 0 0 1\nf 1//1 2//1 3//1`]].map(([k, v]) => [k, new TextEncoder().encode(v)]));
    expect(collidable("b.obj", files)).toBeNull();
    const stl = new DataView(collidable("a.OBJ", files)!.buffer);
    expect(stl.getUint32(80, true)).toBe(1); // one triangle,
    expect([0, 4, 8].map((k) => stl.getFloat32(84 + k, true))).toEqual([0, 0, 1]); // facing up
  });
  it("lets go of robots that float free from an empty link", () => {
    const r = parseUrdf(`<robot name="r">${["world", "a", "b"].map((n) => link(n)).join("")}<joint name="f" type="floating"><parent link="world"/><child link="a"/></joint>${joint("j", "a", "b", fine)}</robot>`);
    expect([r.root, r.links.length, r.warnings]).toEqual(["a", 2, []]);
    expect(parseUrdf(r.xml).root).toBe("a");
  });
  it("leaves out plugins only the old Gazebo had", () => {
    const robot = parseUrdf(`<robot name="r">${link("a")}<gazebo><plugin filename="libgazebo_ros_p3d.so" name="p"/><plugin filename="gz-sim-imu-system" name="i"/></gazebo></robot>`);
    const { xml } = urdfForRos({ robot, assets: new Map(), measures: new Map(), fixed: true }, "r_robot", null);
    expect(xml).not.toContain("p3d");
    expect(xml).toContain("gz-sim-imu-system");
  });
  it("leaves out joints only a simulator would see", () => {
    const robot = parseUrdf(`<robot name="r">${link("a")}<gazebo><joint name="screw" type="screw"><parent>a</parent><child>a</child></joint></gazebo></robot>`);
    expect(urdfForRos({ robot, assets: new Map(), measures: new Map(), fixed: true }, "r_robot", null).xml).not.toContain("screw");
  });
  it("lets a driving robot slide on what it leans on, unless the file says how it grips", () => {
    const rover = PRESETS.find((p) => p.id === "rover")!, robot = parseUrdf(rover.urdf(defaultsOf(rover))), measures = new Map(), wheels = findWheels(robot, measures, false);
    if (typeof wheels === "string") throw new Error(wheels);
    const grips = (w: typeof wheels | null) => [...urdfForRos({ robot, assets: new Map(), measures, fixed: false }, "r_robot", w).xml.matchAll(/<gazebo reference="(\w+)">/g)].map((m) => m[1]).sort();
    expect(grips(wheels)).toEqual(["base_link", "caster", "mast"]);
    expect(grips(null)).toEqual(["caster"]);
  });
  it("leaves out collision shapes of no size", () => {
    const shape = (r: string) => `<collision><geometry><sphere radius="${r}"/></geometry></collision>`;
    const { xml } = urdfForRos({ robot: parseUrdf(`<robot name="r">${link("a", shape("0.0") + shape("0.2"))}</robot>`), assets: new Map(), measures: new Map(), fixed: true }, "r_robot", null);
    expect(xml).not.toContain('radius="0.0"');
    expect(xml).toContain('radius="0.2"');
  });
  it("gives sensors with the same name different ones", () => {
    const robot = parseUrdf(`<robot name="r">${link("a")}<gazebo reference="a"><sensor name="eye" type="camera"/><sensor name="eye" type="depth"/></gazebo></robot>`);
    const { xml } = urdfForRos({ robot, assets: new Map(), measures: new Map(), fixed: true }, "r_robot", null);
    expect(xml).toContain('name="eye"');
    expect(xml).toContain('name="eye_2"');
  });
  it("spots a part with no thickness at all in its inertia", () => {
    const needle = `<inertial><mass value="1"/><inertia ixx="1e-20" iyy="1e-3" izz="1e-3" ixy="0" ixz="0" iyz="0"/></inertial>`;
    expect(checkUp(parseUrdf(`<robot name="r">${link("a", needle)}</robot>`), new Map()).some((f) => f.id === "inertia")).toBe(true);
  });
});
