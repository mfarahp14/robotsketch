import { describe, expect, it } from "vitest";
import { PRESETS, defaultsOf } from "../src/presets";
import { starterPoses } from "../src/project";
import { along, reach } from "../src/reach";
import { type Positions, type Vec3, drivenJoints, forwardKinematics, fromShown, parseUrdf } from "../src/robot";
import { Vector3 } from "three";

const arm = parseUrdf(PRESETS[0].urdf(defaultsOf(PRESETS[0]))), tip = arm.joints.at(-1)!.child, point: Vec3 = [0, 0, 0.1];
const at = (q: Positions) => new Vector3(...point).applyMatrix4(forwardKinematics(arm, q).get(tip)!);
const rest = Object.fromEntries(drivenJoints(arm).map((j) => [j.name, 0]));

describe("bringing a part to a point", () => {
  it("follows a hand to places the arm can be", () => {
    for (let i = 0; i < 60; i++) {
      const q = Object.fromEntries(drivenJoints(arm).map((j, k) => [j.name, j.limit.lower + (j.limit.upper - j.limit.lower) * ((i * (0.37 + 0.21 * k) + 0.13) % 1) ]));
      // Dragged there bit by bit, as a hand would.
      let now: Positions = rest, miss = 1;
      for (let part = 1; part <= 20; part++) {
        const target = at(Object.fromEntries(Object.keys(q).map((n) => [n, (q[n] * part) / 20]))), got = reach(arm, tip, point, target.toArray(), now);
        now = got.positions;
        miss = at(now).distanceTo(target);
        expect(miss).toBeCloseTo(got.miss, 6);
      }
      expect(miss).toBeLessThan(0.01);
    }
  });
  it("folds a straight arm", () => {
    const target = at(rest).add(new Vector3(0, 0, -0.1));
    expect(reach(arm, tip, point, target.toArray(), rest).miss).toBeLessThan(0.01);
  });
  it("points at what's out of reach, within every limit", () => {
    const { positions, miss } = reach(arm, tip, point, [5, 0, 0.3], rest);
    expect(miss).toBeGreaterThan(1);
    for (const j of drivenJoints(arm)) { expect(positions[j.name]).toBeGreaterThanOrEqual(j.limit.lower); expect(positions[j.name]).toBeLessThanOrEqual(j.limit.upper); }
    expect(at(positions).x).toBeGreaterThan(at(rest).x + 0.2);
  });
  it("moves little for a small pull", () => {
    const from = { ...rest, shoulder: 0.5, elbow: 0.8 }, target = at(from).add(new Vector3(0.005, 0, 0));
    const { positions } = reach(arm, tip, point, target.toArray(), from);
    for (const n in positions) expect(Math.abs(positions[n] - (from as Positions)[n])).toBeLessThan(0.1);
  });
});

it("a robot on four legs starts by crouching, with its feet where they were", () => {
  const box = '<inertial><mass value="1"/><inertia ixx=".01" iyy=".01" izz=".01" ixy="0" ixz="0" iyz="0"/></inertial><collision><geometry><box size=".04 .04 .04"/></geometry></collision>';
  const joint = (n: string, p: string, c: string, xyz: string) => `<joint name="${n}" type="revolute"><parent link="${p}"/><child link="${c}"/><origin xyz="${xyz}"/><axis xyz="0 1 0"/><limit lower="-2" upper="2" velocity="5" effort="50"/></joint>`;
  const legs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y], i) => `<link name="u${i}">${box}</link><link name="l${i}">${box}</link><link name="f${i}">${box}</link>
    ${joint(`hip${i}`, "body", `u${i}`, `${x * 0.3} ${y * 0.2} 0`)}${joint(`knee${i}`, `u${i}`, `l${i}`, "0 0 -.25")}<joint name="a${i}" type="fixed"><parent link="l${i}"/><child link="f${i}"/><origin xyz="0 0 -.25"/></joint>`).join("");
  const dog = parseUrdf(`<robot name="dog"><link name="body">${box}</link>${legs}</robot>`), { home, reach: low } = starterPoses(dog, new Map(), false);
  const feet = (pose: Record<string, number>) => { const m = forwardKinematics(dog, Object.fromEntries(drivenJoints(dog).map((j) => [j.name, fromShown(j, pose[j.name])]))); return [0, 1, 2, 3].map((i) => new Vector3().setFromMatrixPosition(m.get(`f${i}`)!)); };
  const before = feet(home);
  feet(low).forEach((f, i) => { expect(f.x).toBeCloseTo(before[i].x, 2); expect(f.y).toBeCloseTo(before[i].y, 2); expect(f.z - before[i].z).toBeCloseTo(0.06, 2); });
});

describe("moving a part along a line", () => {
  const go = (way: Vec3, calls: number, from: Positions) => {
    const move = along(arm, tip, point, way);
    let q = from, stuck = false, off = 0;
    for (let i = 0; i < calls && !stuck; i++) {
      const got = move(q, 0.005);
      q = { ...q, ...got.positions };
      stuck = got.stuck;
      if (!stuck) { const gone = at(q).sub(at(from)), w = new Vector3(...way); off = Math.max(off, gone.sub(w.multiplyScalar(gone.dot(w))).length()); }
    }
    return { gone: at(q).sub(at(from)).dot(new Vector3(...way)), off, stuck };
  };
  const bent = reach(arm, tip, point, at(rest).add(new Vector3(0.1, 0, -0.15)).toArray(), rest).positions;
  it("keeps to the line", () => {
    for (const way of [[0, 0, -1], [0, 1, 0], [-1, 0, 0]] as Vec3[]) {
      const { gone, off, stuck } = go(way, 20, bent);
      expect(stuck).toBe(false);
      expect(gone).toBeCloseTo(0.1, 2);
      expect(off).toBeLessThan(0.005);
    }
  });
  it("says when it can't get further", () => expect(go([0, 0, 1], 400, bent).stuck).toBe(true));
});
