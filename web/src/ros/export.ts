// Writes a ROS 2 workspace for a robot and its program. Opinionated on purpose: one
// layout, one controller, one start command. Returns files only; zipping is the caller's job.
import { type Assets, findAsset } from "../assets";
import { type Robot, drivenJoints, restOf } from "../robot";
import { type Poses, SNIPPETS, type Step, snippetById } from "../snippets";
import readmeTemplate from "./README.template.md?raw";
import motionPy from "./motion.py?raw";
import robotPy from "./robot.py?raw";
import launchPy from "./start.launch.py?raw";
import startSh from "./start.sh?raw";
import viewRviz from "./view.rviz?raw";

export interface Project { robot: Robot; assets: Assets; poses: Poses; steps: Step[]; repeat: boolean; speed: number }

/** ROS package names allow lowercase letters, digits and single underscores. The suffix
 *  also keeps the name clear of Python keywords and existing packages. */
export function packageName(robotName: string): string {
  const base = robotName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "") || "my";
  return base.endsWith("_robot") ? base : `${base}_robot`;
}

/** Strings, numbers and lists are written the same way in JSON, Python and YAML. */
const lit = (v: unknown): string => (Array.isArray(v) ? `[${v.map(lit).join(", ")}]` : JSON.stringify(v));
const float = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

export function urdfForRos(robot: Robot, assets: Assets, pkg: string): { xml: string; meshes: Map<string, Uint8Array> } {
  const doc = new DOMParser().parseFromString(robot.xml, "application/xml");
  const top = doc.documentElement;
  // Ours replaces any motor setup the file came with: two would claim the same joints.
  for (const el of [...top.children]) if (el.tagName === "ros2_control") el.remove();

  const meshes = new Map<string, Uint8Array>();
  const safe = (path: string) => path.replace(/[^\w./-]/g, "_");
  for (const el of [...doc.getElementsByTagName("mesh")]) {
    const path = findAsset(assets, el.getAttribute("filename") ?? "");
    if (!path) continue;
    el.setAttribute("filename", `package://${pkg}/meshes/${safe(path)}`);
    meshes.set(safe(path), assets.get(path)!);
  }
  // Textures and material files are named inside the meshes, so they travel along.
  if (meshes.size) for (const [path, data] of assets) if (/\.(png|jpe?g|mtl|bin)$/i.test(path)) meshes.set(safe(path), data);

  const speeds = new Map(robot.joints.map((j) => [j.name, j.limit?.velocity]));
  for (const el of [...top.children].filter((c) => c.tagName === "joint")) {
    const limit = [...el.children].find((c) => c.tagName === "limit");
    const speed = speeds.get(el.getAttribute("name") ?? "");
    if (limit && speed !== undefined) limit.setAttribute("velocity", String(speed));
    if (limit && !limit.getAttribute("effort")) limit.setAttribute("effort", "10"); // required by ROS's URDF reader
  }

  const make = (tag: string, attrs: Record<string, string> = {}, ...children: (Element | string)[]) => {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const driven = new Map(drivenJoints(robot).map((j) => [j.name, j]));
  const moving = robot.joints.filter((j) => ["revolute", "continuous", "prismatic"].includes(j.type));
  const control = make("ros2_control", { name: "motors", type: "system" },
    make("hardware", {}, make("plugin", {}, "mock_components/GenericSystem")),
    ...moving.map((j) => {
      const d = driven.get(j.name);
      const source = j.mimic && driven.get(j.mimic.joint);
      const start = d ? restOf(d) : j.mimic ? j.mimic.offset + j.mimic.multiplier * (source ? restOf(source) : 0) : 0;
      const state = make("state_interface", { name: "position" }, make("param", { name: "initial_value" }, float(start)));
      return make("joint", { name: j.name }, ...(d ? [make("command_interface", { name: "position" })] : []), state);
    }));
  top.append(control, "\n");
  const body = new XMLSerializer().serializeToString(top);
  return { xml: `<?xml version="1.0"?>\n${body}\n`, meshes };
}

export function programPy(steps: Step[], repeat: boolean): string {
  const calls = steps.map((s) => {
    const { python } = snippetById(s.snippet);
    return `${python.name}(robot, ${Object.entries(python.args(s.values)).map(([k, v]) => `${k}=${lit(v)}`).join(", ")})`;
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

const controllersYaml = (joints: string[]) => `controller_manager:
  ros__parameters:
    update_rate: 100
    joint_state_broadcaster:
      type: joint_state_broadcaster/JointStateBroadcaster
    joints_controller:
      type: joint_trajectory_controller/JointTrajectoryController

joints_controller:
  ros__parameters:
    joints: ${lit(joints)}
    command_interfaces: ["position"]
    state_interfaces: ["position"]
`;

const packageXml = (pkg: string) => `<?xml version="1.0"?>
<package format="3">
  <name>${pkg}</name>
  <version>0.1.0</version>
  <description>A robot made with robotsketch</description>
  <maintainer email="you@example.com">You</maintainer>
  <license>MIT</license>

${["ament_index_python", "control_msgs", "controller_manager", "hardware_interface", "joint_state_broadcaster", "joint_trajectory_controller",
    "launch", "launch_ros", "python3-yaml", "rclpy", "robot_state_publisher", "rviz2", "sensor_msgs", "trajectory_msgs"]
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
  const { xml, meshes } = urdfForRos(p.robot, p.assets, pkg);
  const fill = (s: string) => s.replaceAll("__PACKAGE__", pkg).replaceAll("__ROOT__", () => lit(p.robot.root))
    .replaceAll("__TITLE__", pkg).replaceAll("__EXAMPLE__", () => `${lit(joints[0].name)}: 0`);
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
    [`${src}/config/controllers.yaml`, controllersYaml(joints.map((j) => j.name))],
    [`${src}/config/view.rviz`, fill(viewRviz)],
    [`${src}/launch/start.launch.py`, fill(launchPy)],
    [`${code}/__init__.py`, ""],
    [`${code}/motion.py`, motionPy],
    [`${code}/robot.py`, fill(robotPy)],
    [`${code}/snippets.py`, snippetsPy()],
    [`${code}/browser_program.py`, programPy(p.steps, p.repeat)],
  ]);
  for (const [path, data] of meshes) files.set(`${src}/meshes/${path}`, data);
  return files;
}
