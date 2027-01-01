// Works out joint positions that bring a part of the robot to a chosen point.
import { Matrix3, Vector3 } from "three";
import { type DrivenJoint, type Positions, type Robot, type Vec3, drivenJoints, forwardKinematics } from "./robot";

/** The joints that move this link and can be driven, from the base outwards. */
export function movers(robot: Robot, link: string): DrivenJoint[] {
  const above = new Map(robot.joints.map((j) => [j.child, j])), driven = new Map(drivenJoints(robot).map((j) => [j.name, j]));
  const out: DrivenJoint[] = [];
  for (let j = above.get(link); j; j = above.get(j.parent)) { const d = driven.get(j.name); if (d) out.unshift(d); }
  return out;
}

/**
 * Positions for the joints that move `link`, so that `point` on it gets as near to `target` as their limits allow, without
 * moving them further from `from` than it takes. The point is in the link's own frame and the target in the base's.
 */
export function reach(robot: Robot, link: string, point: Vec3, target: Vec3, from: Positions): { positions: Positions; miss: number } {
  const chain = movers(robot, link), goal = new Vector3(...target), start: Positions = { ...from };
  const at = (q: Positions) => new Vector3(...point).applyMatrix4(forwardKinematics(robot, q).get(link)!);
  const keep = (j: DrivenJoint, v: number) => Math.min(j.limit.upper, Math.max(j.limit.lower, v));
  const only = (q: Positions) => Object.fromEntries(chain.map((j) => [j.name, q[j.name]]));
  let best = { positions: only(start), miss: at(start).distanceTo(goal) };
  if (!chain.length) return best;
  const first = forwardKinematics(robot, start), size = Math.max(1e-3, ...chain.map((j) => at(start).distanceTo(new Vector3().setFromMatrixPosition(first.get(j.child)!))));
  const near = size * 1e-4;

  const walk = (q: Positions) => {
    for (let i = 0; i < 60; i++) {
      const frames = forwardKinematics(robot, q), tip = new Vector3(...point).applyMatrix4(frames.get(link)!), off = goal.clone().sub(tip);
      if (off.length() < best.miss) best = { positions: only(q), miss: off.length() };
      if (off.length() < near) return;
      off.clampLength(0, size * 0.3); // a long way at once overshoots
      // How the point moves with each joint. Joints at a limit that would push on past it sit this round out.
      const columns = chain.map((j) => {
        const frame = frames.get(j.child)!, axis = new Vector3(...j.axis).transformDirection(frame);
        return j.type === "prismatic" ? axis.multiplyScalar(size) : axis.cross(tip.clone().sub(new Vector3().setFromMatrixPosition(frame)));
      });
      let free = chain.map(() => true), step: number[] = [];
      for (let again = true; again;) {
        again = false;
        // Damped least squares: small steps where the arm is stretched out, where exact ones would be endless.
        const m = [0, 0, 0, 0, 0, 0, 0, 0, 0], damp = (size * 0.03) ** 2;
        columns.forEach((c, k) => { if (free[k]) { const v = c.toArray(); for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) m[r * 3 + s] += v[r] * v[s]; } });
        const push = off.clone().applyMatrix3(new Matrix3().set(m[0] + damp, m[1], m[2], m[3], m[4] + damp, m[5], m[6], m[7], m[8] + damp).invert());
        step = columns.map((c, k) => (free[k] ? c.dot(push) * (chain[k].type === "prismatic" ? size : 1) : 0));
        free = free.map((f, k) => {
          const j = chain[k], now = q[j.name], stuck = f && (step[k] > 0 ? now >= j.limit.upper - 1e-9 : step[k] < 0 && now <= j.limit.lower + 1e-9);
          if (stuck) again = true;
          return f && !stuck;
        });
      }
      const next = { ...q };
      let moved = 0;
      chain.forEach((j, k) => { next[j.name] = keep(j, q[j.name] + step[k]); moved = Math.max(moved, Math.abs(next[j.name] - q[j.name])); });
      if (moved < 1e-6) return;
      q = next;
    }
  };
  walk(start);
  // A straight arm can't tell which way to fold. Bend it a little each way and see if that gets closer.
  for (const bend of [0.3, -0.3, 1]) {
    if (best.miss < size * 0.01) break;
    const was = best;
    walk({ ...start, ...Object.fromEntries(chain.map((j, k) => [j.name, keep(j, start[j.name] + bend * (k % 2 ? -1 : 1) * (j.type === "prismatic" ? size * 0.2 : 1))])) });
    if (was.miss - best.miss < size * 0.01) best = was; // not worth jumping over for
  }
  return best;
}

/**
 * Moves a point of a part in a straight line, a little further with each call. Every call starts from where the joints are
 * and steers back to the line. `stuck` once it has hardly got further for a while: it's as far as it goes.
 */
export function along(robot: Robot, link: string, point: Vec3, way: Vec3): (from: Positions, far: number) => { positions: Positions; stuck: boolean } {
  const to = new Vector3(...way), at = (q: Positions) => new Vector3(...point).applyMatrix4(forwardKinematics(robot, q).get(link)!);
  let start: Vector3 | null = null, slow = 0;
  return (from, far) => {
    start ??= at(from);
    const gone = at(from).sub(start).dot(to);
    const { positions } = reach(robot, link, point, start.clone().addScaledVector(to, gone + far).toArray(), from);
    slow = at({ ...from, ...positions }).sub(start).dot(to) - gone < far * 0.2 ? slow + 1 : 0;
    return { positions, stuck: slow >= 10 };
  };
}
