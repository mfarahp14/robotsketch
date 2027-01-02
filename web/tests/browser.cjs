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

/** The app on a page of its own, and what every check uses. */
async function opened(browser, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, ...options }), errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  // Long enough for what's faded in, and then until the page has had time to draw, however busy the computer is.
  const settle = async () => { await page.waitForTimeout(150); await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); };
  await page.goto(url);
  await page.waitForSelector("#play[aria-disabled=false]");
  return {
    page, errors, settle, count: (s) => page.locator(s).count(),
    /** Whether the page says this, within a few seconds. */
    told: (text) => page.waitForFunction((text) => document.getElementById("notice").textContent.includes(text), text, { timeout: 5000 }).then(() => true, () => false),
    /** Until the panel has been left alone for a moment: files are read and robots opened by then. */
    quiet: () => page.evaluate(() => new Promise((done) => {
      let wait = setTimeout(done, 400);
      new MutationObserver(() => { clearTimeout(wait); wait = setTimeout(done, 400); }).observe(document.getElementById("panel"), { childList: true, subtree: true, characterData: true });
    })),
    tab: async (id) => { await page.click(`#tab-${id}`); await settle(); },
    hold: async (id, ms) => { const el = page.locator(id); await el.scrollIntoViewIfNeeded(); await el.hover(); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); await settle(); },
    download: async (id) => {
      const [d] = await Promise.all([page.waitForEvent("download"), page.click(id)]);
      return { name: d.suggestedFilename(), data: readFileSync(await d.path()) };
    },
  };
}

async function posing(browser) {
  const { page, errors, settle, told, count, tab, hold } = await opened(browser);

  // sizes
  await page.fill("#var-base", "0.2"); await page.press("#var-base", "Tab"); await settle();
  check("typing a size keeps the keyboard's place", (await page.evaluate(() => document.activeElement.id)) === "var-base-more");
  await page.fill("#var-base", "9"); await page.press("#var-base", "Enter"); await settle();
  check("a size out of range is refused", (await told("between")) && (await page.inputValue("#var-base")) === "0.2");
  await page.fill("#var-upper", "0.5"); await page.click("#next"); await settle();
  check("an edit and the click that ends it both land", (await count("#pose-name")) === 1);
  await tab("robot");
  check("the edit was kept", (await page.inputValue("#var-upper")) === "0.5");
  await hold("#var-fore-more", 1200);
  const dragged = await page.inputValue("#var-fore"); await page.click("#undo"); await settle();
  check("undo takes back everything done in one hold", Number(dragged) > 0.3 && (await page.inputValue("#var-fore")) === "0.25", dragged);

  await page.hover("#var-fore"); await settle();
  check("a size is written on the robot while it's being looked at", (await page.textContent("#marks")).includes("0.25 m"));
  await page.focus("#var-base"); await page.hover("#var-upper"); await page.mouse.move(900, 300); await settle();
  check("a size stays on the robot while its box is in use", (await page.textContent("#marks")).includes("0.2 m"), await page.textContent("#marks"));
  await page.evaluate(() => document.activeElement.blur());

  // A robot that grows taller stays in the picture: nothing but paper along the top edge.
  await hold("#var-fore-more", 2500); await page.mouse.move(900, 600); await settle();
  const clear = await page.locator("#clear").boundingBox();
  const strip = (await page.screenshot({ clip: { x: clear.x + clear.width * 0.3, y: 1, width: clear.width * 0.4, height: 4 } })).toString("base64");
  const drawn = await page.evaluate(async (data) => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const c = new OffscreenCanvas(image.width, image.height).getContext("2d"); c.drawImage(image, 0, 0);
    const paper = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number);
    return Math.max(...c.getImageData(0, 0, image.width, image.height).data.map((v, i) => (i % 4 < 3 ? Math.abs(v - paper[i % 4]) : 0)));
  }, strip);
  check("the top of a tall robot stays in view", drawn < 60, drawn);
  await page.click("#undo"); await settle();

  // poses
  await tab("poses");
  const box = await page.locator("#clear").boundingBox(), angles = () => page.locator(".dial input").evaluateAll((all) => all.map((x) => x.value).join());
  await page.click("#hand-0-more"); check("a tap moves a joint one degree", (await page.inputValue("#hand-0")) === "1", await page.inputValue("#hand-0"));
  await page.focus("#hand-0-less"); await page.keyboard.press("Enter"); check("the keyboard can tap too", (await page.inputValue("#hand-0")) === "0");
  await hold("#hand-1-more", 1000); const far = Number(await page.inputValue("#hand-1")); await page.waitForTimeout(300);
  check("holding keeps a joint moving until it's let go", far > 5 && Number(await page.inputValue("#hand-1")) === far, far);
  await page.fill("#hand-1", "999"); await page.press("#hand-1", "Enter"); check("an angle out of range is refused", (await told("goes from")) && Number(await page.inputValue("#hand-1")) === far);
  const before = await angles(); await hold("#part-down", 900); check("holding a direction moves the part", (await angles()) !== before, before);
  const still = await angles();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, { steps: 5 }); await page.mouse.up();
  check("dragging only turns the view", (await angles()) === still);
  // Tapping a part picks it.
  const part = () => page.inputValue("#part"), first = await part(), cursor = () => page.evaluate(() => document.querySelector("#view canvas").style.cursor); let other = first, hand = "";
  for (const dx of [0, -40, 40, -80, 80]) for (let dy = 240; dy >= -240 && other === first; dy -= 20) { // how far the view has turned depends on how busy the computer is
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy); await settle(); hand = await cursor();
    await page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy); await settle(); other = await part();
  }
  check("tapping a part chooses it", other !== first, other); check("and the pointer says so beforehand", hand === "pointer", hand);
  await page.hover("#hand-1"); await settle(); check("a joint's range is written on the robot", (await page.locator("#marks text").count()) === 2);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.locator("#hand-0").fill("30"); await page.fill("#pose-name", "wave hi"); await page.click("#pose-save"); await settle();
  await page.click("#pose-save"); await settle(); check("a pose without a name gets one", (await page.textContent("#pose-3")) === "pose 1" && (await page.getAttribute("#pose-name", "placeholder")) === "pose 2");
  await page.click("#undo"); await settle();
  check("a pose is saved", (await page.textContent("#pose-2")) === "wave hi");
  await page.reload(); await page.waitForSelector("#play[aria-disabled=false]"); await tab("poses");
  check("work survives a reload", (await count("#pose-2")) === 1);
  check("no errors while posing", !errors.length, errors);
}

async function programming(browser) {
  const { page, errors, settle, told, count, tab, download } = await opened(browser);
  const off = async (id) => (await page.getAttribute(id, "aria-disabled")) === "true";
  await page.keyboard.press("Space"); await page.waitForTimeout(400); check("the space bar plays", (await page.textContent("#play")) === "Pause"); await page.keyboard.press("Space"); await settle();
  await tab("program");
  await page.click("#play"); await page.waitForTimeout(700);
  check("playing marks the step", (await page.textContent("#play")) === "Pause" && (await count("#step-0.now")) === 1 && (await page.textContent("#doing")).startsWith("1. "));
  await page.click("#play"); await settle(); check("and pausing leaves it marked", (await count("#step-0.now")) === 1);
  await page.fill("#s2-end", "999"); await page.press("#s2-end", "Enter"); await settle();
  check("a bad step stops playing and is counted on its tab", (await off("#play")) && (await count("#tab-program .count")) === 1);
  await page.focus("#play"); await page.keyboard.press("Enter"); check("play says why it can't", await told("marked in red"));
  await tab("export"); check("a bad step stops the ROS export", await off("#export-ros"));
  await page.click("#undo"); await settle(); check("undo brings the export back", !(await off("#export-ros")));
  check("the project downloads", (await download("#export-ros")).name === "arm_robot.zip" && (await download("#export-urdf")).name === "arm.urdf");
  await tab("program"); await page.click("#step-x-1"); await settle();
  check("removing a step hands the keyboard to what's next to it", await page.evaluate(() => /^step-/.test(document.activeElement.id)), await page.evaluate(() => document.activeElement.id));
  await page.click("#step-x-2"); await settle();
  check("an empty program says so", (await count(".empty")) === 1);
  for (const id of ["move_joint", "scan", "pick_and_place"]) { await page.click(`#add-${id}`); await settle(); }
  await page.waitForTimeout(700);
  check("a step that's added comes into view", await page.evaluate(() => { const r = document.querySelector("#step-2").getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 100; }));
  check("no two controls share an id", await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return new Set(ids).size === ids.length; }));
  check("new steps are ready to play", !(await off("#play")) && (await count("#panel .step .bad")) === 0);

  // a step can be undone with the keyboard too
  const many = await count("#panel .step"); await page.locator("h1").click(); await page.keyboard.press("Control+z"); await settle(); check("Ctrl+Z undoes", (await count("#panel .step")) === many - 1);
  await page.keyboard.press("Control+y"); await settle(); check("and Ctrl+Y does it again", (await count("#panel .step")) === many);

  // wheels
  check("a bolted arm isn't offered driving", (await count("#add-drive")) === 0);
  const paper = () => page.evaluate(() => document.documentElement.style.getPropertyValue("--paper")), blue = await paper();
  await tab("robot"); await page.click("#preset-rover"); await settle(); check("another robot comes on paper of its own", (await paper()) !== blue && (await page.textContent("#name b")) === "Rover");
  await tab("program");
  check("a rover is, and starts with it", (await count("#add-drive")) === 1 && (await page.textContent("#step-0 h3")) === "1. Drive a shape");
  await page.click("#play"); await page.waitForTimeout(500); await page.click("#play");
  const rover = unzipSync((await tab("export"), await download("#export-ros")).data);
  check("its project drives the wheels", Buffer.from(rover["rover_robot_ws/src/rover_robot/config/controllers.yaml"]).includes("DiffDriveController"));
  await page.click("#play"); await page.waitForTimeout(500); check("the Python of the step being done lights up", (await page.textContent("#program .now")).includes("drive_shape(robot"));
  check("no errors while programming", !errors.length, errors);
}

async function learning(browser) {
  const { page, errors, settle, count, tab } = await opened(browser);
  await tab("program");
  for (const id of ["1", "2"]) { await page.click(`#step-x-${id}`); await settle(); }
  for (const id of ["move_joint", "scan", "pick_and_place"]) { await page.click(`#add-${id}`); await settle(); }
  const address = () => page.evaluate(() => location.hash), focused = () => page.evaluate(() => document.activeElement.id);
  const steps = await count("#panel .step");
  await page.click("#how-step-1"); await settle();
  check("a step opens the lesson about its snippet", (await page.textContent("#lesson")) === "Move a joint" && (await address()) === "#learn-move-joint" && (await focused()) === "lesson");
  check("undo waits until the lesson is closed", await page.isDisabled("#undo"));
  await page.click("#lesson-back"); await settle();
  check("closing it goes back to where it was opened", (await count("#lesson")) === 0 && (await focused()) === "how-step-1" && (await address()) === "");
  await page.click("#how-step-1"); await settle(); await page.goBack(); await settle(); check("the browser's Back button works too", (await count("#lesson")) === 0 && (await count("#step-1")) === 1 && (await address()) === "");
  await page.click("#how-sweep"); await settle(); check("before it's played, an example says what it is", (await page.textContent("#doing")) === "Example: Sweep a joint");
  await page.click("#watch-it"); await page.waitForTimeout(700);
  check("watching lights up the move and its line of Python", (await count("#moves .now")) === 1 && (await page.textContent("#source .now")).includes("robot.move_to({joint: start}"));
  check("and the play bar says the move", (await page.textContent("#moves .now")).startsWith(await page.textContent("#doing")), await page.textContent("#doing"));
  await page.fill("#try-times", "4"); await page.press("#try-times", "Enter"); await settle();
  check("a changed blank changes the Python and the moves", (await page.textContent("#call")).includes("times=4") && (await count("#moves li")) === 9);
  await page.fill("#try-end", "999"); await page.press("#try-end", "Enter"); await settle();
  check("a wrong one is explained and can't be added", (await count("#watch .bad")) === 1 && (await page.getAttribute("#lesson-add", "aria-disabled")) === "true" && (await page.getAttribute("#play", "aria-disabled")) === "true");
  await page.focus("#lesson-add"); await page.keyboard.press("Enter"); await settle(); check("not even by pressing it", (await count("#lesson")) === 1);
  await page.click("#show-0"); await settle();
  check("a task can be shown", (await page.textContent("#call")).includes("times=5") && (await page.textContent("#play")) === "Pause" && (await count(".see")) === 1);
  await page.click("#lesson-add"); await settle();
  check("the example can be added to the program", (await count("#lesson")) === 0 && (await count("#panel .step")) === steps + 1 && (await page.inputValue(`#step-${steps} input[id$=times]`)) === "5");
  await page.click("#undo"); await settle(); check("and undone like any step", (await count("#panel .step")) === steps);
  const seen = async () => (await page.locator("#view").screenshot()).toString("base64"), mine = await seen();
  await page.click("#panel details summary"); await page.click("#how-drive"); await settle();
  check("a robot without wheels is lent one", (await page.textContent("#borrowed")).includes("rover") && (await count("#lesson-add")) === 0 && (await seen()) !== mine);
  await page.click("#lesson-next"); await settle(); check("lessons lead on to the next", (await page.textContent("#lesson")) === "Turn" && (await address()) === "#learn-turn");
  await page.click("#tab-program"); await settle(); check("a tab closes the lesson and brings the robot back", (await count("#lesson")) === 0 && (await page.textContent("#doing")) === `${steps} steps` && (await address()) === "");
  await page.goto("about:blank"); await page.goto(`${url}#learn-scan`); await page.waitForSelector("#lesson"); check("a link leads straight to a lesson", (await page.textContent("#lesson")) === "Scan an area");
  await page.click("#lesson-back"); await settle(); check("whose Back button leads to the program", (await count("#add-sweep")) === 1);
  await page.click("#how-go_to_pose"); await settle();
  const all = [await page.textContent("#lesson")];
  while ((await page.textContent("#lesson-next")).startsWith("Next") && all.length < 30) { await page.click("#lesson-next"); await settle(); all.push(await page.textContent("#lesson")); }
  check("one after another, they're all there", all.length === (await count(".lessons a")) && new Set(all).size === all.length, all);
  await page.click("#lesson-next"); await settle(); check("and the last one leads back to the program", (await count("#lesson")) === 0 && (await count("#add-sweep")) === 1);
  await tab("robot"); await page.click("#preset-slide_gripper"); await tab("program"); await page.click("#add-pick_and_place"); await settle(); await tab("export");
  check("a gripper gets something to pick up in Gazebo", (await page.textContent("#to-pick-up")).includes("yellow block"));
  await tab("program"); await page.locator("[id$=-closed]").last().fill("0.032"); await page.keyboard.press("Enter"); await settle();
  check("the step says why when it can't", (await page.textContent("#panel")).includes("There's no block to pick up. "), await page.textContent("#panel"));
  check("no errors in the lessons", !errors.length, errors);
}

async function importing(browser) {
  const { page, errors, settle, quiet, told, count, tab, download } = await opened(browser);
  const add = async (path) => { await page.setInputFiles("#pick-folder", path); await quiet(); };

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
  await page.click(`#real-${two.id}`);
  check("a failed download says so and keeps the list", (await told("couldn't be downloaded")) && (await count("#find")) === 1);
  await page.fill("#find", ""); await page.click(`#real-${one.id}`); await quiet();
  check("one click opens a real robot, with credit to its maker", (await page.textContent("#panel")).includes(one.licence) && (await page.textContent("#panel h2")) === one.title);
  await page.reload(); await page.waitForSelector("#imported"); await quiet();
  check("its 3D files are fetched again after a reload", !(await page.textContent("#panel")).includes("couldn't be shown"));
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes("404"))); // the refusal above, which the browser logs by itself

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
    writeFileSync(join(dir, name), text); await page.setInputFiles("#pick-files", join(dir, name));
    check(`${name} is explained`, await told(says), await page.textContent("#notice"));
  }
  check("no errors while importing", !errors.length, errors);
}

async function onPhone(browser) {
  const phone = await browser.newPage({ viewport: { width: 375, height: 740 } });
  await phone.goto(url); await phone.waitForSelector("#play[aria-disabled=false]");
  const inSight = (id) => phone.evaluate((id) => { const r = document.querySelector(id).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 0; }, id);
  for (const id of ["robot", "poses", "program", "export"]) {
    await phone.click(`#tab-${id}`); await phone.waitForTimeout(100);
    const fit = await phone.evaluate(() => [document.documentElement.scrollWidth, document.querySelector("#panel h2").getBoundingClientRect().top - document.getElementById("tabs").getBoundingClientRect().bottom]);
    check(`${id} fits a phone and starts at its heading`, fit[0] <= 375 && fit[1] >= 0, fit);
  }
  await phone.evaluate(() => { location.hash = "learn-wait"; }); await phone.waitForSelector("#lesson");
  for (const to of await phone.$$eval(".lessons a", (all) => all.map((a) => a.hash))) {
    await phone.evaluate((to) => { location.hash = to; }, to); await phone.waitForTimeout(150);
    const wide = await phone.evaluate(() => [document.querySelector("#lesson").textContent, document.documentElement.scrollWidth, document.querySelector("#lesson-back").getBoundingClientRect().top - document.getElementById("tabs").getBoundingClientRect().bottom]);
    check(`the lesson at ${to} fits a phone and starts at its heading`, wide[1] <= 375 && wide[2] >= 0 && wide[2] < 60 && await inSight("#lesson"), wide);
  }
  await phone.click("#tab-poses"); await phone.waitForTimeout(100); await phone.click("#pose-save"); await phone.waitForTimeout(150);
  const note = await phone.evaluate(() => {
    const el = document.getElementById("notice"), r = el.getBoundingClientRect();
    el.style.pointerEvents = "auto"; // so it can be found like anything else
    return { onTop: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el, clear: r.bottom <= document.getElementById("transport").getBoundingClientRect().top };
  });
  check("messages on a phone are seen, clear of the controls", note.onTop && note.clear, JSON.stringify(note));
  await phone.evaluate(() => scrollTo(0, 400)); await phone.waitForTimeout(100);
  check("undo and play stay in reach on a phone", await inSight("#undo") && await inSight("#play") && await inSight("#tab-poses"));
  await phone.setViewportSize({ width: 320, height: 568 });
  for (const id of ["robot", "poses", "program", "export"]) { await phone.click(`#tab-${id}`); await phone.waitForTimeout(100); const w = await phone.evaluate(() => document.documentElement.scrollWidth); check(`${id} fits the smallest phone`, w <= 320, w); }
  await phone.setViewportSize({ width: 740, height: 375 });
  for (const id of ["robot", "poses", "program", "export"]) {
    await phone.click(`#tab-${id}`); await phone.waitForTimeout(100);
    const at = await phone.evaluate(() => { const [side, clear, play] = ["side", "clear", "play"].map((id) => document.getElementById(id).getBoundingClientRect()), { scrollWidth, scrollHeight } = document.documentElement; return { scrollWidth, scrollHeight, panel: side.right, robot: [clear.left, clear.width, clear.height], play: play.left }; });
    check(`${id} sits beside the robot with the phone on its side`, at.scrollWidth <= 740 && at.scrollHeight <= 375 && at.panel <= at.robot[0] && at.robot[1] > 330 && at.robot[2] > 250 && at.play > at.panel, at);
  }
}

/** Words on the page that are too faint for what's behind them (WCAG AA). Buttons that can't be pressed may be. */
function faint() {
  const c = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const light = () => { const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const paint = (colour, much = 1) => { c.globalAlpha = much; c.fillStyle = colour; c.fillRect(0, 0, 1, 1); };
  const out = new Set(), all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) {
    const text = all.currentNode.data.trim(), el = all.currentNode.parentElement;
    if (!text || !el.checkVisibility() || el.closest("script, style, :disabled, [aria-disabled=true], .unseen, option")) continue;
    const look = getComputedStyle(el), up = [], size = parseFloat(look.fontSize);
    for (let e = el; e; e = e.parentElement) up.push(getComputedStyle(e));
    for (const s of up.toReversed()) paint(s.backgroundColor);
    const behind = light(); paint(look.color, up.reduce((much, s) => much * s.opacity, 1)); const words = light();
    const ratio = (Math.max(behind, words) + 0.05) / (Math.min(behind, words) + 0.05);
    if (ratio < (size >= 24 || (size >= 18.6 && look.fontWeight >= 700) ? 3 : 4.5)) out.add(`${text.slice(0, 30)}: ${ratio.toFixed(2)}`);
  }
  return [...out];
}
/** The camera: putting one on, what it sees, and dragging the tag it looks for. */
async function seeing(browser) {
  const { page, tab, count, errors } = await opened(browser), settle = () => page.waitForTimeout(250);
  const spot = () => page.$$eval(".tag input", (all) => all.map((e) => Number(e.value))), seen = () => page.$eval("#sees", (e) => (e.hidden ? "" : e.textContent));
  await tab("program"); check("an arm without a camera can't look for the tag, and is told what to do", (await count("#add-find_tag")) === 0 && (await page.textContent("#panel")).includes("put one on it on the Robot tab"));
  await tab("robot"); await page.focus("#camera"); await page.selectOption("#camera", "hand"); await settle(); check("putting one on shows what it sees", (await seen()) === "What its camera sees" && (await count("#camera-way")) === 1, await seen());
  await tab("program"); await settle(); check("but only while choosing it", (await seen()) === "", await seen());
  await page.click("#add-find_tag"); await settle(); check("then it can look", (await seen()) !== "" && (await count("#lost")) === 0, await seen());
  await page.evaluate(() => { const t = document.querySelector("#time"); t.value = t.max; t.dispatchEvent(new Event("input")); }); await settle(); check("and ends up seeing the tag", (await seen()) === "It sees the tag", await seen());
  await tab("robot"); await page.click("#preset-pan_tilt"); await tab("program"); await page.click("#add-find_tag"); await page.waitForTimeout(900);
  const was = await spot(), view = await page.locator("#view").boundingBox(); let hit = null;
  for (let y = view.y + 90; y < view.y + view.height - 120 && !hit; y += 14) for (let x = view.x + 460; x < view.x + view.width - 20 && !hit; x += 14) { await page.mouse.move(x, y); if (await count("canvas.movable")) hit = [x, y]; }
  check("the tag can be taken hold of in the drawing", !!hit);
  if (hit) { await page.mouse.move(hit[0] + 8, hit[1] + 12); await page.mouse.down(); await page.mouse.move(hit[0] - 60, hit[1] + 40, { steps: 5 }); await page.mouse.up(); await settle(); }
  const now = await spot(); check("and dragged along the floor", now[0] !== was[0] && now[1] !== was[1] && now[2] === was[2], [was, now]);
  await page.click("#undo"); await settle(); check("which can be undone", JSON.stringify(await spot()) === JSON.stringify(was), await spot());
  await page.fill(".tag input >> nth=0", "5"); await page.keyboard.press("Enter"); await settle(); check("too far away, the step says it isn't found", (await count("#lost")) === 1);
  const [sheet] = await Promise.all([page.waitForEvent("download"), page.click("[id$=-tag-print]")]); check("there's a tag to print", sheet.suggestedFilename() === "tag.pdf" && readFileSync(await sheet.path(), "utf8").startsWith("%PDF"), sheet.suggestedFilename());
  check("no errors while seeing", !errors.length, errors);
}
/** For people who asked their computer for less movement: nothing slides or fades, and everything is there at once. And for everyone: every word can be read on every paper. */
async function plainly(browser) {
  const { page, tab, errors } = await opened(browser, { reducedMotion: "reduce" });
  await tab("poses"); const moving = await page.evaluate(() => document.getAnimations().length); check("nothing moves by itself for those who don't want it", moving === 0, moving);
  const papers = readFileSync(join(__dirname, "../src/paper.ts"), "utf8").match(/PAPERS = \{.*?\}/)[0].match(/#\w{6}/g), pages = { ...Object.fromEntries(["robot", "poses", "program", "export"].map((id) => [id, () => tab(id)])), lesson: () => page.evaluate(() => { location.hash = "learn-sweep"; }).then(() => page.click("#watch-it")) };
  check("there are six papers", papers.length === 6, papers);
  for (const [name, go] of Object.entries(pages)) {
    await go(); await page.waitForTimeout(400);
    const bad = [];
    for (const paper of papers) bad.push(...(await page.evaluate((to) => document.documentElement.style.setProperty("--paper", to), paper), await page.evaluate(faint)).map((x) => `${paper} ${x}`));
    check(`every word on the ${name} page can be read on any paper`, !bad.length, bad);
  }
  check("no errors while reading", !errors.length, errors);
}

async function main() {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  await Promise.all([posing(browser), programming(browser).then(() => plainly(browser)), learning(browser), seeing(browser), importing(browser).then(() => onPhone(browser))]);
  await browser.close();
}
main().catch((e) => { console.error(e); failed++; }).finally(() => { rmSync(dir, { recursive: true }); process.exit(failed ? 1 : 0); });
