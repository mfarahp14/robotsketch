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
import { PICTURE, cameraParts, outwards, tagMatrix } from "../../src/sight";
import { standOf } from "../../src/stance";
import { CARRIES } from "../carry";
import { baseMatrix } from "../../src/wheels";

const out = process.env.GAZEBO_OUT, only = process.env.ROBOTS?.split(",");
const wanted = (id: string) => !only || only.includes(id);
function write(id: string, s: Session) {
  const block = typeof s.block === "string" ? null : s.block;
  for (const [path, data] of rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc, block, sight: s.sight })) {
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
  if (s.sight && !s.lost) { // where in the picture the tag should be at the end
    const { positions, place } = sample(s.segments, Infinity)!, p = new Vector3().setFromMatrixPosition(s.sight.eye(positions, place).invert().multiply(tagMatrix(s.sight.tag)));
    const k = PICTURE.width / 2 / Math.tan((PICTURE.across * Math.PI) / 360);
    writeFileSync(join(out!, id, "sees.txt"), `${PICTURE.width / 2 - (p.y / p.x) * k} ${PICTURE.height / 2 - (p.z / p.x) * k}\n`);
  }
  if (!s.wheels) return;
  const { place } = sample(s.segments, Infinity)!, m = baseMatrix(place, s.wheels.centre).elements; // where it should end up: x, y and which way it faces
  writeFileSync(join(out!, id, "place.txt"), `${m[12]} ${m[13]} ${place.facing}\n`);
}

it.skipIf(!out)("writes the projects", () => {
  URL.createObjectURL = () => "blob:x";
  const starters = PRESETS.flatMap((p) => [{ p, id: p.id, camera: false }, { p, id: `${p.id}_camera`, camera: true }]);
  for (const { p, id, camera } of starters.filter(({ id, camera }) => wanted(id) && (only || !camera))) { // every snippet that fits, at full speed
    const s = new Session(null); s.openPreset(p.id);
    if (camera) s.change((d) => { const link = cameraParts(s.robot)[0]; d.camera = { link, way: outwards(s.robot, s.measures, link) }; });
    s.change((d) => {
      d.steps = SNIPPETS.filter((x) => !x.unfit(s.ctx)).map((x, i) => {
        const values = x.defaults(s.ctx);
        return { id: i + 1, snippet: x.id, values: { ...values, ...("times" in values && { times: 1 }) } };
      });
      d.speed = 1;
    });
    s.change((d) => { d.steps = [...d.steps.filter((x) => x.snippet !== "find_tag"), ...d.steps.filter((x) => x.snippet === "find_tag")]; }); // last, so that what it ends up seeing can be checked
    write(id, s);
  }
  const real = (e: (typeof LIBRARY)[number]) => { // needs the files `npm run library` downloads
    const from = "library/.cache/files/" + e.base.slice(8), s = new Session(null);
    s.openUrdf(readFileSync(from + e.urdf, "utf8"), new Map(e.files.map((f) => [f, new Uint8Array(readFileSync(from + f))])), { fixed: e.fixed });
    if (s.findings.some((f) => f.fix && !f.fix.judgement)) s.fix();
    for (const id of ["endless", "strength", "detailed", "ghost"])
      if ((id !== "endless" || !s.canMove) && s.findings.some((f) => f.id === id && f.fix)) s.fix(id);
    return s;
  };
  const looking = (s: Session) => s.change((d) => {
    const x = s.ctx.sight;
    if (typeof x === "string") throw new Error(x);
    d.steps.push({ id: 99, snippet: "find_tag", values: { joint: x.around!.name, ...x.round, seconds: 1 } });
  });
  for (const e of LIBRARY) { // the starter program, and with _camera it looks for the tag after that
    if (wanted(e.id)) write(e.id, real(e));
    if (only?.includes(`${e.id}_camera`)) { const s = real(e); looking(s); write(`${e.id}_camera`, s); }
  }
  for (const [id, { of, urdf, poses, values }] of Object.entries(CARRIES).filter(([id]) => wanted(id))) {
    const s = of ? real(LIBRARY.find((e) => e.id === of)!) : new Session(null);
    if (urdf) s.openUrdf(urdf, new Map());
    s.change((d) => { d.poses = poses; d.steps = [{ id: 1, snippet: "pick_and_place", values }]; });
    if (typeof s.block === "string" || !s.block) throw new Error(`${id}: ${s.block ?? s.problems.flat()}`);
    write(id, s);
  }
}, 300000);
