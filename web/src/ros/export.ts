// Writes a ROS 2 workspace for a robot and its program. Opinionated on purpose: one
// layout, one controller, one start command. Returns files only; zipping is the caller's job.
import { Box3, Vector3 } from "three";
import { type Assets, findAsset } from "../assets";
import { spaceOf } from "../stance";
import type { Measures } from "../solids";
import { edit, n } from "../urdf-edit";
import { type DrivenJoint, type Robot, drivenJoints, restOf } from "../robot";
import { type Poses, SNIPPETS, type Step, snippetById } from "../snippets";
import readmeTemplate from "./README.template.md?raw";
import motionPy from "./motion.py?raw";
import motorsPy from "./motors.py?raw";
import reportPy from "./report.py?raw";
import robotPy from "./robot.py?raw";
import launchPy from "./start.launch.py?raw";
import startSh from "./start.sh?raw";
import gazeboConfig from "./gazebo.config?raw";
import viewRviz from "./view.rviz?raw";

/** What the 3D views should look at, at rest. */
interface View { centre: Vector3; size: number }

export interface Project { robot: Robot; assets: Assets; measures: Measures; fixed: boolean; poses: Poses; steps: Step[]; repeat: boolean; speed: number }

/** ROS package names allow lowercase letters, digits and single underscores. The suffix
 *  also keeps the name clear of Python keywords and existing packages. */
export function packageName(robotName: string): string {
  const base = robotName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "") || "my";
  return base.endsWith("_robot") ? base : `${base}_robot`;
}

/** Strings, numbers and lists are written the same way in JSON, Python and YAML. */
const lit = (v: unknown): string => (Array.isArray(v) ? `[${v.map(lit).join(", ")}]` : JSON.stringify(v));
const float = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Old motor setups, for ROS or for Gazebo. Ours replaces them: two would claim the same joints. */
const isOldMotors = (el: Element) => el.tagName === "ros2_control"
  || (el.tagName === "plugin" && /ros2?_control/.test(`${el.getAttribute("filename")} ${el.getAttribute("name")}`));

export function urdfForRos({ robot, assets, measures, fixed }: Omit<Project, "poses" | "steps" | "repeat" | "speed">, pkg: string):
  { xml: string; meshes: Map<string, Uint8Array>; root: string; height: number; view: View } {
  const meshes = new Map<string, Uint8Array>();
  const safe = (path: string) => path.replace(/[^\w./-]/g, "_");
  const space = spaceOf(robot, measures) ?? new Box3(new Vector3(-0.5, -0.5, 0), new Vector3(0.5, 0.5, 1)), low = space.min.z;
  const bolt = fixed && !robot.links.some((l) => l.name === "world");
  const raised = bolt ? Math.max(0, -low) : 0, height = fixed ? 0 : 0.01 - low;
  const xml = edit(robot.xml, (x) => {
    for (const el of [...x.all("ros2_control"), ...x.all("plugin")]) if (isOldMotors(el)) el.remove();
    for (const el of x.all("mesh")) {
      const path = findAsset(assets, el.getAttribute("filename") ?? "");
      if (!path) continue;
      el.setAttribute("filename", `package://${pkg}/meshes/${safe(path)}`);
      meshes.set(safe(path), assets.get(path)!);
    }
    for (const j of robot.joints) {
      const limit = x.child(x.joint(j.name), "limit");
      if (limit && j.limit) limit.setAttribute("velocity", String(j.limit.velocity));
      if (limit && !limit.getAttribute("effort")) limit.setAttribute("effort", "10"); // required by ROS's URDF reader
    }
    // Simulators hold a link called "world" still. A base that reaches below its own origin is raised onto the ground.
    if (bolt) x.top.append(x.make("link", { name: "world" }), x.make("joint", { name: "world_to_base", type: "fixed" },
      x.make("parent", { link: "world" }), x.make("child", { link: robot.root }), x.make("origin", { xyz: `0 0 ${n(raised)}`, rpy: "0 0 0" })), "\n");

    const driven = new Map(drivenJoints(robot).map((j) => [j.name, j]));
    const moving = robot.joints.filter((j) => ["revolute", "continuous", "prismatic"].includes(j.type));
    x.top.append(x.make("ros2_control", { name: "motors", type: "system" },
      x.make("hardware", {}, x.make("plugin", {}, "mock_components/GenericSystem")), // motors.py swaps this for Gazebo's
      ...moving.map((j) => {
        const d = driven.get(j.name);
        const source = j.mimic && driven.get(j.mimic.joint);
        const start = d ? restOf(d) : j.mimic ? j.mimic.offset + j.mimic.multiplier * (source ? restOf(source) : 0) : 0;
        const state = x.make("state_interface", { name: "position" }, x.make("param", { name: "initial_value" }, float(start)));
        return x.make("joint", { name: j.name }, ...(d ? [x.make("command_interface", { name: "position" })] : []), state);
      })), "\n");
  });
  // Textures and material files are named inside the meshes, so they travel along.
  if (meshes.size) for (const [path, data] of assets) if (/\.(png|jpe?g|mtl|bin)$/i.test(path)) meshes.set(safe(path), data);
  return { xml, meshes, root: bolt ? "world" : robot.root, height, view: { centre: space.getCenter(new Vector3()).add(new Vector3(0, 0, raised)), size: space.getSize(new Vector3()).length() } };
}

export function programPy(steps: Step[], repeat: boolean): string {
  const calls = steps.flatMap((s, i) => {
    const { python, title } = snippetById(s.snippet);
    return [`robot.step(${lit(`${i + 1}. ${title}`)})`, `${python.name}(robot, ${Object.entries(python.args(s.values)).map(([k, v]) => `${k}=${lit(v)}`).join(", ")})`];
  });
  const body = repeat && calls.length ? ["while True:", ...calls.map((c) => `    ${c}`)] : calls.length ? calls : ["pass"];
  const used = [...new Set(steps.map((s) => snippetById(s.snippet).python.name))].sort();
  return `"""The program you made in the browser.

Re-exporting replaces this file. To make your own copy, run: bash start.sh mine
"""
from .robot import run
${used.length ? `from .snippets import ${used.join(", ")}\n` : ""}

def program(robot):
${body.map((l) => `    ${l}`).join("\n")}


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

const controllersYaml = (joints: DrivenJoint[]) => `controller_manager:
  ros__parameters:
    update_rate: 100
    joint_state_broadcaster:
      type: joint_state_broadcaster/JointStateBroadcaster
    joints_controller:
      type: joint_trajectory_controller/JointTrajectoryController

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

# Gazebo only: how firmly simulated motors follow their targets. The usual 0.1 lags by several degrees.
gz_ros_control:
  ros__parameters:
    position_proportional_gain: 0.5
`;

const packageXml = (pkg: string) => `<?xml version="1.0"?>
<package format="3">
  <name>${pkg}</name>
  <version>0.1.0</version>
  <description>A robot made with robotsketch</description>
  <maintainer email="you@example.com">You</maintainer>
  <license>MIT</license>

${["ament_index_python", "control_msgs", "controller_manager", "gz_ros2_control", "hardware_interface", "joint_state_broadcaster", "joint_trajectory_controller",
    "launch", "launch_ros", "python3-yaml", "rclpy", "robot_state_publisher", "ros_gz_bridge", "ros_gz_sim", "rviz2", "sensor_msgs", "trajectory_msgs"]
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
        *files_in("config"), *files_in("launch"), *files_in("meshes"), *files_in("urdf"),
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
  if (!joints.length) throw new Error("This robot has no joints with limits, so there is nothing for ROS to move.");
  const { xml, meshes, root, height, view } = urdfForRos(p, pkg);
  // Both views look at the robot from the front left and a little above, far enough back to see it move.
  const c = view.centre, away = Math.max(0.5, view.size * 1.6), yaw = 0.7, pitch = 0.35;
  const camera = [c.x + away * Math.cos(pitch) * Math.cos(yaw), c.y + away * Math.cos(pitch) * Math.sin(yaw), c.z + height + away * Math.sin(pitch), 0, pitch, yaw + Math.PI].map((v) => n(v)).join(" ");
  const fill = (s: string) => s.replaceAll("__PACKAGE__", pkg).replaceAll("__ROOT__", () => lit(root))
    .replaceAll("__HEIGHT__", n(height)).replaceAll("__CAMERA__", camera).replaceAll("__DISTANCE__", n(away)).replaceAll("__FOCUS__", `{X: ${n(c.x)}, Y: ${n(c.y)}, Z: ${n(c.z)}}`).replaceAll("__TITLE__", pkg).replaceAll("__EXAMPLE__", () => `${lit(joints[0].name)}: 0`);
  const ws = `${pkg}_ws`, src = `${ws}/src/${pkg}`, code = `${src}/${pkg}`;
  const files = new Map<string, string | Uint8Array>([
    [`${ws}/README.md`, fill(readmeTemplate)],
    [`${ws}/start.sh`, fill(startSh)],
    [`${src}/package.xml`, packageXml(pkg)],
    [`${src}/setup.py`, setupPy(pkg)],
    [`${src}/setup.cfg`, `[develop]\nscript_dir=$base/lib/${pkg}\n[install]\ninstall_scripts=$base/lib/${pkg}\n`],
    [`${src}/resource/${pkg}`, ""],
    [`${src}/urdf/robot.urdf`, xml],
    [`${src}/config/settings.yaml`, settingsYaml(p.poses, p.speed)],
    [`${src}/config/controllers.yaml`, controllersYaml(joints)],
    [`${src}/config/gazebo.config`, fill(gazeboConfig)],
    [`${src}/config/view.rviz`, fill(viewRviz)],
    [`${src}/launch/start.launch.py`, fill(launchPy)],
    [`${code}/__init__.py`, ""],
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
