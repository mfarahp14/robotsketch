// Starting robots. Each preset asks for its variables and answers with a URDF;
// nothing else in the app knows which preset a robot came from.
import { parseUrdf } from "./robot";
import { DENSITY, solidOf } from "./solids";
import { effortNeeded, motorFor } from "./stance";
import { edit } from "./urdf-edit";

export interface Variable { key: string; label: string; unit: string; min: number; max: number; step: number; value: number }
export interface Preset {
  id: string;
  title: string;
  blurb: string;
  variables: Variable[];
  urdf(v: Record<string, number>): string;
}

/** A colour of its own for each, which also gives it its paper, over the same dark and light parts. */
const RED = "0.98 0.3 0.17 1", PINK = "0.96 0.37 0.57 1", TEAL = "0 0.69 0.61 1", YELLOW = "0.98 0.74 0 1", DARK = "0.2 0.22 0.4 1", LIGHT = "0.96 0.96 0.98 1";
const n = (v: number) => String(Number(v.toPrecision(9)));
const xyz = (...v: number[]) => v.map(n).join(" ");
const rad = (deg: number) => (deg * Math.PI) / 180;

type Solid = { box: [number, number, number] } | { radius: number; length: number } | { ball: number };

/** A link with one visible shape; collision and estimated mass follow from it. */
function link(name: string, solid: Solid, at: [number, number, number], color: string, rpy = "0 0 0", looks = ""): string {
  const geometry = "ball" in solid ? `<sphere radius="${n(solid.ball)}"/>` : "box" in solid ? `<box size="${xyz(...solid.box)}"/>` : `<cylinder radius="${n(solid.radius)}" length="${n(solid.length)}"/>`;
  const { volume, spread } = solidOf("ball" in solid ? { kind: "sphere", radius: solid.ball } : "box" in solid ? { kind: "box", size: solid.box } : { kind: "cylinder", ...solid });
  const mass = DENSITY * volume, i = spread.map((s) => mass * s);
  const origin = `<origin xyz="${xyz(...at)}" rpy="${rpy}"/>`;
  return `
  <link name="${name}">
    <visual>${origin}<geometry>${geometry}</geometry><material name="${name}_color"><color rgba="${color}"/></material></visual>${looks}
    <collision>${origin}<geometry>${geometry}</geometry></collision>
    <inertial>${origin}<mass value="${n(mass)}"/><inertia ixx="${n(i[0])}" ixy="0" ixz="0" iyy="${n(i[1])}" iyz="0" izz="${n(i[2])}"/></inertial>
  </link>`;
}
function joint(name: string, type: string, parent: string, child: string, at: [number, number, number], extra = ""): string {
  return `
  <joint name="${name}" type="${type}">
    <parent link="${parent}"/><child link="${child}"/><origin xyz="${xyz(...at)}" rpy="0 0 0"/>${extra}
  </joint>`;
}
const moves = (axis: string, lower: number, upper: number, speed: number) =>
  `<axis xyz="${axis}"/><limit lower="${n(lower)}" upper="${n(upper)}" velocity="${n(speed)}" effort="10"/>`;
/** The empty "world" link fixes the base in place, which physics simulators need. Motors are sized to the robot. */
const robot = (name: string, body: string) => free(name, `\n  <link name="world"/>${joint("world_to_base", "fixed", "world", "base_link", [0, 0, 0])}${body}`);
/** A robot that isn't attached to anything. */
function free(name: string, body: string): string {
  const xml = `<?xml version="1.0"?>\n<robot name="${name}">${body}\n</robot>\n`;
  const needed = effortNeeded(parseUrdf(xml));
  return edit(xml, (x) => needed.forEach((v, joint) => x.child(x.joint(joint), "limit")!.setAttribute("effort", String(motorFor(v)))));
}

const metres = (key: string, label: string, value: number, min: number, max: number): Variable => ({ key, label, unit: "m", min, max, step: 0.01, value });
const degrees = (key: string, label: string, value: number, min: number, max: number): Variable => ({ key, label, unit: "°", min, max, step: 1, value });
const turnSpeed: Variable = { key: "speed", label: "Fastest joint speed", unit: "°/s", min: 5, max: 360, step: 5, value: 90 };

export const PRESETS: Preset[] = [
  {
    id: "arm", title: "Arm", blurb: "A turning base, a shoulder and an elbow",
    variables: [
      metres("base", "Base height", 0.15, 0.05, 1), metres("upper", "Upper arm length", 0.3, 0.05, 2),
      metres("fore", "Forearm length", 0.25, 0.05, 2), degrees("bend", "Shoulder and elbow bend, each way", 110, 10, 170), turnSpeed,
    ],
    urdf: (v) => robot("arm",
      link("base_link", { radius: 0.08, length: v.base }, [0, 0, v.base / 2], DARK) +
      joint("base_turn", "revolute", "base_link", "turntable", [0, 0, v.base], moves("0 0 1", rad(-170), rad(170), rad(v.speed))) +
      link("turntable", { radius: 0.065, length: 0.06 }, [0, 0, 0.03], RED) +
      joint("shoulder", "revolute", "turntable", "upper_arm", [0, 0, 0.06], moves("0 1 0", rad(-v.bend), rad(v.bend), rad(v.speed))) +
      link("upper_arm", { box: [0.06, 0.06, v.upper] }, [0, 0, v.upper / 2], RED) +
      joint("elbow", "revolute", "upper_arm", "forearm", [0, 0, v.upper], moves("0 1 0", rad(-v.bend), rad(v.bend), rad(v.speed))) +
      link("forearm", { box: [0.045, 0.045, v.fore] }, [0, 0, v.fore / 2], LIGHT) +
      joint("wrist", "fixed", "forearm", "hand", [0, 0, v.fore]) +
      link("hand", { box: [0.03, 0.09, 0.03] }, [0, 0, 0.015], DARK)),
  },
  {
    id: "pan_tilt", title: "Pan-tilt", blurb: "A camera mount that turns and nods",
    variables: [
      metres("post", "Post height", 0.2, 0.05, 2), metres("camera", "Camera width", 0.1, 0.03, 0.5),
      degrees("pan", "Pan range, each way", 160, 10, 175), degrees("tilt", "Tilt range, each way", 60, 5, 90), turnSpeed,
    ],
    urdf: (v) => robot("pan_tilt",
      link("base_link", { radius: 0.05, length: v.post }, [0, 0, v.post / 2], DARK) +
      joint("pan", "revolute", "base_link", "yoke", [0, 0, v.post], moves("0 0 1", rad(-v.pan), rad(v.pan), rad(v.speed))) +
      link("yoke", { box: [0.05, 0.05, 0.08] }, [0, 0, 0.04], PINK) +
      joint("tilt", "revolute", "yoke", "camera", [0, 0, 0.08], moves("0 1 0", rad(-v.tilt), rad(v.tilt), rad(v.speed))) +
      link("camera", { box: [0.08, v.camera, 0.06] }, [0.03, 0, 0.03], LIGHT) +
      joint("lens_mount", "fixed", "camera", "lens", [0.07, 0, 0.03]) +
      link("lens", { box: [0.03, 0.03, 0.03] }, [0.015, 0, 0], DARK)),
  },
  {
    id: "slide_gripper", title: "Gripper on a slide", blurb: "Slides along a rail and opens its jaws",
    variables: [
      metres("rail", "Rail length", 0.6, 0.2, 3), metres("height", "Rail height", 0.4, 0.25, 2), metres("opening", "Jaw opening", 0.08, 0.02, 0.3),
      { key: "speed", label: "Fastest slide speed", unit: "m/s", min: 0.01, max: 2, step: 0.01, value: 0.25 },
    ],
    urdf: (v) => robot("slide_gripper",
      link("base_link", { box: [0.06, 0.06, v.height] }, [0, 0, v.height / 2], DARK) +
      joint("rail_mount", "fixed", "base_link", "rail", [0, 0, v.height]) +
      link("rail", { box: [v.rail, 0.05, 0.03] }, [v.rail / 2, 0, 0.015], LIGHT) +
      joint("slide", "prismatic", "rail", "carriage", [0.1, 0, 0], moves("1 0 0", 0, v.rail - 0.15, v.speed)) +
      link("carriage", { box: [0.08, v.opening + 0.06, 0.05] }, [0, 0, -0.025], TEAL) +
      joint("grip", "prismatic", "carriage", "left_jaw", [0, 0.01, -0.05], moves("0 1 0", 0, v.opening / 2, v.speed)) +
      link("left_jaw", { box: [0.03, 0.015, 0.09] }, [0, 0, -0.045], DARK) +
      joint("grip_right", "prismatic", "carriage", "right_jaw", [0, -0.01, -0.05], moves("0 -1 0", 0, v.opening / 2, v.speed) + `<mimic joint="grip" multiplier="1" offset="0"/>`) +
      link("right_jaw", { box: [0.03, 0.015, 0.09] }, [0, 0, -0.045], DARK)),
  },
  {
    id: "rover", title: "Rover", blurb: "Two driven wheels, a caster and a turning camera",
    variables: [
      metres("length", "Body length", 0.3, 0.15, 1.5), metres("width", "Body width", 0.2, 0.1, 1), metres("wheel", "Wheel radius", 0.05, 0.03, 0.3),
      metres("mast", "Mast height", 0.12, 0.03, 1), { key: "speed", label: "Top speed", unit: "m/s", min: 0.05, max: 3, step: 0.05, value: 0.6 },
    ],
    urdf: (v) => {
      // Level with the axle, which is nearer the back; a ball under the front holds it up.
      const thick = 0.06, track = v.width + 0.04, ball = v.wheel * 0.4, front = v.length * 0.5 - ball - 0.01;
      const wheel = (side: string, y: number) => joint(`${side}_wheel_turn`, "continuous", "base_link", `${side}_wheel`, [0, y, 0],
        `<axis xyz="0 1 0"/><limit velocity="${n(v.speed / v.wheel)}" effort="${n(Math.max(2, 40 * v.wheel))}"/>`) +
        link(`${side}_wheel`, { radius: v.wheel, length: 0.03 }, [0, 0, 0], DARK, "1.5707963267949 0 0",
          `\n    <visual><geometry><box size="${xyz(v.wheel * 1.5, 0.034, v.wheel * 0.2)}"/></geometry><material name="spoke"><color rgba="${LIGHT}"/></material></visual>`); // so you can see it turn
      return free("rover",
        link("base_link", { box: [v.length, v.width, thick] }, [v.length * 0.15, 0, thick / 2 - ball * 0.2], YELLOW) +
        wheel("left", track / 2) + wheel("right", -track / 2) +
        joint("caster_mount", "fixed", "base_link", "caster", [front, 0, ball - v.wheel]) + link("caster", { ball }, [0, 0, 0], LIGHT) +
        joint("mast_mount", "fixed", "base_link", "mast", [v.length * 0.3, 0, thick - ball * 0.2]) + link("mast", { radius: 0.012, length: v.mast }, [0, 0, v.mast / 2], DARK) +
        joint("look", "revolute", "mast", "camera", [0, 0, v.mast], moves("0 0 1", rad(-150), rad(150), rad(180))) +
        link("camera", { box: [0.05, 0.08, 0.04] }, [0.01, 0, 0.02], LIGHT) +
        `\n  <gazebo reference="caster"><mu1>0.01</mu1><mu2>0.01</mu2></gazebo>`); // the ball slides instead of rolling
    },
  },
];
export const defaultsOf = (p: Preset) => Object.fromEntries(p.variables.map((v) => [v.key, v.value]));
