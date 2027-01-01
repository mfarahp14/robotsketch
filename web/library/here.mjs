// Puts some robots' own files beside the built page, for places where a page can't reach GitHub.
//   npm run build && npm run library && npm run library:here -- ur5 panda ...
// Each robot's licence text goes along with it, so only robots that have one can be copied.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "../dist/library"), list = JSON.parse(readFileSync(join(here, "../src/library.json"), "utf8"));
let files = 1, bytes = 0;
for (const id of process.argv.slice(2)) {
  const r = list.find((x) => x.id === id);
  if (!r?.terms) throw new Error(`${id} ${r ? "has no licence text to go with it" : "isn't in the library"}.`);
  const kept = join(here, ".cache/files", r.base.slice(8)), to = join(out, id);
  for (const [i, path] of [r.urdf, ...r.files].entries()) { mkdirSync(to, { recursive: true }); copyFileSync(join(kept, path), join(to, `${i}${extname(path)}`)); files++; } // as library.ts asks for them
  const terms = existsSync(join(kept, r.terms)) ? null : new Uint8Array(await (await fetch(r.base + r.terms)).arrayBuffer());
  writeFileSync(join(to, "LICENCE.txt"), terms ?? readFileSync(join(kept, r.terms)));
  files++;
  bytes += r.bytes;
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "here.json"), JSON.stringify(process.argv.slice(2)));
console.log(`${files} files, ${Math.round(bytes / 1e6)} MB`);
