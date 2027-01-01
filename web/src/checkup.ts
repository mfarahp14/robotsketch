// Looks a robot over for the mistakes that make URDFs fail later, explains them in plain
// words, and fixes the ones that can be fixed. Fixes edit the URDF text and return it.
import { Euler, Matrix4, Vector3 } from "three";
import { type Inertial, type Joint, type Link, type Pose, type Robot, type Shape, type Vec3, parseUrdf, poseMatrix } from "./robot";
import { effortNeeded, motorFor } from "./stance";
import { DENSITY, type Measures, boundsOf, estimate, principal, solidOf } from "./solids";
import { edit, n, xyz } from "./urdf-edit";
import { findWheels } from "./wheels";

export interface Finding {
  id: string;
  /** "breaks": a physics simulator drops parts or misbehaves. "look": it loads, but may not be what was meant. */
  level: "breaks" | "look";
  title: string;
  why: string;
  names: string[]; // the links or joints it's about
  links: string[]; // the links to point at
  waiting?: string; // why there's no fix yet
  fix?: {
    label: string;
    done: string;
    note?: string;
    judgement?: true; // may be wrong for some robots, so it's never part of "fix all"
    apply(): string;
  };
}

/** Longer than this, a single part was almost certainly drawn in millimetres. Shorter than SMALL, it was shrunk twice. */
const BIG = 3, SMALL = 0.0005;
const HEAVIEST_METAL = 23000; // kg/m3
const DETAILED = 5000; // triangles in one link's collision shape
const MOVES = ["revolute", "continuous", "prismatic"];

export function checkUp(robot: Robot, measures: Measures): Finding[] {
  const found: Finding[] = [];
  const heldBy = new Map(robot.joints.map((j) => [j.child, j]));
  const known = (shapes: Shape[]) => shapes.every((s) => solidOf(s.geometry, measures));
  const about = (links: Link[]) => ({ names: links.map((l) => l.name), links: links.map((l) => l.name) });
  const aboutJoints = (joints: Joint[]) => ({ names: joints.map((j) => j.name), links: joints.map((j) => j.child) });
  /** Why some of these links can't be fixed yet, if any can't. */
  const waiting = (all: Link[], can: Link[]) => {
    const left = all.filter((l) => !can.includes(l));
    if (!left.length) return {};
    const which = can.length ? `${left.length} of them` : "These";
    if (left.some((l) => misSized.includes(l))) return { waiting: `${which} can be fixed once the sizes are right.` };
    if (left.some((l) => !known([...l.shapes, ...l.collisions]))) return { waiting: `${which} can be fixed once their 3D model files are imported.` };
    return { waiting: `${which} need a shape from you, because the 3D model isn't round and the part rolls.` };
  };

  // ----- sizes. Checked first: weights and collision shapes are worked out from them.
  const unitFactor = (s: Shape) => {
    const size = s.geometry.kind === "mesh" && solidOf(s.geometry, measures)?.size;
    return size ? factorFor(Math.max(...size)) : 1;
  };
  const misSized = robot.links.filter((l) => [...l.shapes, ...l.collisions].some((s) => unitFactor(s) !== 1));
  if (misSized.length) {
    const sizes = misSized.flatMap((l) => [...l.shapes, ...l.collisions]).filter((s) => unitFactor(s) !== 1).map((s) => Math.max(...solidOf(s.geometry, measures)!.size));
    const biggest = Math.max(...sizes), large = biggest > BIG;
    found.push({
      id: "scale", level: "breaks", title: large ? "Parts are far too big" : "Parts are far too small", ...about(misSized),
      why: large
        ? `The biggest is ${Math.round(biggest)} m long. URDF sizes are in metres, and these 3D models look like they were drawn in millimetres.`
        : "These are under half a millimetre long. They were probably converted from millimetres twice.",
      fix: {
        label: large ? "Shrink them 1000 times" : "Enlarge them 1000 times", done: "Sizes corrected.",
        ...(large && (biggest < 20 || !robot.joints.some((j) => MOVES.includes(j.type))) && { judgement: true as const, note: "Leave this if it really is that big." }),
        apply: () => edit(robot.xml, (x) => {
          for (const mesh of x.all("mesh")) {
            const scale = (mesh.getAttribute("scale")?.trim() || "1 1 1").split(/\s+/).map(Number) as Vec3;
            const size = solidOf({ kind: "mesh", filename: mesh.getAttribute("filename") ?? "", scale }, measures)?.size;
            const k = size ? factorFor(Math.max(...size)) : 1;
            if (k !== 1) mesh.setAttribute("scale", xyz(scale.map((v) => v * k)));
          }
        }),
      },
    });
  }
  const sized = robot.links.filter((l) => !misSized.includes(l));

  const files = (l: Link) => [...l.shapes, ...l.collisions].flatMap((s) => (s.geometry.kind === "mesh" && !measures.has(s.geometry.filename) ? [s.geometry.filename] : []));
  const absent = [...new Set(robot.links.flatMap(files))];
  if (absent.length) found.push({
    id: "files", level: "look", title: "Some 3D files are missing", names: absent, links: [],
    why: "Sizes, weights and collision shapes of the parts that use them couldn't be checked. Import the files to check everything.",
  });

  const far = robot.joints.filter((j) => Math.hypot(...j.pose.xyz) > 10);
  if (far.length) found.push({
    id: "distance", level: "breaks", title: "Joints are very far apart", ...aboutJoints(far),
    why: `The furthest is ${Math.round(Math.max(...far.map((j) => Math.hypot(...j.pose.xyz))))} m from the part before it. URDF distances are in metres. If yours are in millimetres, export the robot again with the unit set to metres.`,
  });

  // ----- weights. Links joined by fixed joints move as one body, and a simulator adds them together.
  const bodyOf = new Map([[robot.root, robot.root]]);
  for (const j of robot.joints) bodyOf.set(j.child, j.type === "fixed" ? bodyOf.get(j.parent)! : j.child);
  const weighs = (l: Link) => !!l.inertial && l.inertial.mass > 0;
  const heavy = new Set(robot.links.filter(weighs).map((l) => bodyOf.get(l.name)));
  // Some robots mark places with shapes of no size. Those aren't parts.
  const real = (shapes: Shape[]) => shapes.filter((s) => { const solid = solidOf(s.geometry, measures); return !solid || Math.max(...solid.size) > 0; });
  const drawn = (l: Link) => real(l.shapes).length > 0 || real(l.collisions).length > 0;
  const shapesOf = (l: Link) => (real(l.shapes).length ? l.shapes : l.collisions);

  const weightless = robot.links.filter((l) => drawn(l) && !weighs(l));
  if (weightless.length) {
    const lost = weightless.some((l) => !heavy.has(bodyOf.get(l.name)));
    const can = weightless.filter((l) => sized.includes(l) && known(shapesOf(l)));
    found.push({
      id: "weight", level: lost ? "breaks" : "look", title: "Parts with no weight", ...about(weightless),
      why: lost ? "Gazebo leaves these out, along with everything attached after them." : "The robot will be lighter in simulation than it really is.",
      ...waiting(weightless, can),
      ...(can.length && { fix: {
        label: `Estimate ${can.length === 1 ? "its weight" : `${can.length} weights`}`, done: "Weights estimated.",
        note: `Worked out from each part's shape, as if 3D printed (${DENSITY} kg/m³). Replace with real weights when you have them.`,
        apply: () => edit(robot.xml, (x) => can.forEach((l) => x.weigh(l, estimate(shapesOf(l), measures)))),
      } }),
    });
  }
  const ghosts = robot.links.filter((l) => l.name !== robot.root && bodyOf.get(l.name) === l.name && !heavy.has(l.name)
    && !robot.links.some((o) => bodyOf.get(o.name) === l.name && drawn(o)));
  if (ghosts.length) found.push({
    id: "ghost", level: "breaks", title: "Moving parts with no shape or weight", ...about(ghosts),
    why: "These are often helpers that let one joint move two ways. Gazebo leaves them out, along with everything attached after them.",
    fix: {
      label: "Give each 10 grams", done: "Added 10 grams to each.", judgement: true, note: "Fine for a helper. If it's a real part, give it its real weight instead.",
      apply: () => edit(robot.xml, (x) => ghosts.forEach((l) => x.weigh(l, ball(0.01, [0, 0, 0])))),
    },
  });

  const turning = (id: string, level: Finding["level"], title: string, why: string, bad: Link[]) => {
    if (!bad.length) return;
    const can = bad.filter((l) => !drawn(l) || (sized.includes(l) && known(shapesOf(l))));
    found.push({
      id, level, title, why: `Inertia says how hard a part is to turn. ${why}`, ...about(bad),
      ...waiting(bad, can),
      ...(can.length && { fix: {
        label: `Recalculate ${can.length === 1 ? "it" : can.length}`, done: "Inertia recalculated.",
        note: `Keeps each part's weight and works the rest out from its shape.`,
        apply: () => edit(robot.xml, (x) => can.forEach((l) => {
          const { mass, pose } = l.inertial!;
          x.weigh(l, drawn(l) ? estimate(shapesOf(l), measures, mass) : ball(mass, pose.xyz));
        })),
      } }),
    });
  };
  const wrong = robot.links.filter((l) => weighs(l) && impossible(l.inertial!));
  turning("inertia", "breaks", "Impossible inertia", "These values are zero, missing, or ones no real object can have. Simulators can refuse the robot, or make it shake and fly apart.", wrong);
  turning("misfit", "look", "Inertia doesn't fit the part", "These values don't suit the part's size and weight, often because they were copied from an example. The robot will move unrealistically in simulation.",
    sized.filter((l) => weighs(l) && !wrong.includes(l) && unlikely(l, measures)));
  const tooHeavy = sized.filter((l) => {
    const size = weighs(l) && boundsOf(shapesOf(l), measures)?.getSize(new Vector3()).toArray();
    return size && Math.min(...size) > 0.001 && l.inertial!.mass > HEAVIEST_METAL * size[0] * size[1] * size[2];
  });
  if (tooHeavy.length) found.push({
    id: "heavy", level: "look", title: "Heavier than solid metal", ...about(tooHeavy),
    why: "These weigh more than a solid metal block of the same size. URDF weights are in kilograms: check they weren't written in grams.",
  });

  // ----- collision shapes
  const spins = (l: Link) => heldBy.get(l.name)?.type === "continuous";
  const solidFor = (l: Link) => l.shapes.map((s) => simpler(s, measures, spins(l)));
  const open = robot.links.filter((l) => real(l.shapes).length && !l.collisions.length);
  if (open.length) {
    const can = open.filter((l) => sized.includes(l) && solidFor(l).every(Boolean));
    found.push({
      id: "collision", level: "look", title: "Parts that can't touch anything", ...about(open),
      why: "With no collision shape, they pass straight through the floor and other objects in simulation.",
      ...waiting(open, can),
      ...(can.length && { fix: {
        label: `Add ${can.length === 1 ? "a simple shape" : `${can.length} simple shapes`}`, done: "Collision shapes added.",
        note: `Uses a box around each 3D model. It's rough, but fast and steady.`,
        apply: () => edit(robot.xml, (x) => can.forEach((l) => x.collide(l, solidFor(l) as Shape[]))),
      } }),
    });
  }
  const triangles = (l: Link) => l.collisions.reduce((n, s) => n + (s.geometry.kind === "mesh" ? measures.get(s.geometry.filename)?.triangles ?? 0 : 0), 0);
  const detailed = robot.links.filter((l) => triangles(l) > DETAILED);
  if (detailed.length) {
    const boxes = (l: Link) => l.collisions.map((s) => simpler(s, measures, spins(l)));
    const can = detailed.filter((l) => sized.includes(l) && boxes(l).every(Boolean));
    found.push({
      id: "detailed", level: "look", title: "Collision shapes are very detailed", ...about(detailed),
      why: `The most detailed has ${Math.max(...detailed.map(triangles)).toLocaleString("en")} triangles. Simulators check every one, which makes them slow.`,
      ...(can.length && { fix: {
        label: "Use simple boxes instead", done: "Collision shapes simplified.", judgement: true, note: "Don't do this for parts that must fit together or grip things, like fingers.",
        apply: () => edit(robot.xml, (x) => can.forEach((l) => x.collide(l, boxes(l) as Shape[]))),
      } }),
    });
  }

  // ----- joints
  const turns = robot.joints.filter((j) => j.type === "revolute" && j.limit);
  const reach = (j: Joint) => Math.max(Math.abs(j.limit!.lower), Math.abs(j.limit!.upper));
  if (turns.some((j) => reach(j) > 30)) {
    const over = turns.filter((j) => reach(j) > 2 * Math.PI + 0.01);
    found.push({
      id: "degrees", level: "breaks", title: "Joint limits look like degrees", ...aboutJoints(over),
      why: `One allows ${Math.round(Math.max(...over.map(reach)) / (2 * Math.PI))} full turns. URDF angles are in radians, where half a turn is about 3.14.`,
      fix: {
        label: "Convert to radians", done: "Limits converted to radians.", note: "Speed limits above 30 are converted too.",
        apply: () => edit(robot.xml, (x) => over.forEach((j) => {
          const limit = x.child(x.joint(j.name), "limit")!;
          for (const key of ["lower", "upper"]) limit.setAttribute(key, n((Number(limit.getAttribute(key)) * Math.PI) / 180));
          const speed = Number(limit.getAttribute("velocity"));
          if (speed > 30) limit.setAttribute("velocity", n((speed * Math.PI) / 180));
        })),
      },
    });
  }
  const wheels = findWheels(robot, measures, false), rolls = new Set(typeof wheels === "string" ? [] : [...wheels.left, ...wheels.right]);
  const endless = robot.joints.filter((j) => !j.mimic && !rolls.has(j.name) && (j.type === "continuous" || (j.type === "revolute" && (!j.limit || j.limit.upper <= j.limit.lower))));
  if (endless.length) found.push({
    id: "endless", level: "look", title: "Turning joints with no limits", ...aboutJoints(endless),
    why: "Nothing says how far these may turn, so programs can't use them yet.",
    fix: {
      label: "Allow half a turn each way", done: "Limits added.", judgement: true, note: "Right for arms and legs. Leave it for wheels, rollers and propellers.",
      apply() {
        const limited = edit(robot.xml, (x) => endless.forEach((j) => {
          const el = x.joint(j.name), limit = x.child(el, "limit") ?? el.appendChild(x.make("limit", { effort: "0" }));
          el.setAttribute("type", "revolute");
          for (const [k, v] of [["lower", "-3.14159"], ["upper", "3.14159"]]) limit.setAttribute(k, v);
          if (!(Number(limit.getAttribute("velocity")) > 0)) limit.setAttribute("velocity", "1");
        }));
        const able = effortNeeded(parseUrdf(limited)); // it can be worked out now they have limits
        return edit(limited, (x) => endless.forEach((j) => {
          const limit = x.child(x.joint(j.name), "limit")!;
          if (!(Number(limit.getAttribute("effort")) > 0)) limit.setAttribute("effort", n(motorFor(able.get(j.name)!)));
        }));
      },
    },
  });
  const needed = effortNeeded(robot), need = (j: Joint) => needed.get(j.name) ?? { hold: 0, move: 0 }, strong = (j: Joint) => motorFor(need(j));
  const setStrength = (joints: Joint[]) => () => edit(robot.xml, (x) => joints.forEach((j) => x.child(x.joint(j.name), "limit")!.setAttribute("effort", n(strong(j)))));
  const limp = robot.joints.filter((j) => j.limit && !(j.limit.effort > 0));
  if (limp.length) found.push({
    id: "effort", level: "breaks", title: "Joints with no strength", ...aboutJoints(limp),
    why: "Their strongest push is set to zero or missing, so a simulated motor can't move them.",
    fix: {
      label: "Give them enough to start", done: "Strength set.", note: "Enough to hold up and move what each joint carries. Use your motor's real figure when you know it.",
      apply: setStrength(limp),
    },
  });
  const weak = robot.joints.filter((j) => j.limit && j.limit.effort > 0 && j.limit.effort < need(j).move * 0.95); // the weights are never that exact
  if (weak.length) {
    const short = (j: Joint) => need(j).move / j.limit!.effort, worst = weak.reduce((a, b) => (short(b) > short(a) ? b : a)), { hold, move } = need(worst);
    const unit = worst.type === "prismatic" ? "N" : "N·m", sags = hold > worst.limit!.effort * 0.95;
    found.push({
      id: "strength", level: short(worst) > 1.5 ? "breaks" : "look", title: sags ? "Joints too weak to hold themselves up" : "Joints too weak to move what they carry", ...aboutJoints(weak),
      why: sags ? `"${worst.name}" needs up to ${n(hold, 2)} ${unit} just to hold what it carries, but its motor is limited to ${n(worst.limit!.effort)}. It will sag or fall when stretched right out.`
        : `"${worst.name}" needs around ${n(move, 2)} ${unit} to start and stop what it carries, but its motor is limited to ${n(worst.limit!.effort)}. It will lag behind and overshoot.`,
      fix: {
        label: "Make them strong enough", done: "Strength raised.", judgement: true, note: "Only do this if your real motors are that strong. Otherwise the parts need to be lighter or shorter.",
        apply: setStrength(weak),
      },
    });
  }
  const stuck = robot.joints.filter((j) => j.limit && j.limit.effort > 0 && j.friction > j.limit.effort / 2);
  if (stuck.length) found.push({
    id: "friction", level: "breaks", title: "Joints with too much friction to move", ...aboutJoints(stuck),
    why: `"${stuck[0].name}" has ${n(stuck[0].friction)} of friction, but its motor can only push with ${n(stuck[0].limit!.effort)}.`,
    fix: {
      label: "Lower the friction", done: "Friction lowered.", note: "To a twentieth of each motor's strength.",
      apply: () => edit(robot.xml, (x) => stuck.forEach((j) => x.child(x.joint(j.name), "dynamics")!.setAttribute("friction", n(j.limit!.effort / 20)))),
    },
  });
  const taken = new Set([...robot.links, ...robot.joints].map((p) => p.name)), linked = new Set(robot.links.map((l) => l.name));
  const twins = robot.joints.filter((j) => linked.has(j.name));
  if (twins.length) found.push({
    id: "twins", level: "breaks", title: "Joints named the same as parts", ...aboutJoints(twins),
    why: "URDF allows it, but Gazebo needs every name to be different. It renames some joints or refuses the robot.",
    fix: {
      label: "Rename the joints", done: "Joints renamed.", note: 'Adds "_joint" to their names.',
      apply: () => edit(robot.xml, (x) => {
        const fresh = new Map(twins.map((j) => {
          let name = `${j.name}_joint`;
          while (taken.has(name)) name += "_";
          taken.add(name);
          return [j.name, name];
        }));
        for (const el of [...x.all("joint"), ...x.all("mimic")]) { // also where motors and copying joints mention them
          const key = el.tagName === "mimic" ? "joint" : "name", name = fresh.get(el.getAttribute(key) ?? "");
          if (name) el.setAttribute(key, name);
        }
      }),
    },
  });
  const moving = robot.joints.filter((j) => MOVES.includes(j.type));
  const noAxis = moving.filter((j) => !j.axisGiven);
  if (noAxis.length) found.push({
    id: "axis", level: "look", title: "Joints with no direction", ...aboutJoints(noAxis),
    why: "The file doesn't say which way they move, so URDF assumes their own X direction. Try their sliders under Poses. If one moves the wrong way, its <axis> needs adding.",
  });
  const tilted = moving.filter((j) => { const off = tilt(j.axis); return off > 0.1 && off < 3; });
  if (tilted.length) found.push({
    id: "tilt", level: "look", title: "Joint directions slightly off", ...aboutJoints(tilted),
    why: `They point up to ${Math.max(...tilted.map((j) => tilt(j.axis))).toFixed(1)}° away from straight. That's usually left over from the CAD export.`,
    fix: {
      label: "Straighten", done: "Joint directions straightened.", judgement: true, note: "Leave this if the tilt is part of your design.",
      apply: () => edit(robot.xml, (x) => tilted.forEach((j) => {
        const k = j.axis.map(Math.abs).indexOf(Math.max(...j.axis.map(Math.abs)));
        x.child(x.joint(j.name), "axis")!.setAttribute("xyz", xyz(j.axis.map((v, i) => (i === k ? Math.sign(v) : 0))));
      })),
    },
  });
  return found.sort((a, b) => Number(b.level === "breaks") - Number(a.level === "breaks"));
}

/** Applies every fix that needs no judgement. One at a time, because corrected sizes change the weights after them. */
export function fixAll(robot: Robot, measures: Measures): string {
  const tried = new Set<string>();
  for (;;) {
    // Sizes come first, whatever order the findings are shown in.
    const next = checkUp(robot, measures).filter((f) => f.fix && !f.fix.judgement && !tried.has(f.id)).sort((a, b) => Number(b.id === "scale") - Number(a.id === "scale"))[0];
    if (!next) return robot.xml;
    tried.add(next.id);
    robot = parseUrdf(next.fix!.apply());
  }
}

// ---------- judging ----------

/** What to multiply a part's size by, going by its longest side. */
function factorFor(longest: number): number {
  if (longest > BIG) return 0.001;
  return longest > 0 && longest < SMALL ? 1000 : 1;
}
/** No real object has this inertia: each axis must be positive, and no more than the other two together. */
function impossible(i: Inertial): boolean {
  const [low, mid, high] = principal(i);
  return !(low > high * 1e-6) || !(low + mid >= high * (1 - 1e-7)); // also true when a value is missing. Gazebo allows no more slack, and refuses perfect needles
}
/** Possible, but not for a part of this size: usually wrong units, or values copied from elsewhere. */
function unlikely(l: Link, measures: Measures): boolean {
  const box = boundsOf([...l.shapes, ...l.collisions], measures);
  if (!box) return false;
  const across = box.getSize(new Vector3()).lengthSq(), perKg = principal(l.inertial!)[2] / l.inertial!.mass;
  const off = box.distanceToPoint(new Vector3(...l.inertial!.pose.xyz));
  return perKg > across || perKg < across * 1e-4 || off * off > across;
}
/** Degrees between a direction and the nearest of x, y and z. */
const tilt = (axis: Vec3) => (Math.acos(Math.min(1, Math.max(...axis.map(Math.abs)))) * 180) / Math.PI;

/** A plain shape standing in for a 3D model. Things that roll need to stay round, or there's no answer. */
function simpler(s: Shape, measures: Measures, spins: boolean): Shape | null {
  if (s.geometry.kind !== "mesh") return s;
  const solid = solidOf(s.geometry, measures);
  if (!solid) return null;
  const at = poseMatrix(s.pose).multiply(new Matrix4().makeTranslation(...solid.center)), size = solid.size;
  if (!spins) return { ...s, pose: poseFrom(at), geometry: { kind: "box", size } };
  const along = [0, 1, 2].find((k) => Math.abs(size[(k + 1) % 3] - size[(k + 2) % 3]) < 0.05 * size[(k + 1) % 3]);
  if (along === undefined) return null;
  if (along === 0) at.multiply(new Matrix4().makeRotationY(Math.PI / 2));
  if (along === 1) at.multiply(new Matrix4().makeRotationX(Math.PI / 2));
  return { ...s, pose: poseFrom(at), geometry: { kind: "cylinder", radius: size[(along + 1) % 3] / 2, length: size[along] } };
}
function poseFrom(m: Matrix4): Pose {
  const e = new Euler().setFromRotationMatrix(m, "ZYX");
  return { xyz: new Vector3().setFromMatrixPosition(m).toArray(), rpy: [e.x, e.y, e.z] };
}
/** A small round weight, for a link with no shape to go by. */
const ball = (mass: number, at: Vec3) => estimate([{
  pose: { xyz: at, rpy: [0, 0, 0] }, color: null, geometry: { kind: "sphere", radius: Math.cbrt((3 * mass) / (4 * Math.PI * DENSITY)) },
}], new Map(), mass);
