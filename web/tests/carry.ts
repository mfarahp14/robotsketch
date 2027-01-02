// Robots that carry a block, to try what src/block.ts makes: here in the tests, and for real in Gazebo (tests/gazebo).
import type { Values } from "../src/snippets";

/** A slide with two fingers that turn. Nothing in it is held by a joint that copies another exactly opposite, as on many cheap grippers. */
const box = (size: string, at: string) => `<origin xyz="${at}"/><geometry><box size="${size}"/></geometry>`;
const part = (name: string, size: string, at: string, mass: number) => `<link name="${name}"><visual>${box(size, at)}</visual><collision>${box(size, at)}</collision>
  <inertial><origin xyz="${at}"/><mass value="${mass}"/><inertia ixx="${mass / 500}" ixy="0" ixz="0" iyy="${mass / 500}" iyz="0" izz="${mass / 500}"/></inertial></link>`;
const finger = (side: string, y: number) => `${part(`${side}_finger`, "0.08 0.012 0.03", "0.045 0 0", 0.05)}
  <joint name="${side}" type="revolute"><parent link="hand"/><child link="${side}_finger"/><origin xyz="0.02 ${y} 0"/><axis xyz="0 0 ${Math.sign(y)}"/>
  <limit lower="0" upper="0.8" effort="0.5" velocity="2"/>${side === "right" ? '<mimic joint="left"/>' : ""}</joint>`;
export const PINCERS = `<robot name="pincers"><link name="world"/><joint name="bolts" type="fixed"><parent link="world"/><child link="post"/></joint>
  ${part("post", "0.05 0.05 0.3", "0 0 0.15", 2)}${part("hand", "0.04 0.08 0.03", "0 0 0", 0.3)}
  <joint name="reach" type="prismatic"><parent link="post"/><child link="hand"/><origin xyz="0.08 0 0.25"/><axis xyz="1 0 0"/><limit lower="0" upper="0.3" effort="40" velocity="0.4"/></joint>
  ${finger("left", 0.018)}${finger("right", -0.018)}</robot>`;

/** Poses of a robot and the answers with which it picks something up and puts it down elsewhere. `of` is one of the library. */
export const CARRIES: Record<string, { of?: string; urdf?: string; poses: Record<string, Record<string, number>>; values: Values }> = {
  panda_carry: {
    of: "panda",
    poses: Object.fromEntries(Object.entries({ over: [0, -45, 0, -135, 0, 90, 45], pick: [0, 17, 0, -120, 0, 137, 45], place: [0, 30, 0, -97, 0, 127, 45] })
      .map(([name, q]) => [name, Object.fromEntries([...q.map((v, i) => [`panda_joint${i + 1}`, v]), ["panda_finger_joint1", 0]])])),
    values: { joint: "panda_finger_joint1", open: 0.035, closed: 0.015, pick: "pick", over: "over", place: "place", seconds: 3 },
  },
  pincers: {
    urdf: PINCERS,
    poses: { home: { reach: 0, left: 0 }, near: { reach: 0.2, left: 0 } },
    values: { joint: "left", open: 30, closed: 4, pick: "near", over: "home", place: "near", seconds: 2 },
  },
};
