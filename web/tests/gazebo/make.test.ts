// Writes ROS projects to try in Gazebo. Run through run.sh; skipped in the normal tests.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Vector3 } from "three";
import { it } from "vitest";
import { blockAt, partsAt } from "../../src/block";
import { LIBRARY } from "../../src/library";
import { sample } from "../../src/motion";
import { PRESETS } from "../../src/presets";
import { rosWorkspace } from "../../src/ros/export";
import { Session } from "../../src/session";
import { SNIPPETS } from "../../src/snippets";
import { standOf } from "../../src/stance";
import { CARRIES } from "../carry";
import { baseMatrix } from "../../src/wheels";

const out = process.env.GAZEBO_OUT, only = process.env.ROBOTS?.split(",");
const wanted = (id: string) => !only || only.includes(id);
function write(id: string, s: Session) {
  const block = typeof s.block === "string" ? null : s.block;
  for (const [path, data] of rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, block })) {
    const at = join(out!, id, path);
    mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, data);
  }
  if (block) { // how far the block should get from where it began, and where it should end up from there
    const from = new Vector3(...block.at), last = s.segments.at(-1)!, far = s.segments.flatMap((x) => Array.from({ length: 11 }, (_, i) => x.start + (x.duration * i) / 10)).map((t) => {
      const { positions, place } = sample(s.segments, t)!;
      return new Vector3().setFromMatrixPosition(blockAt(block, t, partsAt(s.robot, standOf(s), positions, place))).sub(from);
    });
    writeFileSync(join(out!, id, "block.txt"), `${Math.max(...far.map((v) => v.length()))} ${far.at(-1)!.toArray().join(" ")} ${last.start + last.duration}\n`);
  }
  if (!s.wheels) return;
  const { place } = sample(s.segments, Infinity)!, m = baseMatrix(place, s.wheels.centre).elements; // where it should end up: x, y and which way it faces
  writeFileSync(join(out!, id, "place.txt"), `${m[12]} ${m[13]} ${place.facing}\n`);
}

it.skipIf(!out)("writes the projects", () => {
  URL.createObjectURL = () => "blob:x";
  for (const p of PRESETS.filter((p) => wanted(p.id))) { // every snippet that fits, at full speed
    const s = new Session(null); s.openPreset(p.id);
    s.change((d) => {
      d.steps = SNIPPETS.filter((x) => !x.unfit(s.ctx)).map((x, i) => {
        const values = x.defaults(s.ctx);
        return { id: i + 1, snippet: x.id, values: { ...values, ...("times" in values && { times: 1 }) } };
      });
      d.speed = 1;
    });
    write(p.id, s);
  }
  const real = (e: (typeof LIBRARY)[number]) => { // needs the files `npm run library` downloads
    const from = "library/.cache/files/" + e.base.slice(8), s = new Session(null);
    s.openUrdf(readFileSync(from + e.urdf, "utf8"), new Map(e.files.map((f) => [f, new Uint8Array(readFileSync(from + f))])), { fixed: e.fixed });
    if (s.findings.some((f) => f.fix && !f.fix.judgement)) s.fix();
    for (const id of ["endless", "strength", "detailed", "ghost"])
      if ((id !== "endless" || !s.canMove) && s.findings.some((f) => f.id === id && f.fix)) s.fix(id);
    return s;
  };
  for (const e of LIBRARY.filter((e) => wanted(e.id))) write(e.id, real(e)); // the starter program
  for (const [id, { of, urdf, poses, values }] of Object.entries(CARRIES).filter(([id]) => wanted(id))) {
    const s = of ? real(LIBRARY.find((e) => e.id === of)!) : new Session(null);
    if (urdf) s.openUrdf(urdf, new Map());
    s.change((d) => { d.poses = poses; d.steps = [{ id: 1, snippet: "pick_and_place", values }]; });
    if (typeof s.block === "string" || !s.block) throw new Error(`${id}: ${s.block ?? s.problems.flat()}`);
    write(id, s);
  }
}, 300000);
