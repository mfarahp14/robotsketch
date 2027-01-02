// Writes a ROS 2 workspace for a robot and its program. Opinionated on purpose: one
// layout, one controller, one start command. Returns files only; zipping is the caller's job.
import { Box3, Color, Euler, Vector3 } from "three";
import { type Assets, findAsset } from "../assets";
import { BLOCK_COLOUR, type Block, TABLE_COLOUR, type Upright } from "../block";
import { limbsOf, spaceOf, standing } from "../stance";
import { type Wheels, findWheels } from "../wheels";
import { collidable } from "../meshes";
import { PAPERS, rgb } from "../paper";
import { PICTURE, type Sight, TAG_SIZE, tagMatrix } from "../sight";
import { type Measures, estimate } from "../solids";
import { edit, n } from "../urdf-edit";
import { type DrivenJoint, type Robot, drivenJoints, restOf, toShown, poseMatrix } from "../robot";
import { type Poses, SNIPPETS, type Step, snippetById } from "../snippets";
import readmeTemplate from "./README.template.md?raw";
import cameraPy from "./camera.py?raw";
import motionPy from "./motion.py?raw";
import motorsPy from "./motors.py?raw";
import reportPy from "./report.py?raw";
import robotPy from "./robot.py?raw";
import launchPy from "./start.launch.py?raw";
import startSh from "./start.sh?raw";
import gazeboConfig from "./gazebo.config?raw";
import viewRviz from "./view.rviz?raw";
import { WORLD, tagPdf, tagPng, tagSdf } from "./tag";

/** What the 3D views should look at, at rest. */
interface View { centre: Vector3; size: number }

/** `paper` is the colour the robot is drawn on, which ROS's 3D view takes over, `block` is what there is to pick up in Gazebo, and `sight` the camera and the tag, if the program looks for it. */
export interface Project { robot: Robot; assets: Assets; measures: Measures; fixed: boolean; poses: Poses; steps: Step[]; repeat: boolean; speed: number; paper?: string; block?: Block | null; sight?: Sight | null }

/** What the camera is called in the exported URDF. camera.py and Gazebo find it by this. */
const CAMERA = "robotsketch_camera";

/** ROS package names allow lowercase letters, digits and single underscores. The suffix
 *  also keeps the name clear of Python keywords and existing packages. */
export function packageName(robotName: string): string {
  const base = robotName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "") || "my";
  return base.endsWith("_robot") ? base : `${base}_robot`;
}

/** Strings, numbers and lists are written the same way in JSON, Python and YAML. A number that isn't filled in yet is written as dots. */
const lit = (v: unknown): string => (Array.isArray(v) ? `[${v.map(lit).join(", ")}]` : Number.isNaN(v) ? "..." : JSON.stringify(v));
const round = (v: number) => Number(v.toFixed(6));
const float = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Old motor setups, for ROS or for Gazebo. Ours replaces them: two would claim the same joints. */
const isOldMotors = (el: Element) => el.tagName === "ros2_control"
  || (el.tagName === "plugin" && /ros2?_control/.test(`${el.getAttribute("filename")} ${el.getAttribute("name")}`));

/** Plugins for the old Gazebo. The new one has none of them, and some robots don't load at all with them in. */
const isOldPlugin = (el: Element) => el.tagName === "plugin" && /gazebo/i.test(el.getAttribute("filename") ?? "");

export function urdfForRos({ robot, assets, measures, fixed, sight }: Omit<Project, "poses" | "steps" | "repeat" | "speed" | "block">, pkg: string, wheels: Wheels | null):
  { xml: string; meshes: Map<string, Uint8Array>; root: string; height: number; view: View } {
  const meshes = new Map<string, Uint8Array>();
  const safe = (path: string) => path.replace(/[^\w./-]/g, "_");
  const space = spaceOf(robot, measures) ?? new Box3(new Vector3(-0.5, -0.5, 0), new Vector3(0.5, 0.5, 1)), low = space.min.z;
  const bolt = fixed && !robot.links.some((l) => l.name === "world");
  const raised = fixed ? standing(robot, measures, true) : 0, height = fixed ? 0 : 0.01 - low;
  const xml = edit(robot.xml, (x) => {
    for (const el of [...x.all("ros2_control"), ...x.all("plugin")]) if (isOldMotors(el) || isOldPlugin(el)) el.remove();
    const extras = [...x.top.children].filter((c) => c.tagName === "gazebo");
    // Joints written only for a simulator tie parts together in ways the browser can't show, and may lock the ones it drives.
    for (const g of extras) for (const el of [...g.children]) if (el.tagName === "joint") el.remove();
    // Whatever a driving robot leans on besides its wheels slides, as casters do. Otherwise it drags like rubber.
    if (wheels) for (const name of limbsOf(robot).base) {
      const gripped = extras.some((g) => g.getAttribute("reference") === name && g.querySelector("mu1, mu"));
      if (!gripped && robot.links.find((l) => l.name === name)!.collisions.length) x.top.append(x.make("gazebo", { reference: name }, x.make("mu1", {}, "0.01"), x.make("mu2", {}, "0.01")), "\n");
    }
    // A wheel's flat rim touches the floor at one edge or the other, never along its whole width, so the robot would turn too
    // far or not far enough. A ball touches right below the axle, which is where the wheel controller counts from.
    if (wheels) for (const name of [...wheels.left, ...wheels.right]) {
      const held = robot.joints.find((j) => j.name === name)!.child;
      x.collide(robot.links.find((l) => l.name === held)!, [{ pose: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, geometry: { kind: "sphere", radius: wheels.radius }, color: null }]);
    }
    // Gazebo ignores a size of zero and uses one of its own, which can be as big as the robot.
    for (const el of x.all("collision")) {
      const shape = el.querySelector("box, sphere, cylinder");
      const sizes = shape && ["size", "radius", "length"].flatMap((k) => shape.getAttribute(k)?.trim().split(/\s+/).map(Number) ?? []);
      if (sizes?.some((v) => !(v > 0))) el.remove();
    }
    const sensors = new Set<string>(); // Gazebo joins parts that are fixed together, and then refuses two sensors with one name
    for (const el of x.all("sensor")) {
      const name = el.getAttribute("name") ?? "sensor";
      let free = name;
      for (let i = 2; sensors.has(free); i++) free = `${name}_${i}`;
      if (free !== name) el.setAttribute("name", free);
      sensors.add(free);
    }
    for (const el of x.all("mesh")) {
      const path = findAsset(assets, el.getAttribute("filename") ?? "");
      if (!path) continue;
      const plain = el.parentElement?.parentElement?.tagName === "collision" && collidable(path, assets), name = plain ? `${safe(path)}.stl` : safe(path);
      el.setAttribute("filename", `package://${pkg}/meshes/${name}`);
      meshes.set(name, plain || assets.get(path)!);
    }
    for (const j of robot.joints) {
      const limit = x.child(x.joint(j.name), "limit");
      // Some files write an endless joint as one with a huge range. Say what it is, so the program reads it the same way.
      if (j.type === "continuous" && limit) { x.joint(j.name).setAttribute("type", "continuous"); limit.removeAttribute("lower"); limit.removeAttribute("upper"); }
      // A robot that comes with its own anchor is raised by moving the joints that hold on to it.
      if (!bolt && raised && j.parent === robot.root) {
        const el = x.joint(j.name), at = x.child(el, "origin") ?? el.appendChild(x.make("origin", {})), { xyz: [ox, oy, oz] } = j.pose;
        at.setAttribute("xyz", `${n(ox)} ${n(oy)} ${n(oz + raised)}`);
      }
      if (limit && j.limit) limit.setAttribute("velocity", String(j.limit.velocity));
      // ROS's wheel controller expects every wheel to turn forwards the same way round.
      if (wheels?.backwards.includes(j.name)) x.child(x.joint(j.name), "axis")?.setAttribute("xyz", j.axis.map((v) => n(-v || 0)).join(" "));
      if (limit && !limit.getAttribute("effort")) limit.setAttribute("effort", "10"); // required by ROS's URDF reader
    }
    if (sight) {
      // A robot that was exported before has this camera already. The new one takes its place.
      const old = robot.joints.find((j) => j.child === CAMERA), onOld = old && sight.spot.link === CAMERA, holder = onOld ? old.parent : sight.spot.link;
      if (old) for (const el of [...x.top.children]) if (el.getAttribute("reference") === CAMERA || (el.tagName === "link" && el.getAttribute("name") === CAMERA) || el === x.joint(old.name)) el.remove();
      const m = onOld ? poseMatrix(old.pose).multiply(sight.mount) : sight.mount, { x: roll, y: pitch, z: yaw } = new Euler().setFromRotationMatrix(m, "ZYX"), at = new Vector3().setFromMatrixPosition(m);
      const view = x.make("camera", {}, x.make("horizontal_fov", {}, n((PICTURE.across * Math.PI) / 180)), x.make("image", {}, x.make("width", {}, String(PICTURE.width)), x.make("height", {}, String(PICTURE.height))), x.make("clip", {}, x.make("near", {}, "0.02"), x.make("far", {}, "30")));
      x.top.append(x.make("link", { name: CAMERA }), "\n", x.make("joint", { name: `${CAMERA}_mount`, type: "fixed" }, x.make("parent", { link: holder }), x.make("child", { link: CAMERA }), x.make("origin", { xyz: [at.x, at.y, at.z].map((v) => n(v)).join(" "), rpy: [roll, pitch, yaw].map((v) => n(v, 10)).join(" ") })), "\n",
        x.make("gazebo", { reference: CAMERA }, x.make("sensor", { name: CAMERA, type: "camera" }, x.make("topic", {}, "camera/image_raw"), x.make("update_rate", {}, "10"), x.make("always_on", {}, "1"), view)), "\n");
    }
    // Simulators hold a link called "world" still. A base that reaches below its own origin is raised onto the ground.
    if (bolt) x.top.append(x.make("link", { name: "world" }), x.make("joint", { name: "world_to_base", type: "fixed" },
      x.make("parent", { link: "world" }), x.make("child", { link: robot.root }), x.make("origin", { xyz: `0 0 ${n(raised)}`, rpy: "0 0 0" })), "\n");

    const rolls = new Set(wheels ? [...wheels.left, ...wheels.right] : []);
    const driven = new Map(drivenJoints(robot).map((j) => [j.name, j]));
    const moving = robot.joints.filter((j) => ["revolute", "continuous", "prismatic"].includes(j.type));
    x.top.append(x.make("ros2_control", { name: "motors", type: "system" },
      x.make("hardware", {}, x.make("plugin", {}, "mock_components/GenericSystem"), // motors.py swaps this for Gazebo's
        ...(rolls.size ? [x.make("param", { name: "calculate_dynamics" }, "true")] : [])), // so pretend wheels turn
      ...moving.map((j) => {
        const d = driven.get(j.name);
        const source = j.mimic && driven.get(j.mimic.joint);
        const start = d ? restOf(d) : j.mimic ? j.mimic.offset + j.mimic.multiplier * (source ? restOf(source) : 0) : 0;
        const state = x.make("state_interface", { name: "position" }, x.make("param", { name: "initial_value" }, float(start)));
        return x.make("joint", { name: j.name }, ...(d ? [x.make("command_interface", { name: "position" })] : rolls.has(j.name) ? [x.make("command_interface", { name: "velocity" })] : []),
          state, ...(rolls.has(j.name) ? [x.make("state_interface", { name: "velocity" })] : []));
      })), "\n");
  });
  // Textures and material files are named inside the meshes, so they travel along.
  if (meshes.size) for (const [path, data] of assets) if (/\.(png|jpe?g|mtl|bin)$/i.test(path)) meshes.set(safe(path), data);
  return { xml, meshes, root: bolt ? "world" : robot.root, height, view: { centre: space.getCenter(new Vector3()).add(new Vector3(0, 0, raised)), size: space.getSize(new Vector3()).length() } };
}

/** The line of Python that runs a step. */
export function callOf(s: Step): string {
  const { python } = snippetById(s.snippet);
  return `${python.name}(robot, ${Object.entries(python.args(s.values)).map(([k, v]) => `${k}=${lit(v)}`).join(", ")})`;
}
/** The program as a Python function. Every step is two lines: its name, and the call that does it. */
export function programLines(steps: Step[], repeat: boolean): string[] {
  const calls = steps.flatMap((s, i) => [`robot.step(${lit(`${i + 1}. ${snippetById(s.snippet).title}`)})`, callOf(s)]);
  const body = repeat && calls.length ? ["while True:", ...calls.map((c) => `    ${c}`)] : calls.length ? calls : ["pass"];
  return ["def program(robot):", ...body.map((l) => `    ${l}`)];
}
export function programPy(steps: Step[], repeat: boolean): string {
  const used = [...new Set(steps.map((s) => snippetById(s.snippet).python.name))].sort();
  return `"""The program you made in the browser.

Re-exporting replaces this file. To make your own copy, run: bash start.sh mine
"""
from .robot import run
${used.length ? `from .snippets import ${used.join(", ")}\n` : ""}

${programLines(steps, repeat).join("\n")}


def main():
    run(program)
`;
}

export const snippetsPy = () => `"""The snippets library: behaviours that work on any robot with the right joints.

Generated by robotsketch: re-exporting replaces this file.
"""


${SNIPPETS.map((s) => s.python.source).join("\n\n")}`;

function settingsYaml(poses: Poses, speed: number): string {
  const body = Object.entries(poses).map(([name, joints]) =>
    `  ${lit(name)}:\n${Object.entries(joints).map(([j, v]) => `    ${lit(j)}: ${v}`).join("\n")}`);
  return `# How fast to move, as a share of each joint's own speed limit (more than 0, up to 1).
speed: ${speed}

# Saved poses, in degrees for turning joints and metres for sliding ones.
poses:${body.length ? `\n${body.join("\n")}` : " {}"}
`;
}

const controllersYaml = (joints: DrivenJoint[], wheels: Wheels | null, root: string) => `controller_manager:
  ros__parameters:
    update_rate: 100
    joint_state_broadcaster:
      type: joint_state_broadcaster/JointStateBroadcaster
${joints.length ? `    joints_controller:
      type: joint_trajectory_controller/JointTrajectoryController
` : ""}${wheels ? `    wheels_controller:
      type: diff_drive_controller/DiffDriveController
` : ""}${joints.length ? `
joints_controller:
  ros__parameters:
    joints: ${lit(joints.map((j) => j.name))}
    command_interfaces: ["position"]
    state_interfaces: ["position"]
    # A move only counts as done if every joint gets there. In radians and metres.
    constraints:
      goal_time: 2.0
      stopped_velocity_tolerance: 0.0
${joints.map((j) => `      ${lit(j.name)}: {goal: ${j.type === "prismatic" ? 0.01 : 0.03}}`).join("\n")}
` : ""}${wheels ? `
wheels_controller:
  ros__parameters:
    left_wheel_names: ${lit(wheels.left)}
    right_wheel_names: ${lit(wheels.right)}
    # In metres. If a real robot drives or turns too far or not far enough, measure these again.
    wheel_radius: ${float(round(wheels.radius))}
    wheel_separation: ${float(round(wheels.separation))}
    base_frame_id: ${lit(root)}
    odom_frame_id: odom
    # The fastest it may go, in metres and radians per second.
    linear.x.max_velocity: ${float(round(wheels.radius * wheels.speed))}
    angular.z.max_velocity: ${float(round((2 * wheels.radius * wheels.speed) / wheels.separation))}
` : ""}`;

/** Gazebo's own position control brakes too late for a weak motor, which then swings around its target without end. */
const gazeboYaml = (joints: DrivenJoint[]) => `# Gazebo only, on top of controllers.yaml. Joints are told how fast to go: the planned speed, plus a correction
# of p times how far behind they are. A higher p follows more firmly, but makes weak motors overshoot.
${joints.length ? `joints_controller:
  ros__parameters:
    command_interfaces: ["velocity"]
    state_interfaces: ["position", "velocity"]
    gains:
${joints.map((j) => `      ${lit(j.name)}: {p: 10.0, i: 0.0, d: 0.0, ff_velocity_scale: 1.0}`).join("\n")}
` : `/**:
  ros__parameters: {}
`}`;

/** What the program needs to know to look for the tag. The place of the tag is only for pretend motors: with pictures, the robot has to find it. */
function cameraYaml({ tag }: Sight, height: number, centre: [number, number]): string {
  const at = new Vector3().setFromMatrixPosition(tagMatrix(tag));
  return `# How wide the black square of your printed tag is, in metres. Measure it: the distance to the tag is worked out from this.
tag_size: ${TAG_SIZE}

# Pretend motors have no camera, so the program works out whether it would see a tag that stands here (metres, from where the
# robot starts). In Gazebo this isn't used.
pretend:
  tag: [${[at.x, at.y, at.z - height].map((v) => n(v)).join(", ")}]
  tag_faces: ${n(tag.left + 180)}
  turns_about: [${centre.map((v) => n(v)).join(", ")}]
  sees_across: ${PICTURE.across}
  width: ${PICTURE.width}
  height: ${PICTURE.height}
`;
}
const detectorYaml = `# For ROS's AprilTag detector (apriltag_ros). The size of the tag is in camera.yaml.
/**:
  ros__parameters:
    family: "36h11"
    max_hamming: 0  # no guessing at squares it can't read
    tag:
      ids: [0]
      frames: ["tag"]
    detector:
      decimate: 1.0  # 2.0 is faster, but misses tags beyond about 1.5 metres
`;

/** A colour as Gazebo writes them. */
const paintOf = (colour: string) => [...new Color(colour).convertLinearToSRGB().toArray().map((v) => v.toFixed(2)), 1].join(" ");
/** A box for Gazebo. With `loose` it can be picked up; otherwise it stands where it is. */
function boxSdf(name: string, { size, at, yaw }: Upright, colour: string, loose: boolean): string {
  const box = `<geometry><box><size>${size.map((v) => n(v)).join(" ")}</size></box></geometry>`, paint = paintOf(colour);
  const { mass, ixx, iyy, izz } = estimate([{ pose: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, geometry: { kind: "box", size }, color: null }], new Map())!;
  return `<?xml version="1.0"?>
<sdf version="1.9">
  <model name="${name}">${loose ? "" : "\n    <static>true</static>"}
    <link name="${name}">
      <pose>${[...at, 0, 0, yaw].map((v) => n(v)).join(" ")}</pose>${loose ? `
      <inertial><mass>${n(mass)}</mass><inertia><ixx>${n(ixx)}</ixx><iyy>${n(iyy)}</iyy><izz>${n(izz)}</izz><ixy>0</ixy><ixz>0</ixz><iyz>0</iyz></inertia></inertial>` : ""}
      <collision name="shape">${box}</collision>
      <visual name="look">${box}<material><ambient>${paint}</ambient><diffuse>${paint}</diffuse></material></visual>
    </link>
  </model>
</sdf>
`;
}

/** Said in the README of robots that can be driven. */
const drivingMd = `
## Drive it yourself

With the robot running, open a second terminal:

    sudo apt install ros-jazzy-teleop-twist-keyboard
    source /opt/ros/jazzy/setup.bash
    ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args -p stamped:=true -r cmd_vel:=/wheels_controller/cmd_vel

Keep that terminal selected and use the keys it lists. Other ROS tools can drive the robot through the same \`/wheels_controller/cmd_vel\`.

The robot only knows how far its wheels have turned. If they slip or scrub, it ends up a little off without noticing, and that adds up over a long drive.
`;

/** Said in the README of robots that look for the tag. */
const seeingMd = `
## What the camera does

The program looks for a printed tag. \`tag.pdf\` is that tag: print it at 100%, so that the black square is 16 cm wide.

- **Pretend motors** have no camera, so the program works out what it would see.
- **Gazebo** draws pictures, and ROS's AprilTag detector finds the tag in them. Nobody tells the robot where the tag is. To see the pictures, open a second terminal and run:

      sudo apt install ros-jazzy-rqt-image-view
      source /opt/ros/jazzy/setup.bash
      ros2 run rqt_image_view rqt_image_view /camera/image_raw

- **A real camera** isn't set up by this project yet, just as real motors aren't. When you add yours to \`motors.py\`, give them \`camera = "pictures"\` and start the \`detector\` with them, as Gazebo's do. The camera's driver has to publish \`/camera/image_raw\` and \`/camera/camera_info\`, and has to be calibrated, or the distances will be off.

In your own program, \`robot.sees_tag()\` says whether the tag is in the picture, and \`robot.face_tag(seconds=1)\` then turns to face it.
`;

const packageXml = (pkg: string, sees: boolean) => `<?xml version="1.0"?>
<package format="3">
  <name>${pkg}</name>
  <version>0.1.0</version>
  <description>A robot made with robotsketch</description>
  <maintainer email="you@example.com">You</maintainer>
  <license>MIT</license>

${["ament_index_python", "control_msgs", "controller_manager", "diff_drive_controller", "geometry_msgs", "gz_ros2_control", "hardware_interface", "joint_state_broadcaster", "joint_trajectory_controller",
    "launch", "launch_ros", ...(sees ? ["apriltag_msgs", "apriltag_ros", "tf2_msgs"] : []), "nav_msgs", "python3-yaml", "rclpy", "robot_state_publisher", "ros_gz_bridge", "ros_gz_sim", "rviz2", "sensor_msgs", "trajectory_msgs"]
    .map((d) => `  <exec_depend>${d}</exec_depend>`).join("\n")}

  <export><build_type>ament_python</build_type></export>
</package>
`;

const setupPy = (pkg: string) => `import os

from setuptools import setup

PACKAGE = "${pkg}"


def files_in(folder):
    """Install a folder with its subfolders, as data_files wants it."""
    return [
        (os.path.join("share", PACKAGE, path), [os.path.join(path, name) for name in names])
        for path, _, names in os.walk(folder) if names
    ]


setup(
    name=PACKAGE,
    version="0.1.0",
    packages=[PACKAGE],
    data_files=[
        ("share/ament_index/resource_index/packages", ["resource/" + PACKAGE]),
        ("share/" + PACKAGE, ["package.xml"]),
        *files_in("config"), *files_in("launch"), *files_in("meshes"), *files_in("things"), *files_in("urdf"),
    ],
    install_requires=["setuptools"],
    zip_safe=True,
    entry_points={
        "console_scripts": [
            f"browser_program = {PACKAGE}.browser_program:main",
            f"my_program = {PACKAGE}.my_program:main",
        ],
    },
)
`;

/** Every file of the workspace, keyed by path. */
export function rosWorkspace(p: Project): Map<string, string | Uint8Array> {
  const pkg = packageName(p.robot.name);
  const joints = drivenJoints(p.robot);
  const found = findWheels(p.robot, p.measures, p.fixed), wheels = typeof found === "string" ? null : found;
  if (!joints.length && !wheels) throw new Error("This robot has no wheels to drive on and no joints with limits, so there is nothing for ROS to move.");
  const { xml, meshes, root, height, view } = urdfForRos(p, pkg, wheels);
  // Both views look at the robot from the front left and a little above, far enough back to see it move.
  const c = view.centre, away = Math.max(0.5, view.size * 1.6), yaw = 0.7, pitch = 0.35;
  const camera = [c.x + away * Math.cos(pitch) * Math.cos(yaw), c.y + away * Math.cos(pitch) * Math.sin(yaw), c.z + height + away * Math.sin(pitch), 0, pitch, yaw + Math.PI].map((v) => n(v)).join(" ");
  const examples = [
    ...(joints.length ? [[`robot.move_to({${lit(joints[0].name)}: ${restOf(joints[0]) ? float(round(toShown(joints[0], restOf(joints[0])))) : 0}}, seconds=2)`, "degrees and metres"], ["robot.where()", "where every joint is now"]] : []),
    ...(wheels ? [["robot.drive(0.5, seconds=2)", "metres, minus for backwards"], ["robot.turn(90, seconds=2)", "degrees to the left, minus for right"]] : []),
  ];
  const things = [...(p.sight ? [["tag", tagSdf(p.sight.tag, pkg, paintOf(TABLE_COLOUR))]] : []), ...(p.block ? [["block", boxSdf("block", p.block, BLOCK_COLOUR, true)], ...p.block.tables.map((t, i) => [`table_${i + 1}`, boxSdf(`table_${i + 1}`, t, TABLE_COLOUR, false)])] : [])];
  const fill = (s: string) => s.replaceAll("__PACKAGE__", pkg).replaceAll("__ROOT__", () => lit(root)).replaceAll("__STILL__", () => (wheels ? "odom" : lit(root)))
    .replaceAll("__CELLS__", wheels ? "200" : "20").replaceAll("__FLOOR__", p.fixed ? "0" : n(-standing(p.robot, p.measures, false)))
    .replaceAll("__PICKING__", p.block ? " There's a yellow block to pick up, on a table." : "")
    .replaceAll("__DRIVING__", wheels ? drivingMd : "").replaceAll("__EXAMPLES__", () => examples.map(([code, says]) => `    ${code.padEnd(44)} # ${says}`).join("\n"))
    .replaceAll("__SEES__", p.sight ? "True" : "False").replaceAll("__SEEING__", p.sight ? seeingMd : "").replaceAll("__THINGS__", lit(things.map(([name]) => name))).replaceAll("__HEIGHT__", n(height)).replaceAll("__CAMERA__", camera).replaceAll("__DISTANCE__", n(away)).replaceAll("__FOCUS__", `{X: ${n(c.x)}, Y: ${n(c.y)}, Z: ${n(c.z)}}`).replaceAll("__TITLE__", pkg).replaceAll("__PAPER__", rgb(p.paper ?? PAPERS.sky).join("; "));
  const ws = `${pkg}_ws`, src = `${ws}/src/${pkg}`, code = `${src}/${pkg}`;
  const files = new Map<string, string | Uint8Array>([
    [`${ws}/README.md`, fill(readmeTemplate)],
    [`${ws}/start.sh`, fill(startSh)],
    [`${src}/package.xml`, packageXml(pkg, !!p.sight)],
    [`${src}/setup.py`, setupPy(pkg)],
    [`${src}/setup.cfg`, `[develop]\nscript_dir=$base/lib/${pkg}\n[install]\ninstall_scripts=$base/lib/${pkg}\n`],
    [`${src}/resource/${pkg}`, ""],
    [`${src}/urdf/robot.urdf`, xml],
    [`${src}/config/settings.yaml`, settingsYaml(p.poses, p.speed)],
    [`${src}/config/controllers.yaml`, controllersYaml(joints, wheels, p.robot.root)],
    [`${src}/config/gazebo.yaml`, gazeboYaml(joints)],
    [`${src}/config/gazebo.config`, fill(gazeboConfig)],
    [`${src}/config/view.rviz`, fill(viewRviz)],
    ...things.map(([name, sdf]): [string, string] => [`${src}/things/${name}.sdf`, sdf]),
    ...(p.sight ? [[`${ws}/tag.pdf`, tagPdf()], [`${src}/things/tag.png`, tagPng()], [`${src}/config/world.sdf`, WORLD], [`${src}/config/detector.yaml`, detectorYaml],
      [`${src}/config/camera.yaml`, cameraYaml(p.sight, p.fixed ? 0 : standing(p.robot, p.measures, false), wheels?.centre ?? [0, 0])]] as [string, string | Uint8Array][] : []),
    [`${src}/launch/start.launch.py`, fill(launchPy)],
    [`${code}/__init__.py`, ""],
    [`${code}/camera.py`, cameraPy],
    [`${code}/motion.py`, motionPy],
    [`${code}/motors.py`, fill(motorsPy)],
    [`${code}/report.py`, reportPy],
    [`${code}/robot.py`, fill(robotPy)],
    [`${code}/snippets.py`, snippetsPy()],
    [`${code}/browser_program.py`, programPy(p.steps, p.repeat)],
  ]);
  for (const [path, data] of meshes) files.set(`${src}/meshes/${path}`, data);
  return files;
}
