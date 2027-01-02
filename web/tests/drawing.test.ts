// What the drawing shows besides the robot: the lines it leaves, scribbles of its poses, what's written on it, and its paper.
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { type Mark, rangeChanged, rangeMark, sizeMark } from "../src/marks";
import { sample, totalTime } from "../src/motion";
import { PAPERS, paperFor } from "../src/paper";
import { PRESETS, defaultsOf } from "../src/presets";
import { type Vec3, drivenJoints, forwardKinematics, parseUrdf } from "../src/robot";
import { Session } from "../src/session";
import { middleOf, standOf } from "../src/stance";
import { sticks } from "../src/stick";
import { fresh, swell, trace } from "../src/trace";
import { baseMatrix } from "../src/wheels";

const open = (id: string, ...steps: [string, object][]) => {
  const s = new Session(null);
  s.openPreset(id);
  if (steps.length) s.change((d) => { d.steps = steps.map(([snippet, values], i) => ({ id: i + 1, snippet, values: values as never })); });
  return s;
};
const lines = (s: Session) => trace(s.robot, s.measures, standOf(s), s.segments);
const away = (a: Vec3, b: Vec3) => new Vector3(...a).distanceTo(new Vector3(...b));

describe("the lines a robot draws", () => {
  it("go where its hand goes, all the way to the end", () => {
    const s = open("arm"), { times, limbs, way } = lines(s), middle = middleOf(s.robot, s.measures, "hand");
    expect([limbs.length, way, times[0]]).toEqual([1, null, 0]);
    expect(times.at(-1)).toBeCloseTo(totalTime(s.segments), 9);
    times.forEach((t, i) => {
      const hand = forwardKinematics(s.robot, sample(s.segments, t)!.positions).get("hand")!;
      expect(away(new Vector3(...middle).applyMatrix4(hand).toArray(), limbs[0][i])).toBeLessThan(1e-9);
    });
  });
  it("are only one for both jaws of a gripper, and none where nothing moves", () => {
    expect(lines(open("slide_gripper")).limbs).toHaveLength(1);
    expect(lines(open("arm", ["wait", { seconds: 2 }]))).toMatchObject({ limbs: [], way: null });
    const s = open("arm");
    s.change((d) => { d.steps = []; });
    expect(lines(s)).toMatchObject({ times: [], limbs: [], way: null });
  });
  it("run along the floor behind a robot that drives", () => {
    const s = open("rover", ["drive", { distance: 1, seconds: 4 }], ["turn", { angle: 90, seconds: 4 }], ["drive", { distance: 1, seconds: 4 }]), { way } = lines(s), [x, y] = standOf(s).centre;
    expect(away(way![0], [x, y, 0])).toBeLessThan(1e-9);
    expect(away(way!.at(-1)!, [x + 1, y + 1, 0])).toBeLessThan(1e-9);
  });
  it("go along with a robot that drives, at the height it stands at", () => {
    const s = open("rover", ["sweep", { joint: drivenJoints(open("rover").robot)[0].name, start: -90, end: 90, seconds: 2, times: 6 }], ["drive", { distance: 1, seconds: 4 }]);
    const stand = { ...standOf(s), height: 0.4 }, { limbs, times } = trace(s.robot, s.measures, stand, s.segments);
    expect(limbs).toHaveLength(1);
    const { positions, place } = sample(s.segments, times.at(-1)!)!, where = forwardKinematics(s.robot, positions), base = baseMatrix(place, stand.centre);
    const spots = s.robot.links.map((l) => { const p = new Vector3(...middleOf(s.robot, s.measures, l.name)).applyMatrix4(where.get(l.name)!); p.z += stand.height; return p.applyMatrix4(base).toArray() as Vec3; });
    expect(Math.min(...spots.map((p) => away(p, limbs[0].at(-1)!)))).toBeLessThan(1e-9);
    expect(limbs[0].at(-1)![0] - limbs[0][0][0]).toBeCloseTo(1, 1);
  });
});

describe("how a line is drawn", () => {
  const along = (...xs: number[]): Vec3[] => xs.map((x) => [x, 0, 0]);
  it("is dashed once where the robot goes back over it", () => {
    expect(fresh(along(0, 1, 2, 3, 2, 1, 0), 0.1)).toEqual([along(0, 1, 2, 3)]);
    expect(fresh([...along(0, 1, 2, 1), [1, 1, 0]], 0.1)).toEqual([along(0, 1, 2), [[1, 0, 0], [1, 1, 0]]]);
  });
  it("is thicker where the robot is slower", () => {
    const [, fast, slow] = swell(along(0, 2, 2.5), [0, 1, 2]);
    expect(slow).toBeGreaterThan(fast);
  });
});

describe("a pose as a scribble", () => {
  it("shows how the robot stands, the right way up", () => {
    const s = open("arm"), [up, bent] = sticks(s.robot, s.measures, [{}, { shoulder: 1.2, elbow: 0.8 }], 96, 72), foot = Number(/^M\S+ ([^ML]+)/.exec(up.lines)![1]);
    expect(up.pens[0][1]).toBeLessThan(foot - 40); // y goes down
    expect(bent.pens[0][1]).toBeGreaterThan(up.pens[0][1] + 10);
  });
  it("fits its sheet, with the pen at the end of a line", () => {
    for (const p of PRESETS) {
      const s = open(p.id), q = drivenJoints(s.robot), poses = [0, 0.3, 1].map((part) => Object.fromEntries(q.map((j) => [j.name, j.limit.lower + (j.limit.upper - j.limit.lower) * part])));
      for (const { lines, joints, pens } of sticks(s.robot, s.measures, poses, 96, 72)) {
        expect(pens).toHaveLength(1);
        expect(lines).toContain(`L${pens[0].join(" ")}`);
        for (const [x, y] of [...lines.matchAll(/[ML](\S+) ([^ML]+)/g)].map((m) => [Number(m[1]), Number(m[2])]).concat(joints)) expect([x >= 0, x <= 96, y >= 0, y <= 72]).toEqual([true, true, true, true]);
      }
    }
  });
  it("is an empty sheet for a robot of one part", () => {
    const robot = parseUrdf(`<robot name="stone"><link name="a"/></robot>`);
    expect(sticks(robot, new Map(), [{}], 96, 72)).toEqual([{ lines: "", joints: [], pens: [] }]);
  });
});

describe("what's written on a robot", () => {
  const changed = (id: string, key: string, by: number) => { const p = PRESETS.find((x) => x.id === id)!, vars = defaultsOf(p); return [vars, { ...vars, [key]: vars[key] + by }].map((v) => parseUrdf(p.urdf(v))); };
  const long = ({ places }: Mark) => places.map(({ points }) => away(points[0], points.at(-1)!));

  it("is as long as the size it names, on the part that has it", () => {
    const where: Record<string, string[]> = {};
    for (const p of PRESETS) for (const v of p.variables.filter((x) => x.unit === "m")) {
      const [robot, other] = changed(p.id, v.key, v.step), mark = sizeMark(robot, other, v.value, "");
      if (!mark) continue;
      for (const l of long(mark)) expect(l).toBeCloseTo(v.value, 9);
      where[`${p.id} ${v.key}`] = [...new Set(mark.places.map((x) => x.link))];
    }
    expect(where).toEqual({
      "arm base": ["base_link"], "arm upper": ["upper_arm"], "arm fore": ["forearm"], "pan_tilt post": ["base_link"], "pan_tilt camera": ["camera"], "slide_gripper rail": ["rail"],
      "slide_gripper height": ["base_link"], "rover length": ["base_link"], "rover width": ["base_link"], "rover wheel": ["left_wheel", "right_wheel"], "rover mast": ["mast"],
    });
  });
  it("shows a joint's range where the joint really takes its part", () => {
    for (const p of PRESETS) {
      const s = open(p.id), still = Object.fromEntries(drivenJoints(s.robot).map((j) => [j.name, 0]));
      for (const j of drivenJoints(s.robot)) {
        const { places: [{ points, link }], hand } = rangeMark(s.robot, s.measures, j);
        [j.limit.lower, j.limit.upper].forEach((at, end) => {
          const where = forwardKinematics(s.robot, { ...still, [j.name]: at }), tip = new Vector3(...hand!.points[1]).applyMatrix4(where.get(hand!.link)!);
          expect(away(tip.toArray(), new Vector3(...points.at(-end)!).applyMatrix4(where.get(link)!).toArray())).toBeLessThan(1e-9);
        });
      }
    }
  });
  it("names both ends the way people read them", () => {
    const words = (id: string) => { const s = open(id); return drivenJoints(s.robot).map((j) => rangeMark(s.robot, s.measures, j).words); };
    expect(words("arm")).toEqual([["−170°", "170°"], ["−110°", "110°"], ["−110°", "110°"]]);
    expect(words("slide_gripper")).toEqual([["0 m", "0.45 m"], ["0 m", "0.04 m"]]);
  });
  it("finds the joint that a changed range is about", () => {
    const joint = (id: string, key: string) => { const [a, b] = changed(id, key, 1); return rangeChanged(a, b)?.name; };
    expect([joint("arm", "bend"), joint("pan_tilt", "tilt"), joint("arm", "speed")]).toEqual(["shoulder", "tilt", undefined]);
  });
});

describe("the paper", () => {
  it("is never the robot's own colour", () => {
    for (const [colour, name] of Object.entries({ "#2f9bd8": "sky", "#1fa86a": "mint", "#f5bd00": "butter", "#f07a1c": "apricot", "#7d55e0": "lilac", "#e0506a": "rose" }))
      for (const robot of ["a", "b", "c", "d", "e"]) expect(paperFor(robot, [[colour, 1], ["#333333", 5]])).not.toBe(PAPERS[name as keyof typeof PAPERS]);
  });
  it("stays the same for one robot, and differs between grey ones", () => {
    const grey: [string, number][] = [["#c8c8cc", 1]], sheets = Array.from({ length: 30 }, (_, i) => paperFor(`robot ${i}`, grey));
    expect(Array.from({ length: 30 }, (_, i) => paperFor(`robot ${i}`, grey))).toEqual(sheets);
    expect(new Set(sheets).size).toBeGreaterThan(3);
  });
});
