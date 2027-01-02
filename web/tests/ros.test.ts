import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Moment, timeline } from "../src/motion";
import { PRESETS, defaultsOf } from "../src/presets";
import { contextOf, starterPoses } from "../src/project";
import { type Robot, drivenJoints, parseUrdf, toShown } from "../src/robot";
import { packageName, programLines, programPy, rosWorkspace } from "../src/ros/export";
import { looksFixed } from "../src/stance";
import { type Context, SNIPPETS, type Step, answer, problems, snippetById } from "../src/snippets";

/** Runs the exported Python with a stand-in Robot that records moves instead of using ROS. */
const RECORDER = `
import json, math, re, sys, types, pathlib, importlib
pkg, root = sys.argv[1:]
sys.path.insert(0, root)
from importlib import import_module
motion = import_module(pkg + ".motion")
poses = json.load(open(pathlib.Path(root) / "poses.json"))
joints = motion.read_joints(open(pathlib.Path(root) / "urdf/robot.urdf").read())
# No YAML reader here, so the three numbers needed are picked out by hand.
found = dict(re.findall(r"^    ([\\w.]+): ([\\d.]+)$", open(pathlib.Path(root) / "config/controllers.yaml").read(), re.M))
wheels = motion.read_wheels({"wheels_controller": {"ros__parameters": found}}) if "wheel_radius" in found else None
cam = pathlib.Path(root) / "config/camera.yaml"
def settings(text):
    out, into = {}, None
    for line in text.splitlines():
        line = line.split("#")[0].rstrip()
        if not line: continue
        key, value = line.strip().split(":", 1)
        where = out["pretend"] if line.startswith(" ") else out
        where[key] = json.loads(value) if value.strip() else {}
    return out
urdf = open(pathlib.Path(root) / "urdf/robot.urdf").read()
camera = import_module(pkg + ".camera").Camera(urdf, joints, settings(cam.read_text())) if cam.exists() else None
place, tag = [0.0, 0.0, 0.0], None
log, at = [], {n: min(j.upper, max(j.lower, 0)) for n, j in joints.items()}
class Robot:
    def step(self, title): pass
    def pose(self, name): return poses[name]
    def move_to(self, targets, seconds):
        global at
        motion.check_targets(joints, targets)
        goal = {**at, **targets}
        log.append({"to": goal, "distance": 0, "turn": 0, "duration": motion.safe_duration(joints, at, goal, seconds, 0.5)})
        at = goal
    def sees_tag(self):
        global tag
        tag = camera.pretend_to_see(at, place)
        return tag is not None
    def face_tag(self, seconds): self.move_to(camera.facing(at, tag), seconds)
    def wait(self, seconds): log.append({"to": at, "distance": 0, "turn": 0, "duration": seconds})
    def drive(self, distance, seconds): self.roll(distance, 0, seconds)
    def turn(self, angle, seconds): self.roll(0, math.radians(angle), seconds)
    def roll(self, distance, turn, seconds):
        log.append({"to": at, "distance": distance, "turn": turn, "duration": motion.drive_duration(wheels, distance, turn, seconds, 0.5)})
        place[0] += distance * math.cos(place[2]); place[1] += distance * math.sin(place[2]); place[2] += turn
fake = types.ModuleType(pkg + ".robot"); fake.run = lambda p: p(Robot())
sys.modules[pkg + ".robot"] = fake
try: import_module(pkg + ".browser_program").main()
except RuntimeError as gave_up:
    if "see the tag" not in str(gave_up): raise
print(json.dumps(log))
`;

/** Changes every answer to another one the form allows. `seed` makes it the same each time. */
function shuffle(step: Step, ctx: Context, seed: number): Step {
  const any = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }, one = <T>(list: T[]) => list[Math.floor(any() * list.length)];
  const names = ctx.joints.map((j) => j.name), poses = Object.keys(ctx.poses);
  for (const key of Object.keys(step.values)) {
    const f = snippetById(step.snippet).fields(ctx, step.values).find((x) => x.key === key)!;
    if (f.kind === "joint") { const other = f.not && step.values[f.not]; answer(step, key, one(names.filter((n) => n !== other)), ctx); }
    if (f.kind === "pose") step.values[key] = one(poses);
    if (f.kind === "poses") step.values[key] = Array.from({ length: 4 }, () => one(poses));
    if (f.kind === "number") { const v = f.min + (Math.min(f.max, f.min + 200) - f.min) * any(); step.values[key] = f.whole ? Math.min(6, Math.round(v)) : Number(v.toFixed(3)); }
  }
  return step;
}

function check(robot: Robot, seed = 0) {
  const joints = drivenJoints(robot);
  const fixed = looksFixed(robot), ctx = contextOf(robot, starterPoses(robot), new Map(), fixed), wheels = typeof ctx.wheels === "string" ? null : ctx.wheels;
  const steps: Step[] = SNIPPETS.filter((s) => !s.unfit(ctx)).map((s, i) => ({ id: i, snippet: s.id, values: s.defaults(ctx) })).map((s) => (seed ? shuffle(s, ctx, seed + s.id * 7919) : s));
  for (const s of steps) expect(problems(s, ctx)).toEqual([]);
  const files = rosWorkspace({ robot, assets: new Map(), measures: new Map(), fixed, poses: ctx.poses, steps, repeat: false, speed: 0.5, sight: typeof ctx.sight === "string" ? null : ctx.sight });
  const pkg = packageName(robot.name);
  const dir = mkdtempSync(join(tmpdir(), "robotsketch-"));
  try {
    for (const [path, data] of files) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), data); }
    const src = join(dir, `${pkg}_ws/src/${pkg}`);
    writeFileSync(join(src, "poses.json"), JSON.stringify(ctx.poses));
    writeFileSync(join(dir, "recorder.py"), RECORDER);
    const log = JSON.parse(execFileSync("python3", [join(dir, "recorder.py"), pkg, src], { encoding: "utf8" }));
    const segs = timeline(robot, steps.map((s) => (now: Moment) => snippetById(s.snippet).plan(s.values, ctx, now)), 0.5, wheels);
    expect(log.length).toBe(segs.length);
    segs.forEach((seg, i) => {
      expect(log[i].duration).toBeCloseTo(seg.duration, 4);
      for (const j of joints) expect(log[i].to[j.name]).toBeCloseTo(toShown(j, seg.to[j.name]), segs.slice(0, i + 1).some((x) => x.move.by) ? 3 : 6); // facing the tag is searched for, so it's only nearly the same;
      expect(log[i].distance).toBeCloseTo(seg.distance, 6);
      expect(log[i].turn).toBeCloseTo(seg.turn, 6);
    });
  } finally { rmSync(dir, { recursive: true }); }
}

describe("ROS export", () => {
  it.each(PRESETS)("moves the $id just as the browser does, whatever the answers", (p) => { for (const seed of [1, 2, 3, 4]) check(parseUrdf(p.urdf(defaultsOf(p))), seed); });
  it.each(PRESETS)("moves the $id exactly as the browser does", (p) => check(parseUrdf(p.urdf(defaultsOf(p)))));

  it("handles awkward names and a range that leaves out zero", () => check(parseUrdf(
    `<robot name="2 Fast &amp; Ünusual"><link name="a"/><link name="b"/><joint name="it's &quot;odd&quot;" type="revolute">
     <parent link="a"/><child link="b"/><limit lower="0.50001" upper="0.9" velocity="0"/></joint></robot>`)));

  it("shows the same program in the app as the one that's exported", () => {
    const ctx = contextOf(parseUrdf(PRESETS[0].urdf(defaultsOf(PRESETS[0]))), { home: {} }, new Map(), true);
    const steps: Step[] = ["wait", "sweep"].map((snippet, i) => ({ id: i, snippet, values: snippetById(snippet).defaults(ctx) }));
    for (const repeat of [false, true]) {
      const lines = programLines(steps, repeat);
      expect(programPy(steps, repeat)).toContain(`\n${lines.join("\n")}\n`);
      expect(lines.filter((l) => l.trim().startsWith("robot.step("))).toHaveLength(2);
      expect(lines.includes("    while True:")).toBe(repeat);
    }
    expect(programLines([], true)).toEqual(["def program(robot):", "    pass"]);
    expect(programLines([{ ...steps[0], values: { seconds: NaN } }], false).at(-1)).toContain("seconds=..."); // a box that's been emptied
  });
  it("makes valid package names", () => {
    expect(["Arm", "my_robot", "2 Fast", "--", "a--B"].map(packageName)).toEqual(["arm_robot", "my_robot", "fast_robot", "my_robot", "a_b_robot"]);
  });

  it("replaces motor setup, keeps everything else, and brings meshes", () => {
    const robot = parseUrdf(`<robot name="m"><link name="a"><visual><geometry><mesh filename="package://x/meshes/a b.stl"/></geometry></visual></link><link name="b"/>
      <joint name="j" type="revolute"><parent link="a"/><child link="b"/><limit lower="0" upper="1" velocity="1" effort="1"/></joint>
      <gazebo reference="a"><mu1>0.3</mu1></gazebo><ros2_control name="old" type="system"/></robot>`);
    const files = rosWorkspace({ robot, assets: new Map([["bot/meshes/a b.stl", new Uint8Array([1])]]), measures: new Map(), fixed: true, poses: {}, steps: [], repeat: false, speed: 1 });
    const xml = files.get("m_robot_ws/src/m_robot/urdf/robot.urdf") as string;
    expect(xml).toContain("<mu1>0.3</mu1>");
    expect(xml).not.toContain('name="old"');
    expect(xml).toContain("package://m_robot/meshes/bot/meshes/a_b.stl");
    expect(files.has("m_robot_ws/src/m_robot/meshes/bot/meshes/a_b.stl")).toBe(true);
  });

  const quad = `<robot name="q"><link name="body"><inertial><mass value="4"/><inertia ixx="1" iyy="1" izz="1" ixy="0" ixz="0" iyz="0"/></inertial>
    <collision><geometry><box size="1 1 0.2"/></geometry></collision></link>${[1, 2, 3, 4].map((i) => `<link name="l${i}"/><joint name="j${i}" type="revolute">
    <parent link="body"/><child link="l${i}"/><axis xyz="0 1 0"/><limit lower="-1" upper="1" velocity="1" effort="9"/></joint>`).join("")}
    <gazebo><plugin filename="libgazebo_ros2_control.so" name="gazebo_ros2_control"/></gazebo></robot>`;
  const exported = (xml: string, fixed: boolean, paper?: string) => {
    const robot = parseUrdf(xml), files = rosWorkspace({ robot, assets: new Map(), measures: new Map(), fixed, poses: {}, steps: [], repeat: false, speed: 1, paper });
    return (path: string) => files.get(`q_robot_ws/src/q_robot/${path}`) as string;
  };
  it("puts the robot on its own paper in ROS's 3D view too", () => {
    expect(exported(quad, true, "#fde68a")("config/view.rviz")).toContain("Background Color: 253; 230; 138\n");
    expect(exported(quad, true)("config/view.rviz")).toMatch(/Background Color: \d+; \d+; \d+\n/); // a browser without 3D graphics has no paper to go by
  });

  it("stands a free robot on the ground and bolts a fixed one to it", () => {
    expect(looksFixed(parseUrdf(quad))).toBe(false);
    const free = exported(quad, false), bolted = exported(quad, true);
    expect(free("urdf/robot.urdf")).not.toContain('"world"');
    expect(free("q_robot/motors.py")).toContain('START_HEIGHT = "0.11"');
    expect(bolted("urdf/robot.urdf")).toContain('<origin xyz="0 0 0.1"');
    expect(bolted("q_robot/motors.py")).toContain('START_HEIGHT = "0"');
  });

  it("gives driven wheels a ball to roll on, and leaves the rest as it was", () => {
    const robot = parseUrdf(PRESETS.find((p) => p.id === "rover")!.urdf(defaultsOf(PRESETS.find((p) => p.id === "rover")!)).replace(/(<link name="left_wheel">)/, `$1<collision><origin xyz="0 0.02 0"/><geometry><box size="0.01 0.01 0.01"/></geometry></collision>`));
    const files = rosWorkspace({ robot, assets: new Map(), measures: new Map(), fixed: false, poses: {}, steps: [], repeat: false, speed: 1 });
    const shapes = (name: string) => parseUrdf(files.get("rover_robot_ws/src/rover_robot/urdf/robot.urdf") as string).links.find((l) => l.name === name)!;
    expect(shapes("right_wheel").collisions).toEqual([{ pose: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, geometry: { kind: "sphere", radius: 0.05 }, color: null }]);
    expect(shapes("left_wheel").collisions).toHaveLength(1); // the whole wheel, whatever it was made of
    expect(shapes("right_wheel").shapes.map((s) => s.geometry.kind)).toEqual(["cylinder", "box"]); // it still looks like a wheel
    expect(shapes("base_link").collisions.map((s) => s.geometry.kind)).toEqual(["box"]);
  });

  it("replaces an older Gazebo motor plugin", () => expect(exported(quad, false)("urdf/robot.urdf")).not.toContain("gazebo_ros2_control"));

  it("keeps joints off their limits in Gazebo, and tells them how fast to go", () => {
    const slide = `<robot name="q"><link name="a"/><link name="b"/><joint name="lift" type="prismatic"><parent link="a"/><child link="b"/><axis xyz="0 0 1"/>
      <limit lower="0" upper="0.3" velocity="0.013" effort="100"/></joint></robot>`, file = exported(slide, true), urdf = file("urdf/robot.urdf");
    expect(urdf).toContain('velocity="0.013"');
    const code = `import sys\nkit = {"__name__": "motors"}\nexec(sys.argv[1], kit)\nprint(kit["Gazebo"]().describe(sys.argv[2], ["a.yaml", "b.yaml"]))\nprint(kit["Pretend"]().describe(sys.argv[2], []))`;
    const [gazebo, pretend] = execFileSync("python3", ["-c", code, file("q_robot/motors.py"), urdf], { encoding: "utf8" }).split("</robot>");
    expect(gazebo).toContain('velocity="1000.0"');
    expect(gazebo).toContain('lower="-0.05"');
    expect(gazebo).toContain('<command_interface name="velocity"');
    expect(gazebo).not.toContain('<command_interface name="position"');
    expect(gazebo).toContain("<parameters>a.yaml</parameters><parameters>b.yaml</parameters>");
    expect(file("config/gazebo.yaml")).toContain('"lift": {p: 10.0');
    expect(pretend).toContain('velocity="0.013"');
    expect(pretend).toContain('<command_interface name="position"');
  });

  it("fills in every placeholder and writes Python and shell that parse", () => {
    const robot = parseUrdf(PRESETS[0].urdf(defaultsOf(PRESETS[0])));
    for (const [path, data] of rosWorkspace({ robot, assets: new Map(), measures: new Map(), fixed: true, poses: {}, steps: [], repeat: false, speed: 1 })) {
      const text = data as string;
      expect(text, path).not.toMatch(/__(?!init__|main__|name__|file__)[A-Z]+__/);
      if (path.endsWith(".py")) execFileSync("python3", ["-c", "import ast,sys; ast.parse(sys.stdin.read())"], { input: text });
      if (path.endsWith(".sh")) execFileSync("bash", ["-n"], { input: text });
    }
  });
});
