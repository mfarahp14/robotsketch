// Draws a small picture of every robot in src/library.json, for the app's list: src/library.webp, ten to a row. And of the starting robots: src/presets.webp.
//   npm run library:pictures                 (after npm run library, which leaves the files in library/.cache)
//   npm run library:pictures -- starters     the starting robots only, which takes a few seconds
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url)), robots = JSON.parse(readFileSync(join(here, "../src/library.json"), "utf8"));
const AT_ONCE = 4, all = process.argv[2] !== "starters";
/** How big each picture is, and how thick its lines are beside the ones in the 3D view: bolder, as it's shown small. */
const LISTED = { name: "library", w: 320, h: 240, weight: 2.4 }, STARTING = { name: "presets", w: 240, h: 240, weight: 3.6 };
const fileOf = ({ name }) => join(here, `../src/${name}.webp`);
for (const sheet of [LISTED, STARTING]) if (!existsSync(fileOf(sheet))) writeFileSync(fileOf(sheet), ""); // the app needs them to start
const vite = await createServer({ root: join(here, ".."), logLevel: "error", server: { port: 5199, hmr: false, watch: null } });
await vite.listen();
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const shots = new Map(), queue = all ? robots.values() : [];
const take = async (page, { w, h, weight }, drawn = false) => (await page.evaluate((how) => window.portrait(...how), [w * 2, h * 2, weight, drawn])).split(",")[1]; // large, then shrunk smoothly
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const path = join(here, ".cache/files", decodeURIComponent(route.request().url()).slice(8));
    return existsSync(path) ? route.fulfill({ path, headers: { "access-control-allow-origin": "*" } }) : route.abort();
  });
  await page.goto("http://localhost:5199/");
  for (const r of queue) {
    await page.click("#tab-robot");
    await page.click("#browse");
    await page.click(`#real-${r.id}`);
    await page.waitForFunction(() => document.querySelector("#browse") && !document.querySelector("#fetched"), null, { timeout: 60000 });
    await page.waitForTimeout(500); // pictures on its parts arrive last
    shots.set(r.id, await take(page, LISTED));
  }
  await page.close();
}));
const page = await browser.newPage();
await page.goto("http://localhost:5199/");
const starters = [];
const LIVELY = { arm: 1.8, pan_tilt: 9.4, slide_gripper: 5.2, rover: 5.8 }; // seconds into its program, to catch it in the act
for (const id of await page.$$eval("[id^=preset-]", (all) => all.map((el) => el.id.slice(7)))) { // in the order the page shows them
  const t = LIVELY[id];
  if (t === undefined) throw new Error(`Say in LIVELY when to draw ${id}.`);
  await page.click(`#preset-${id}`);
  await page.evaluate((t) => { const time = document.querySelector("#time"); time.value = t; time.dispatchEvent(new Event("input")); }, t);
  await page.waitForTimeout(300);
  starters.push(await take(page, STARTING, true));
}
for (const [sheet, pictures] of [...(all ? [[LISTED, robots.map((r) => shots.get(r.id))]] : []), [STARTING, starters]]) {
  const webp = await page.evaluate(async ({ pictures, w, h }) => {
    const c = Object.assign(document.createElement("canvas"), { width: w * Math.min(10, pictures.length), height: h * Math.ceil(pictures.length / 10) }), g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    for (const [i, shot] of pictures.entries()) {
      const im = new Image(); im.src = `data:image/png;base64,${shot}`; await im.decode();
      g.drawImage(im, (i % 10) * w, Math.floor(i / 10) * h, w, h);
    }
    return c.toDataURL("image/webp", 0.72).split(",")[1];
  }, { pictures, ...sheet });
  writeFileSync(fileOf(sheet), Buffer.from(webp, "base64"));
  console.log(`${pictures.length} pictures, ${Math.round(webp.length * 0.75 / 1000)} kB`);
}
await browser.close();
await vite.close();
