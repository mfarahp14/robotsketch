// A sensible starting program for any robot, so the tool opens with something moving.
import { type Segment, sample } from "./motion";
import { type DrivenJoint, type Robot, atRest, drivenJoints, forwardKinematics, fromShown, restOf, tidyShown } from "./robot";
import { type Context, type Poses, type Step, partWay, snippetById } from "./snippets";
import type { Measures } from "./solids";
import { limbsOf, standOf, standing, underFloor } from "./stance";
import { reach as bring } from "./reach";
import { type CameraSpot, type TagSpot, sightOf } from "./sight";
import { findWheels } from "./wheels";

/** What snippets need to know about a robot. `looks` is where someone put its camera and the tag, if they did. */
export function contextOf(robot: Robot, poses: Poses, measures: Measures, fixed: boolean, looks: { camera?: CameraSpot; tag?: TagSpot } = {}): Context {
  const wheels = findWheels(robot, measures, fixed), stand = standOf({ robot, measures, doc: { fixed }, wheels: typeof wheels === "string" ? null : wheels });
  return { joints: drivenJoints(robot), poses, wheels, sight: sightOf(robot, measures, stand, looks.camera ?? null, looks.tag ?? null) };
}

/** Stands on legs that nothing holds up, so moving one joint far tips it over, or strains against the floor. */
const onLegs = (robot: Robot, fixed: boolean) => !fixed && robot.joints.length >= 4;

/** Lowers the body with every foot staying where it is. Null if the legs can't do that. */
function crouch(robot: Robot): Record<string, number> | null {
  const rest = atRest(robot), at = forwardKinematics(robot, rest);
  const place = (link: string) => at.get(link)!.elements.slice(12, 15) as [number, number, number];
  const ends = (link: string): string[] => { const next = robot.joints.filter((j) => j.parent === link); return next.length ? next.flatMap((j) => ends(j.child)) : [link]; };
  const legs = limbsOf(robot).limbs.map((j) => ({ hip: place(j.child)[2], foot: ends(j.child).sort((a, b) => place(a)[2] - place(b)[2])[0] }));
  const ground = Math.min(...legs.map((l) => place(l.foot)[2])), tall = Math.max(...legs.map((l) => l.hip)) - ground;
  const standing = legs.filter((l) => place(l.foot)[2] - ground < 0.1 * tall);
  if (standing.length < 3) return null;
  let q = rest;
  for (const { foot } of standing) {
    const [x, y, z] = place(foot), { positions, miss } = bring(robot, foot, [0, 0, 0], [x, y, z + 0.12 * tall], q);
    if (miss > 0.01 * tall) return null;
    q = { ...q, ...positions };
  }
  return Object.fromEntries(drivenJoints(robot).map((j) => [j.name, tidyShown(j, q[j.name])]));
}

export function starterPoses(robot: Robot, measures: Measures = new Map(), fixed = true): Poses {
  const joints = drivenJoints(robot);
  if (!joints.length) return {};
  const home = Object.fromEntries(joints.map((j) => [j.name, tidyShown(j, restOf(j))]));
  /** Part of the way from home to a fraction of each joint's range. */
  const toward = (j: DrivenJoint, fraction: number, part: number) => tidyShown(j, fromShown(j, home[j.name] + (partWay(j, fraction) - home[j.name]) * part));
  // Most of the way through every joint's range looks lively. Robots on legs fall over if they do that, so they only bend a little.
  const lively = Object.fromEntries(joints.map((j) => [j.name, onLegs(robot, fixed) ? toward(j, 0.7, 0.25) : partWay(j, 0.7)]));
  const height = standing(robot, measures, fixed), touches = fixed && underFloor(robot, measures, height, undefined, -0.01); // some rest right on it
  const clear = (pose: Record<string, number>) => [0.2, 0.4, 0.6, 0.8, 1].every((part) =>
    !underFloor(robot, measures, height, Object.fromEntries(joints.map((j) => [j.name, fromShown(j, home[j.name] + (pose[j.name] - home[j.name]) * part)])), touches ? 0.005 : -0.01));
  if (onLegs(robot, fixed)) return { home, reach: crouch(robot) ?? lively };
  if (!fixed || clear(lively)) return { home, reach: lively };
  // On some robots that's in the floor. Then take the joints one at a time, each as far as it can go, one way or the other.
  const reach = { ...home };
  for (const j of joints) {
    for (const [fraction, part] of [[0.7, 1], [0.3, 1], [0.7, 0.5], [0.3, 0.5], [0.7, 0.2], [0.3, 0.2]]) {
      const there = { ...reach, [j.name]: toward(j, fraction, part) };
      if (clear(there)) { reach[j.name] = there[j.name]; break; }
    }
  }
  return { home, reach };
}
/** The steps in which part of the robot would go through the floor. Walking robots are left out: how they stand depends on balance. */
export function stepsUnderFloor(robot: Robot, measures: Measures, fixed: boolean, segments: Segment[]): Set<number> {
  const out = new Set<number>(), steady = fixed || segments.some((s) => s.distance || s.turn);
  if (!steady) return out;
  const height = standing(robot, measures, fixed);
  if (underFloor(robot, measures, height)) return out; // it starts there, so moves aren't to blame
  for (const s of segments) for (let i = 1; i <= 8 && !out.has(s.step); i++) {
    const at = sample([{ ...s, start: 0 }], (s.duration * i) / 8)!.positions;
    // Wheels are left as they are: a turning one never gets lower, but the box around it would.
    if (underFloor(robot, measures, height, Object.fromEntries(drivenJoints(robot).map((j) => [j.name, at[j.name]])))) out.add(s.step);
  }
  return out;
}
export function starterSteps(ctx: Context, robot: Robot, fixed: boolean): Step[] {
  // Something that drives starts by driving.
  const steps = ["drive_shape", "play_sequence", "sweep"].map(snippetById).filter((s) => !s.unfit(ctx) && !(s.id === "sweep" && typeof ctx.wheels === "string" && onLegs(robot, fixed))).map((s, i) => ({ id: i + 1, snippet: s.id, values: s.defaults(ctx) }));
  // Robots start at home, so go somewhere else first. Ending stretched out makes the sweep easy to see.
  for (const s of steps) if (s.snippet === "play_sequence" && ctx.poses.reach) s.values.poses = ["reach", "home", "reach"];
  return steps;
}
