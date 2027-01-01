// Clicks through the built app in a real browser: npm run build && npm run test:browser
// Needs Playwright with Chromium. vitest covers the logic; this covers the panel and what it's wired to.
const { chromium } = require("playwright");
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { unzipSync } = require("fflate");

const url = "file://" + join(__dirname, "../dist/index.html");
const dir = mkdtempSync(join(tmpdir(), "robotsketch-"));
let failed = 0;
const check = (name, good, got = "") => { if (!good) failed++; console.log(good ? "ok  " : "FAIL", name, good ? "" : got); };

/** A cube of this size as an STL file. */
function cube(size) {
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  const faces = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]), out = Buffer.alloc(84 + faces.length * 50);
  out.writeUInt32LE(faces.length, 80);
  faces.forEach((f, i) => f.forEach((v, k) => [v & 1, (v >> 1) & 1, (v >> 2) & 1].forEach((n, m) => out.writeFloatLE(n * size, 96 + i * 50 + k * 12 + m * 4))));
  return out;
}
function folder(name, { size = 0.1, limits = 'lower="-1" upper="1"', effort = 5, alsoHas } = {}) {
  const link = (n) => `<link name="${n}"><inertial><mass value="1"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.01" iyz="0" izz="0.01"/></inertial>
    <visual><geometry><mesh filename="package://p/meshes/part.stl"/></geometry></visual><collision><geometry><box size=".1 .1 .1"/></geometry></collision></link>`;
  const urdf = (n) => `<robot name="${n}">${link("base")}${link("arm")}<joint name="j" type="revolute"><parent link="base"/><child link="arm"/>
    <axis xyz="0 0 1"/><limit ${limits} effort="${effort}" velocity="1"/></joint></robot>`;
  mkdirSync(join(dir, name, "meshes"), { recursive: true });
  for (const n of [name, alsoHas].filter(Boolean)) writeFileSync(join(dir, name, `${n}.urdf`), urdf(n));
  writeFileSync(join(dir, name, "meshes/part.stl"), cube(size));
  return join(dir, name);
}

async function main() {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const settle = () => page.waitForTimeout(150), notice = () => page.textContent("#notice"), count = (s) => page.locator(s).count();
  const tab = async (id) => { await page.click(`#tab-${id}`); await settle(); };
  const add = async (path) => { await page.setInputFiles("#pick-folder", path); await page.waitForTimeout(400); };
  const download = async (id) => {
    const [d] = await Promise.all([page.waitForEvent("download"), page.click(id)]);
    return { name: d.suggestedFilename(), data: readFileSync(await d.path()) };
  };
  await page.goto(url);
  await page.waitForSelector("#play:enabled");

  // sizes
  await page.fill("#var-base", "0.2"); await page.press("#var-base", "Tab"); await settle();
  check("typing a size keeps the keyboard's place", (await page.evaluate(() => document.activeElement.id)) === "var-base-more");
  await page.fill("#var-base", "9"); await page.press("#var-base", "Enter"); await settle();
  check("a size out of range is refused", (await notice()).includes("between") && (await page.inputValue("#var-base")) === "0.2");
  await page.fill("#var-upper", "0.5"); await page.click("#next"); await settle();
  check("an edit and the click that ends it both land", (await count("#pose-name")) === 1);
  await tab("robot");
  check("the edit was kept", (await page.inputValue("#var-upper")) === "0.5");
  const hold = async (id, ms) => { const el = page.locator(id); await el.scrollIntoViewIfNeeded(); await el.hover(); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); await settle(); };
  await hold("#var-fore-more", 1200);
  const dragged = await page.inputValue("#var-fore"); await page.click("#undo"); await settle();
  check("undo takes back everything done in one hold", Number(dragged) > 0.3 && (await page.inputValue("#var-fore")) === "0.25", dragged);

  // A robot that grows taller stays in the picture: nothing but background along the top edge.
  await hold("#var-fore-more", 2500);
  const view = await page.locator("#view").boundingBox();
  const strip = (await page.screenshot({ clip: { x: view.x + view.width / 3, y: view.y + 1, width: view.width / 3, height: 4 } })).toString("base64");
  const bright = await page.evaluate(async (data) => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const c = new OffscreenCanvas(image.width, image.height).getContext("2d"); c.drawImage(image, 0, 0);
    return Math.max(...c.getImageData(0, 0, image.width, image.height).data.filter((_, i) => i % 4 < 3));
  }, strip);
  check("the top of a tall robot stays in view", bright < 130, bright);
  await page.click("#undo"); await settle();

  // poses
  await tab("poses");
  const box = await page.locator("#view canvas").boundingBox(), angles = () => page.locator(".dial input").evaluateAll((all) => all.map((x) => x.value).join());
  await page.click("#hand-0-more"); check("a tap moves a joint one degree", (await page.inputValue("#hand-0")) === "1", await page.inputValue("#hand-0"));
  await page.focus("#hand-0-less"); await page.keyboard.press("Enter"); check("the keyboard can tap too", (await page.inputValue("#hand-0")) === "0");
  await hold("#hand-1-more", 1000); const far = Number(await page.inputValue("#hand-1")); await page.waitForTimeout(300);
  check("holding keeps a joint moving until it's let go", far > 5 && Number(await page.inputValue("#hand-1")) === far, far);
  await page.fill("#hand-1", "999"); await page.press("#hand-1", "Enter"); check("an angle out of range is refused", (await notice()).includes("goes from") && Number(await page.inputValue("#hand-1")) === far);
  const before = await angles(); await hold("#part-down", 900); check("holding a direction moves the part", (await angles()) !== before, before);
  const still = await angles();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, { steps: 5 }); await page.mouse.up();
  check("dragging only turns the view", (await angles()) === still);
  // Tapping a part picks it.
  const part = () => page.inputValue("#part"), first = await part(); let other = first;
  for (let dy = 200; dy >= -200 && other === first; dy -= 20) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + dy); other = await part(); }
  check("tapping a part chooses it", other !== first, other);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.locator("#hand-0").fill("30"); await page.fill("#pose-name", "wave hi"); await page.click("#pose-save"); await settle();
  await page.click("#pose-save"); await settle(); check("a pose without a name gets one", (await page.textContent("#pose-3")) === "pose 1" && (await page.getAttribute("#pose-name", "placeholder")) === "pose 2");
  await page.click("#undo"); await settle();
  check("a pose is saved", (await page.textContent("#pose-2")) === "wave hi");
  await page.reload(); await page.waitForSelector("#play:enabled"); await tab("poses");
  check("work survives a reload", (await count("#pose-2")) === 1);

  // program
  await tab("program");
  await page.click("#play"); await page.waitForTimeout(700);
  check("playing marks the step", (await page.textContent("#play")) === "Pause" && (await count("#step-0.now")) === 1 && (await page.textContent("#doing")).startsWith("1. "));
  await page.click("#play");
  await page.fill("#s2-end", "999"); await page.press("#s2-end", "Enter"); await settle();
  check("a bad step stops playing and is counted on its tab", (await page.isDisabled("#play")) && (await count("#tab-program .count")) === 1);
  await tab("export"); check("a bad step stops the ROS export", await page.isDisabled("#export-ros"));
  await page.click("#undo"); await settle(); check("undo brings the export back", await page.isEnabled("#export-ros"));
  check("the project downloads", (await download("#export-ros")).name === "arm_robot.zip" && (await download("#export-urdf")).name === "arm.urdf");
  await tab("program"); await page.click("#step-x-1"); await settle(); await page.click("#step-x-2"); await settle();
  check("an empty program says so", (await count(".empty")) === 1);
  for (const id of ["move_joint", "scan", "pick_and_place"]) { await page.click(`#add-${id}`); await settle(); }
  await page.waitForTimeout(700);
  check("a step that's added comes into view", await page.evaluate(() => { const r = document.querySelector("#step-2").getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 100; }));
  check("no two controls share an id", await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return new Set(ids).size === ids.length; }));
  check("new steps are ready to play", await page.isEnabled("#play") && (await count("#panel .step .bad")) === 0);

  // wheels
  check("a bolted arm isn't offered driving", (await count("#add-drive")) === 0);
  await tab("robot"); await page.click("#preset-rover"); await settle(); await tab("program");
  check("a rover is, and starts with it", (await count("#add-drive")) === 1 && (await page.textContent("#step-0 h3")) === "1. Drive a shape");
  await page.click("#play"); await page.waitForTimeout(500); await page.click("#play");
  const rover = unzipSync((await tab("export"), await download("#export-ros")).data);
  check("its project drives the wheels", Buffer.from(rover["rover_robot_ws/src/rover_robot/config/controllers.yaml"]).includes("DiffDriveController"));

  // real robots, without touching the web: one is answered from here, and the next is refused
  const list = JSON.parse(readFileSync(join(__dirname, "../src/library.json"), "utf8")), [one, two] = list.filter((r) => r.kind === "arm" && r.files.some((f) => /stl$/i.test(f)));
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const path = decodeURIComponent(route.request().url());
    if (!path.startsWith(one.base)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ headers: { "access-control-allow-origin": "*" }, body: path.endsWith(one.urdf) ? readFileSync(join(folder("real"), "real.urdf"), "utf8").replaceAll("meshes/part.stl", one.files.find((f) => /stl$/i.test(f))) : cube(0.1) });
  });
  await tab("robot"); await page.click("#browse"); await settle();
  check("every real robot is listed", (await count(".real")) === list.length);
  await page.fill("#find", two.title); check("and can be searched for", (await page.locator(".real:visible").count()) < 10 && await page.isVisible(`#real-${two.id}`));
  await page.click(`#real-${two.id}`); await page.waitForTimeout(400);
  check("a failed download says so and keeps the list", (await notice()).includes("couldn't be downloaded") && (await count("#find")) === 1, await notice());
  await page.fill("#find", ""); await page.click(`#real-${one.id}`); await page.waitForTimeout(400);
  check("one click opens a real robot, with credit to its maker", (await page.textContent("#panel")).includes(one.licence) && (await page.textContent("#panel h2")) === one.title);
  await page.reload(); await page.waitForTimeout(600);
  check("its 3D files are fetched again after a reload", !(await page.textContent("#panel")).includes("couldn't be shown"));
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes("404"))); // the refusal above, which the browser logs by itself

  // importing
  await add(folder("two", { alsoHas: "other" }));
  check("a folder with two robots asks which, from any tab", (await count("#urdf-1")) === 1);
  await add(folder("aaa", { size: 0.1 })); await add(folder("bbb", { size: 0.2 })); await page.click("#undo"); await settle(); await tab("export");
  const files = unzipSync((await download("#export-ros")).data), mesh = Object.entries(files).find(([p]) => p.endsWith(".stl"))[1];
  check("undoing an import brings back its own 3D files", cube(0.1).equals(Buffer.from(mesh)));
  await tab("poses"); await page.fill("#pose-name", "mine"); await page.click("#pose-save"); await settle(); await page.reload(); await settle();
  check("3D files lost in a reload are asked for", (await count("#tab-robot .count")) === 1);
  await add(join(dir, "aaa")); await tab("poses");
  check("adding them back keeps the work", (await page.getByText("mine").count()) === 1);
  await add(folder("weak", { effort: 0 })); await page.click("#fix-effort"); await settle();
  check("the check-up fixes a robot", (await count("#finding-effort")) === 0);
  await page.click("#undo"); await settle(); check("and undo brings the problem back", (await count("#finding-effort")) === 1);
  for (const [name, text, says] of [["x.xacro", "<a/>", "Xacro"], ["x.urdf", "<robot", "valid XML"]]) {
    writeFileSync(join(dir, name), text); await page.setInputFiles("#pick-files", join(dir, name)); await settle();
    check(`${name} is explained`, (await notice()).includes(says), await notice());
  }
  check("no errors on the page", !errors.length, errors);

  const phone = await browser.newPage({ viewport: { width: 375, height: 740 } });
  await phone.goto(url); await phone.waitForSelector("#play:enabled");
  for (const id of ["robot", "poses", "program", "export"]) {
    await phone.click(`#tab-${id}`); await phone.waitForTimeout(100);
    const fit = await phone.evaluate(() => [document.documentElement.scrollWidth, document.querySelector("#panel h2").getBoundingClientRect().top - document.getElementById("tabs").getBoundingClientRect().bottom]);
    check(`${id} fits a phone and starts at its heading`, fit[0] <= 375 && fit[1] >= 0, fit);
  }
  await phone.click("#tab-poses"); await phone.waitForTimeout(100); await phone.click("#pose-save"); await phone.waitForTimeout(150);
  const note = await phone.evaluate(() => {
    const el = document.getElementById("notice"), r = el.getBoundingClientRect();
    el.style.pointerEvents = "auto"; // so it can be found like anything else
    return { onTop: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el, clear: r.bottom <= document.getElementById("transport").getBoundingClientRect().top };
  });
  check("messages on a phone are seen, clear of the controls", note.onTop && note.clear, JSON.stringify(note));
  await browser.close();
}
main().catch((e) => { console.error(e); failed++; }).finally(() => { rmSync(dir, { recursive: true }); process.exit(failed ? 1 : 0); });
