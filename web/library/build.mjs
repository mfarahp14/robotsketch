// Rebuilds src/library.json, the robots the app offers ready to open.
//   git clone --depth 1 https://github.com/robot-descriptions/robot_descriptions.py ../../robot_descriptions.py
//   npm run library -- ../../robot_descriptions.py [id ...]
// Takes the index's list, downloads each robot from its maker at the exact version the index names, and puts it
// through the app's own import, check-up and ROS export. Robots that fail are left out, with the reason in report.md.
// Downloads are kept in library/.cache. With ids, only those robots are tried and nothing is written.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url)), cache = join(here, ".cache"), run = promisify(execFile);
const [checkout, ...only] = process.argv.slice(2);
const HEAVIEST = 40e6; // bytes; more than this is too slow to open from the web
const KINDS = ["arm", "dual_arm", "wheeled", "mobile_manipulator", "quadruped", "biped", "humanoid", "drone", "end_effector", "educational"];

// Well-known robots the index only has as templates. This collection has them as finished URDFs.
const GEPETTO = { url: "https://github.com/Gepetto/example-robot-data", commit: "d40d936be95e6563912b20202dfd7e0173536513", licence: "BSD-2-Clause", terms: "LICENSE" };
const MORE = [
  ["ur3", "UR3", "Universal Robots", "arm", "ur_description/urdf/ur3_robot.urdf"], ["ur5", "UR5", "Universal Robots", "arm", "ur_description/urdf/ur5_robot.urdf"],
  ["ur10", "UR10", "Universal Robots", "arm", "ur_description/urdf/ur10_robot.urdf"], ["xarm7", "xArm7", "UFACTORY", "arm", "xarm_description/urdf/xarm7.urdf"],
].map(([id, title, maker, tag, path]) => ({ ...GEPETTO, id, title, maker, tags: [tag], urdf: `robots/${path}` }));

async function each(items, atOnce, work) {
  const queue = items.entries();
  await Promise.all(Array.from({ length: atOnce }, async () => { for (const [i, x] of queue) await work(x, i); }));
}

/** Every file path in a repository at one version. Fetches the list only, not the files. */
const trees = new Map();
function tree({ url, commit }) {
  const key = `${url}@${commit}`;
  if (!trees.has(key)) trees.set(key, (async () => {
    const dir = join(cache, "git", key.replace(/\W+/g, "_")), git = (...args) => run("git", ["-C", dir, ...args], { maxBuffer: 1e8, timeout: 120000 });
    if (!existsSync(join(dir, "files.json"))) {
      mkdirSync(dir, { recursive: true });
      await git("init", "-q");
      await git("fetch", "-q", "--depth", "1", "--filter=blob:none", url, commit);
      const files = (await git("ls-tree", "-r", "-z", "--name-only", "FETCH_HEAD")).stdout.split("\0").filter(Boolean);
      const exact = (await git("rev-parse", "FETCH_HEAD^{commit}")).stdout.trim(); // the index names some versions by tag, which can move
      writeFileSync(join(dir, "files.json"), JSON.stringify({ exact, files }));
    }
    return JSON.parse(readFileSync(join(dir, "files.json"), "utf8"));
  })());
  return trees.get(key);
}
async function download(base, path) {
  const kept = join(cache, "files", base.replace(/^https:\/\//, ""), path);
  if (!existsSync(kept)) {
    const reply = await fetch(base + path.split("/").map(encodeURIComponent).join("/"), { signal: AbortSignal.timeout(60000) });
    if (!reply.ok) throw new Error(`${path} can't be downloaded (${reply.status})`);
    mkdirSync(dirname(kept), { recursive: true });
    writeFileSync(kept, new Uint8Array(await reply.arrayBuffer()));
  }
  const bytes = new Uint8Array(readFileSync(kept));
  if (new TextDecoder().decode(bytes.subarray(0, 40)).startsWith("version https://git-lfs")) throw new Error("its 3D files are kept in Git LFS, which web pages can't read");
  return bytes;
}

async function main() {
  console.warn = () => {}; // the 3D file reader comments on every file
  const listed = JSON.parse(execFileSync("python3", [join(here, "index.py"), checkout], { encoding: "utf8", maxBuffer: 1e8 }));
  const { window } = new JSDOM("", { url: "http://localhost" });
  for (const k of ["document", "DOMParser", "XMLSerializer", "Node", "Element"]) globalThis[k] = window[k];
  URL.createObjectURL = () => "data:,"; // textures aren't looked at here
  const vite = await createServer({ root: join(here, ".."), server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  const load = (path) => vite.ssrLoadModule(path);
  const [{ Session }, { findAsset }, { parseUrdf }, { meshNames }, { rosWorkspace }] = await Promise.all(["/src/session.ts", "/src/assets.ts", "/src/robot.ts", "/src/meshes.ts", "/src/ros/export.ts"].map(load));

  /** The file in the repository that a path in the URDF means: next to the URDF, in a ROS package, or the closest match. */
  const resolve = (files, urdf, name) => {
    const beside = posix.normalize(posix.join(posix.dirname(urdf), name));
    if (!/^[a-z]+:/i.test(name) && files.has(beside)) return beside;
    return findAsset(files, name, urdf);
  };
  async function gather(r) {
    const { exact, files } = await tree(r), all = new Map(files.map((f) => [f, new Uint8Array()]));
    const base = `https://raw.githubusercontent.com/${new URL(r.url).pathname.slice(1)}/${exact}/`;
    const xml = new TextDecoder().decode(await download(base, r.urdf)), assets = new Map();
    const get = async (name, from) => {
      const path = resolve(all, from, name);
      if (!path) throw new Error(`it names a file that isn't there: ${name}`);
      if (!assets.has(path)) assets.set(path, await download(base, path));
      return path;
    };
    const meshes = [...meshNames(parseUrdf(xml))];
    await each(meshes, 6, async (name) => {
      const path = await get(name, r.urdf);
      if (!/\.dae$/i.test(path)) return;
      const text = new TextDecoder().decode(assets.get(path));
      for (const [, image] of text.matchAll(/<init_from>([^<]+\.(?:png|jpe?g|tga|bmp))<\/init_from>/gi)) await get(decodeURIComponent(image), path).catch(() => {}); // a missing picture isn't worth losing a robot for
    });
    return { base, xml, assets };
  }
  function tryOut(r, { base, xml, assets }) {
    const s = new Session(null);
    const kind = KINDS.find((k) => r.tags.includes(k)) ?? "other";
    // What it is says more than its shape does.
    const bolted = ["arm", "dual_arm", "end_effector", "biped", "humanoid"].includes(kind) ? { fixed: true } : ["quadruped", "drone"].includes(kind) ? { fixed: false } : null;
    s.openUrdf(xml, assets, bolted || {});
    const found = s.findings.map((f) => f.id);
    if (s.missing.length) throw new Error(`${s.missing.length} of its 3D files can't be read: ${s.missing[0]}`);
    if (!s.canMove && s.findings.some((f) => f.id === "endless")) s.fix("endless"); // the check-up offers the same
    if (!s.canMove) throw new Error("nothing on it can be moved");
    if (s.findings.some((f) => f.fix && !f.fix.judgement)) s.fix();
    const left = s.findings.filter((f) => f.level === "breaks").map((f) => f.id);
    rosWorkspace({ robot: s.robot, assets: s.assets, measures: s.measures, ...s.doc });
    const bytes = [...assets.values()].reduce((sum, a) => sum + a.length, xml.length);
    if (bytes > HEAVIEST) throw new Error(`it's ${Math.round(bytes / 1e6)} MB, too heavy to open from the web`);
    return {
      entry: {
        id: r.id, title: r.title, maker: r.maker, kind, licence: r.licence, ...(r.terms && { terms: r.terms }),
        home: `${r.url}/tree/${base.split("/").at(-2)}/${posix.dirname(r.urdf)}`, base, urdf: r.urdf, files: [...assets.keys()].sort(), bytes, joints: s.ctx.joints.length, ...bolted,
      }, found, left, wheels: s.wheels ? "drives" : s.doc.fixed ? "held" : "stands",
    };
  }

  const wanted = [...MORE, ...listed.robots].filter((r) => !only.length || only.includes(r.id)), good = [], bad = [];
  await each(wanted, 6, async (r) => {
    try {
      if (!r.licence || /NC|ND/.test(r.licence)) throw new Error(`its licence (${r.licence ?? "none given"}) limits what you may do with it`);
      good.push(tryOut(r, await gather(r)));
    } catch (e) { bad.push({ id: r.id, why: String(e?.message ?? e).split("\n")[0].slice(0, 200) }); }
  });
  await vite.close();
  const order = (a, b) => a.localeCompare(b, "en");
  good.sort((a, b) => order(a.entry.id, b.entry.id));
  bad.sort((a, b) => order(a.id, b.id));
  const report = `# Robots in the library

Written by \`npm run library\`. ${good.length} robots pass the app's import, check-up and ROS export.

| Robot | Joints | Size | Problems found | Still breaking after fixes | |
|---|---|---|---|---|---|
${good.map(({ entry: e, found, left, wheels }) => `| ${e.id} | ${e.joints} | ${(e.bytes / 1e6).toFixed(1)} MB | ${found.join(", ")} | ${left.join(", ")} | ${wheels} |`).join("\n")}

## Left out

${bad.map((b) => `- ${b.id}: ${b.why}`).join("\n")}
- Only published as templates that ROS has to fill in: ${listed.skipped.map((s) => s.replace(/_description$/, "")).join(", ")}
`;
  if (only.length) return console.log(report);
  writeFileSync(join(here, "report.md"), report);
  writeFileSync(join(here, "../src/library.json"), `[\n${good.map((g) => JSON.stringify(g.entry)).join(",\n")}\n]\n`);
  console.log(`${good.length} robots, ${bad.length} left out. See library/report.md`);
}
await main();
