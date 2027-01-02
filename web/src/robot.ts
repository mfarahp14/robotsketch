// The robot model. A URDF string is the only source of truth: presets generate one,
// imports bring one, and everything else (viewer, snippets, export) reads the result.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";

export type Vec3 = [number, number, number];
export interface Pose { xyz: Vec3; rpy: Vec3 }
export type Geometry =
  | { kind: "box"; size: Vec3 }
  | { kind: "cylinder"; radius: number; length: number }
  | { kind: "sphere"; radius: number }
  | { kind: "mesh"; filename: string; scale: Vec3 };
export interface Shape { pose: Pose; geometry: Geometry; color: [number, number, number, number] | null }
/** As written in the URDF: anything missing or unreadable is NaN, for the check-up to explain. */
export interface Inertial { pose: Pose; mass: number; ixx: number; ixy: number; ixz: number; iyy: number; iyz: number; izz: number }
export interface Link { name: string; shapes: Shape[]; collisions: Shape[]; inertial: Inertial | null }
export interface Joint {
  name: string;
  type: string;
  parent: string;
  child: string;
  pose: Pose;
  axis: Vec3;
  /** What it takes to start it moving, in N or N·m. */
  friction: number;
  axisGiven: boolean;
  limit: { lower: number; upper: number; velocity: number; effort: number } | null; // radians or metres, per second; N·m or N
  /** For joints that spin without limits: the fastest they go, in rad/s. */
  topSpeed: number;
  mimic: { joint: string; multiplier: number; offset: number } | null;
}
export interface Robot {
  name: string;
  root: string;
  links: Link[];
  joints: Joint[]; // parents before children
  xml: string;
  warnings: string[];
}
/** Joint positions in URDF units (radians or metres). */
export type Positions = Record<string, number>;

/** Used when a URDF gives no usable speed limit: 1 rad/s or 0.1 m/s. */
const FALLBACK_SPEED = { revolute: 1, prismatic: 0.1 } as const;
/** The same for a wheel: about one turn a second. */
const FALLBACK_SPIN = 6;
/** Some robots write "no limits" as a range of a million or so. Nobody means 300 turns, in radians or degrees. */
const ENDLESS = 2000;

const kids = (el: Element, tag: string) => [...el.children].filter((c) => c.tagName === tag);
const kid = (el: Element | undefined, tag: string) => (el ? kids(el, tag)[0] : undefined);

function num(text: string | null | undefined, fallback: number, where: string): number {
  if (text === null || text === undefined || text.trim() === "") return fallback;
  const v = Number(text);
  if (!Number.isFinite(v)) throw new Error(`${where}: "${text}" is not a number.`);
  return v;
}
function vec(text: string | null | undefined, fallback: Vec3, where: string): Vec3 {
  if (!text?.trim()) return [...fallback];
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 3) throw new Error(`${where}: expected 3 numbers, got "${text}".`);
  return parts.map((p) => num(p, 0, where)) as Vec3;
}
function poseOf(el: Element | undefined, where: string): Pose {
  return { xyz: vec(el?.getAttribute("xyz"), [0, 0, 0], where), rpy: vec(el?.getAttribute("rpy"), [0, 0, 0], where) };
}

export function parseUrdf(xml: string): Robot {
  const read = (text: string) => new DOMParser().parseFromString(text, "application/xml");
  const broken = (d: Document) => d.getElementsByTagName("parsererror")[0];
  let doc = read(xml);
  if (broken(doc)) {
    // Many robots that work elsewhere have a faulty <?xml ...?> line. It says nothing about the robot, so drop it.
    xml = xml.replace(/<\?xml\s[^>]*>/, "").trimStart();
    doc = read(xml);
  }
  if (broken(doc)) {
    // So do many with names like <sensor:camera> that were never introduced. Other tools let that pass.
    const prefixes = new Set([...xml.matchAll(/<(\w+):\w|\s(\w+):\w+\s*=/g)].map((m) => m[1] ?? m[2]).filter((p) => p !== "xmlns" && p !== "xml" && !xml.includes(`xmlns:${p}=`)));
    const named = xml.replace(/<robot\b/, `<robot${[...prefixes].map((p) => ` xmlns:${p}="${p}"`).join("")}`), again = read(named);
    if (prefixes.size && !broken(again)) { xml = named; doc = again; }
  }
  if (broken(doc)) {
    const line = /line (?:number )?(\d+)/i.exec(broken(doc).textContent ?? "")?.[1] ?? /^(\d+):\d+/.exec(broken(doc).textContent ?? "")?.[1];
    throw new Error(`This file isn't valid XML, so it can't be read as a URDF.${line ? ` The trouble is near line ${line}.` : ""}`);
  }
  const top = doc.documentElement;
  if (top.tagName !== "robot") throw new Error("This isn't a URDF: it has no <robot> at the top.");
  if ([...doc.getElementsByTagName("*")].some((e) => e.tagName.startsWith("xacro:") || [...e.attributes].some((x) => /\$[({]/.test(x.value)))) {
    throw new Error("This is a Xacro template. Convert it first with: xacro robot.urdf.xacro > robot.urdf");
  }

  // An empty link the robot floats away from is a way of saying that nothing holds it. ROS and Gazebo take it for an anchor.
  for (const j of kids(top, "joint")) {
    const from = kid(j, "parent")?.getAttribute("link"), anchor = kids(top, "link").find((l) => l.getAttribute("name") === from);
    if (j.getAttribute("type") !== "floating" || !anchor || anchor.children.length) continue;
    if (kids(top, "joint").some((o) => o !== j && ["parent", "child"].some((end) => kid(o, end)?.getAttribute("link") === from))) continue;
    anchor.remove();
    j.remove();
    xml = new XMLSerializer().serializeToString(doc);
  }

  const warnings: string[] = [];
  const colors = new Map<string, Shape["color"]>();
  const readColor = (mat: Element | undefined): Shape["color"] => {
    if (!mat) return null;
    const rgba = kid(mat, "color")?.getAttribute("rgba")?.trim().split(/\s+/).map(Number);
    if (rgba?.length === 4 && rgba.every(Number.isFinite)) return rgba as Shape["color"];
    return colors.get(mat.getAttribute("name") ?? "") ?? null;
  };
  for (const m of kids(top, "material")) colors.set(m.getAttribute("name") ?? "", readColor(m));

  const links = kids(top, "link").map((el): Link => {
    const name = el.getAttribute("name") ?? "";
    const where = `Link "${name}"`;
    const read = (tag: string) => kids(el, tag).flatMap((v): Shape[] => {
      const g = kid(v, "geometry")?.children[0];
      let geometry: Geometry;
      if (g?.tagName === "box") geometry = { kind: "box", size: vec(g.getAttribute("size"), [0, 0, 0], where) };
      else if (g?.tagName === "cylinder") {
        geometry = { kind: "cylinder", radius: num(g.getAttribute("radius"), 0, where), length: num(g.getAttribute("length"), 0, where) };
      } else if (g?.tagName === "sphere") geometry = { kind: "sphere", radius: num(g.getAttribute("radius"), 0, where) };
      else if (g?.tagName === "mesh") {
        geometry = { kind: "mesh", filename: g.getAttribute("filename") ?? "", scale: vec(g.getAttribute("scale"), [1, 1, 1], where) };
      } else {
        if (tag === "visual") warnings.push(`${where} has a shape this tool can't draw. It's kept in the exported file.`);
        return [];
      }
      return [{ pose: poseOf(kid(v, "origin"), where), geometry, color: readColor(kid(v, "material")) }];
    });
    const mass = kid(el, "inertial"), inertia = kid(mass, "inertia");
    const loose = (e: Element | undefined, key: string) => parseFloat(e?.getAttribute(key) ?? "");
    const i = (key: string) => loose(inertia, key);
    return {
      name, shapes: read("visual"), collisions: read("collision"),
      inertial: mass ? {
        pose: poseOf(kid(mass, "origin"), where), mass: loose(kid(mass, "mass"), "value"),
        ixx: i("ixx"), ixy: i("ixy"), ixz: i("ixz"), iyy: i("iyy"), iyz: i("iyz"), izz: i("izz"),
      } : null,
    };
  });

  const joints = kids(top, "joint").map((el): Joint => {
    const name = el.getAttribute("name") ?? "";
    const where = `Joint "${name}"`;
    let type = el.getAttribute("type") ?? "";
    const axis = vec(kid(el, "axis")?.getAttribute("xyz"), [1, 0, 0], where);
    const len = Math.hypot(...axis);
    if (len < 1e-9 && type !== "fixed") throw new Error(`${where} has an axis of zero length.`);
    const lim = kid(el, "limit");
    let limit: Joint["limit"] = null;
    if (type === "revolute" && Number(lim?.getAttribute("upper")) - Number(lim?.getAttribute("lower")) > ENDLESS) type = "continuous";
    if (type === "revolute" || type === "prismatic") {
      if (!lim) warnings.push(`${where} has no limits, so snippets can't use it.`);
      else {
        let velocity = num(lim.getAttribute("velocity"), 0, where);
        if (velocity <= 0) {
          velocity = FALLBACK_SPEED[type];
          warnings.push(`${where} has no speed limit. Using a slow ${velocity} ${type === "revolute" ? "rad/s" : "m/s"}.`);
        }
        limit = { lower: num(lim.getAttribute("lower"), 0, where), upper: num(lim.getAttribute("upper"), 0, where), velocity, effort: num(lim.getAttribute("effort"), 0, where) };
        if (limit.upper <= limit.lower) warnings.push(`${where} has no room to move between its limits, so snippets can't use it.`);
      }
    } else if (type === "floating" || type === "planar") {
      warnings.push(`${where} is a ${type} joint. It's shown fixed in place.`);
    } else if (type !== "fixed" && type !== "continuous") throw new Error(`${where} has an unknown type "${type}".`);
    const mim = kid(el, "mimic");
    return {
      name, type, limit, topSpeed: Math.max(0, num(lim?.getAttribute("velocity"), 0, where)) || FALLBACK_SPIN,
      parent: kid(el, "parent")?.getAttribute("link") ?? "",
      child: kid(el, "child")?.getAttribute("link") ?? "",
      pose: poseOf(kid(el, "origin"), where),
      friction: num(kid(el, "dynamics")?.getAttribute("friction"), 0, where),
      axisGiven: !!kid(el, "axis")?.getAttribute("xyz")?.trim(),
      axis: (len < 1e-9 ? [1, 0, 0] : axis.map((a) => a / len)) as Vec3,
      mimic: mim ? {
        joint: mim.getAttribute("joint") ?? "",
        multiplier: num(mim.getAttribute("multiplier"), 1, where),
        offset: num(mim.getAttribute("offset"), 0, where),
      } : null,
    };
  });

  const { root, ordered } = checkTree(links, joints);
  return { name: top.getAttribute("name") || "robot", root, links, joints: ordered, xml, warnings };
}

function checkTree(links: Link[], joints: Joint[]): { root: string; ordered: Joint[] } {
  if (!links.length) throw new Error("This URDF has no links.");
  for (const [what, items] of [["link", links], ["joint", joints]] as const) {
    const seen = new Set<string>();
    for (const { name } of items) {
      if (!name) throw new Error(`A ${what} has no name.`);
      if (seen.has(name)) throw new Error(`Two ${what}s are both called "${name}".`);
      seen.add(name);
    }
  }
  const names = new Set(links.map((l) => l.name));
  const byName = new Map(joints.map((j) => [j.name, j]));
  const children = new Set<string>();
  for (const j of joints) {
    for (const end of [j.parent, j.child]) if (!names.has(end)) throw new Error(`Joint "${j.name}" refers to a link "${end}" that doesn't exist.`);
    if (children.has(j.child)) throw new Error(`Link "${j.child}" is held by two joints. URDF can't describe closed loops.`);
    children.add(j.child);
    if (j.mimic) {
      const source = byName.get(j.mimic.joint);
      if (!source) throw new Error(`Joint "${j.name}" copies a joint "${j.mimic.joint}" that doesn't exist.`);
      if (source.mimic) throw new Error(`Joint "${j.name}" copies "${source.name}", which is itself a copy.`);
    }
  }
  const roots = links.filter((l) => !children.has(l.name));
  if (roots.length !== 1) {
    throw new Error(roots.length ? `The robot is in separate pieces: ${roots.map((r) => r.name).join(", ")}.` : "The joints form a loop, which URDF doesn't allow.");
  }
  const ordered: Joint[] = [];
  const queue = [roots[0].name];
  while (queue.length) {
    const at = queue.shift()!;
    for (const j of joints) if (j.parent === at) { ordered.push(j); queue.push(j.child); }
  }
  if (ordered.length !== joints.length) throw new Error("Some of the joints form a loop, which URDF doesn't allow.");
  return { root: roots[0].name, ordered };
}

// ---------- joints the snippets may drive ----------

export type DrivenJoint = Joint & { limit: NonNullable<Joint["limit"]> };
export function drivenJoints(robot: Robot): DrivenJoint[] {
  return robot.joints.filter((j): j is DrivenJoint => !!j.limit && !j.mimic && j.limit.upper > j.limit.lower);
}
/** The resting position: zero, or the nearest allowed value. */
export const restOf = (j: DrivenJoint) => Math.min(j.limit.upper, Math.max(j.limit.lower, 0));
/** Every joint that can be driven, where it starts. */
export const atRest = (robot: Robot): Positions => Object.fromEntries(drivenJoints(robot).map((j) => [j.name, restOf(j)]));

/** People see degrees and metres; URDF uses radians and metres. */
const perUnit = (j: Joint) => (j.type === "prismatic" ? 1 : 180 / Math.PI);
export const unitOf = (j: Joint) => (j.type === "prismatic" ? "m" : "°");
/** How many decimals are worth showing of where a joint is: tenths of a degree, or millimetres. */
export const placesOf = (j: Joint) => (j.type === "prismatic" ? 3 : 1);
/** A number as people read it, with at most this many places. */
export const tidy = (v: number, places: number) => String(Number(v.toFixed(places))).replace("-", "−");
/** Where a joint is, in the units people see, as words. */
export const withUnit = (j: Joint, shown: number) => `${tidy(shown, placesOf(j))}${unitOf(j) === "m" ? " m" : "°"}`;
export const toShown = (j: Joint, v: number) => v * perUnit(j);
export const fromShown = (j: Joint, v: number) => v / perUnit(j);
/** A position as people see it: limited to the joint's range and rounded, never rounded past a limit. */
export function tidyShown(j: DrivenJoint, v: number): number {
  const clamped = Math.min(j.limit.upper, Math.max(j.limit.lower, v));
  const k = 1000, shown = toShown(j, clamped);
  let r = Math.round(shown * k) / k;
  if (fromShown(j, r) > j.limit.upper) r = Math.floor(shown * k) / k;
  if (fromShown(j, r) < j.limit.lower) r = Math.ceil(shown * k) / k;
  return r || 0; // no negative zero
}

// ---------- forward kinematics ----------

export function poseMatrix(p: Pose): Matrix4 {
  // URDF rpy is Rz(yaw) * Ry(pitch) * Rx(roll), which three.js calls "ZYX".
  return new Matrix4().compose(new Vector3(...p.xyz), new Quaternion().setFromEuler(new Euler(...p.rpy, "ZYX")), new Vector3(1, 1, 1));
}
/** Position of every joint, with copied (mimic) joints worked out. */
export function fullPositions(robot: Robot, q: Positions): Positions {
  const out: Positions = {};
  for (const j of robot.joints) if (!j.mimic) out[j.name] = q[j.name] ?? 0;
  for (const j of robot.joints) if (j.mimic) out[j.name] = j.mimic.multiplier * out[j.mimic.joint] + j.mimic.offset;
  return out;
}
/** What a joint does to its part at this position. */
export function motionOf(j: Joint, at: number): Matrix4 {
  const axis = new Vector3(...j.axis);
  if (j.type === "revolute" || j.type === "continuous") return new Matrix4().makeRotationAxis(axis, at);
  return j.type === "prismatic" ? new Matrix4().makeTranslation(axis.multiplyScalar(at)) : new Matrix4();
}
/** World transform of every link, keyed by link name. */
export function forwardKinematics(robot: Robot, q: Positions): Map<string, Matrix4> {
  const all = fullPositions(robot, q);
  const out = new Map([[robot.root, new Matrix4()]]);
  for (const j of robot.joints) {
    const m = out.get(j.parent)!.clone().multiply(poseMatrix(j.pose));
    out.set(j.child, m.multiply(motionOf(j, all[j.name])));
  }
  return out;
}
