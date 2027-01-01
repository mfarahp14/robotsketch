// Takes a small picture of every robot in src/library.json, for the app's list: src/library.webp, ten to a row.
//   npm run library:pictures     (after npm run library, which leaves the files in library/.cache)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url)), robots = JSON.parse(readFileSync(join(here, "../src/library.json"), "utf8"));
const W = 144, H = 108, AT_ONCE = 4; // twice the size they're shown at
const sheet = join(here, "../src/library.webp");
if (!existsSync(sheet)) writeFileSync(sheet, ""); // the app needs it to start
const vite = await createServer({ root: join(here, ".."), logLevel: "error", server: { port: 5199, hmr: false, watch: null } });
await vite.listen();
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const shots = new Map(), queue = robots.values();
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const path = join(here, ".cache/files", decodeURIComponent(route.request().url()).slice(8));
    return existsSync(path) ? route.fulfill({ path, headers: { "access-control-allow-origin": "*" } }) : route.abort();
  });
  await page.goto("http://localhost:5199/");
  for (const r of robots.length ? queue : []) {
    await page.click("#tab-robot");
    await page.click("#browse");
    await page.click(`#real-${r.id}`);
    await page.waitForFunction(() => document.querySelector("#browse") && !document.querySelector("#fetched"), null, { timeout: 60000 });
    await page.waitForTimeout(500); // pictures on its parts arrive last
    shots.set(r.id, (await page.evaluate(([w, h]) => window.portrait(w, h), [W * 3, H * 3])).split(",")[1]); // large, then shrunk smoothly
  }
  await page.close();
}));
const page = await browser.newPage();
const webp = await page.evaluate(async ({ shots, W, H }) => {
  const c = Object.assign(document.createElement("canvas"), { width: W * 10, height: H * Math.ceil(shots.length / 10) }), g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  for (const [i, shot] of shots.entries()) {
    const im = new Image(); im.src = `data:image/png;base64,${shot}`; await im.decode();
    const h = Math.min(im.height, (im.width * H) / W), w = (h * W) / H;
    g.drawImage(im, (im.width - w) / 2, (im.height - h) / 2, w, h, (i % 10) * W, Math.floor(i / 10) * H, W, H);
  }
  return c.toDataURL("image/webp", 0.8).split(",")[1];
}, { shots: robots.map((r) => shots.get(r.id)), W, H });
writeFileSync(sheet, Buffer.from(webp, "base64"));
await browser.close();
await vite.close();
console.log(`${shots.size} pictures, ${Math.round(webp.length * 0.75 / 1000)} kB`);
