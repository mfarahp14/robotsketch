// The second tab: moving the robot by hand, a part or a joint at a time, and saving where it is as poses.
import { Vector3 } from "three";
import { $, attempt, h, holdButton, iconButton, notify, picker, stepper, whileUsed } from "../dom";
import { type IconName, icon } from "../icons";
import { type Mark, rangeMark } from "../marks";
import { along, movers } from "../reach";
import { type DrivenJoint, type Positions, type Vec3, fromShown, placesOf, tidyShown, unitOf } from "../robot";
import { shownLimits } from "../snippets";
import { middleOf, spaceOf } from "../stance";
import { type Stick, sticks } from "../stick";
import type { App } from "./app";

const WAYS: [id: string, label: string, to: Vec3, arrow: IconName][] = [["forward", "Forward", [1, 0, 0], "up"], ["left", "Left", [0, 1, 0], "left"], ["right", "Right", [0, -1, 0], "right"], ["back", "Back", [-1, 0, 0], "down"], ["up", "Up", [0, 0, 1], "up"], ["down", "Down", [0, 0, -1], "down"]];

/** A drawing made of shapes, as an element. Lines keep their width at any size. */
function svg(className: string, box: string, inside: string): SVGElement {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="${className}" viewBox="${box}" aria-hidden="true">${inside}</svg>`;
  return t.content.firstElementChild as SVGElement;
}
const WIDE = 96, HIGH = 72; // of a drawn pose
const dots = (at: [number, number][], rest: string) => at.map(([x, y]) => `<circle cx="${x}" cy="${y}" ${rest}/>`).join("");
const drawn = ({ lines, joints, pens }: Stick) => svg("stick", `-10 -10 ${WIDE + 20} ${HIGH + 20}`, `<path d="${lines}"/>${dots(joints, `r="3"`)}${dots(pens, `r="4.2" class="pen"`)}`);

/** How far through its range a joint is, as a dial with a needle, or a bar with a mark for one that slides. */
function gauge(j: DrivenJoint): { view: SVGElement; show(v: number): void } {
  const { lower, upper } = j.limit, turns = j.type !== "prismatic", at = (a: number) => `${(16 - 12 * Math.sin(a)).toFixed(2)} ${(16 - 12 * Math.cos(a)).toFixed(2)}`; // zero is up, and more is to the left
  const range = turns ? (upper - lower >= Math.PI * 2 ? `<circle cx="16" cy="16" r="12"/>` : `<path d="M${at(upper)}A12 12 0 ${upper - lower > Math.PI ? 1 : 0} 1 ${at(lower)}"/>`) : `<path d="M16 4V28"/>`;
  const view = svg("gauge", "0 0 32 32", range + (turns ? `<path class="needle" d="M16 16V5"/>` : `<path class="needle" d="M11 28h10"/>`)), needle = view.querySelector<SVGElement>(".needle")!;
  return { view, show(v) { needle.setAttribute("transform", turns ? `rotate(${(-v * 180) / Math.PI} 16 16)` : `translate(0 ${(-24 * (v - lower)) / (upper - lower)})`); } };
}

export function posesTab(app: App) {
  const { session, player, change, render } = app;

  /** Lights up a part while its control is in use, so its name means something, and writes this beside it. */
  function pointOut(control: HTMLElement, link: string, mark: () => Mark | null = () => null): void {
    const show = (links: string[], m: Mark | null) => { app.viewer?.highlight(links); app.viewer?.mark(m); };
    whileUsed(control, () => show([link], mark()), () => show([], null));
  }

  /** Where a joint is, to a tenth of a degree or a millimetre: as much as fits its box. */
  const angleNow = (j: DrivenJoint) => Number(tidyShown(j, player.positions[j.name]).toFixed(placesOf(j))) || 0;

  /** The part being moved on the poses tab, and the place on it that was tapped. */
  let grip: { link: string; point: Vec3 } | null = null;
  let gauges: ReturnType<typeof gauge>[] = []; // one for each joint on the page

  /** Buttons that move one part, working out the joints for it. */
  function partSection() {
    const { robot, measures } = session, can = robot.links.filter((l) => movers(robot, l.name).length && (l.shapes.length || l.collisions.length)).map((l) => l.name);
    if (!can.length) return null;
    if (!grip || !can.includes(grip.link)) {
      const link = can.reduce((a, b) => (movers(robot, b).length > movers(robot, a).length ? b : a)); // most often the hand
      grip = { link, point: middleOf(robot, measures, link) };
    }
    const size = spaceOf(robot, measures)?.getSize(new Vector3()).length() || 1, tap = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05].findLast((x) => x <= size / 50) ?? 0.001;
    const { link: held, point } = grip;
    const way = ([id, label, to, arrow]: (typeof WAYS)[number]) => {
      let move = along(robot, held, point, to), told = false;
      const go = (far: number) => {
        const { positions, stuck } = move(player.positions, far);
        player.hold(positions);
        if (stuck && !told) { told = true; notify(`That's as far as it goes ${label.toLowerCase()} from here.`); }
        app.moved();
      };
      return holdButton(`part-${id}`, `Move ${held} ${label.toLowerCase()}`, { step: () => { move = along(robot, held, point, to); told = false; go(tap); }, glide: (s) => go(s * size * 0.2) }, { style: `grid-area:${id}` }, icon(arrow), label);
    };
    const block = h("section", {}, h("h3", {}, "Move a part"),
      h("label", { className: "field" }, app.viewer ? "Tap a part of the robot, or choose one" : "Part", picker("part", can, held, (link) => { grip = { link, point: middleOf(robot, measures, link) }; render(); })),
      h("div", { className: "ways" }, ...WAYS.map(way)),
      h("p", { className: "soft" }, `Hold a button to keep moving. One tap is ${tap >= 0.01 ? `${tap * 100} cm` : `${tap * 1000} mm`}. Forward and left are the robot's own.`));
    pointOut(block, held);
    return block;
  }

  function jointSection() {
    const { robot, measures } = session, size = spaceOf(robot, measures)?.getSize(new Vector3()).length() || 1;
    gauges = session.ctx.joints.map(gauge);
    return h("section", {}, h("h3", {}, "Move one joint"), h("div", { className: "dials" }, ...session.ctx.joints.map((j, i) => {
      const range = shownLimits(j), live = (v: number) => { player.hold({ [j.name]: fromShown(j, v) }); app.moved(); };
      const set = (v: number) => {
        if (!(v >= range.min && v <= range.max)) { app.moved(); throw new Error(`${j.name} goes from ${range.min} to ${range.max} ${unitOf(j)}.`); }
        live(v);
      };
      gauges[i].show(player.positions[j.name]);
      const row = h("div", { className: "dial measured" }, gauges[i].view, h("span", {}, j.name),
        stepper(`hand-${i}`, `${j.name} in ${j.type === "prismatic" ? "metres" : "degrees"}`, angleNow(j), range, j.type === "prismatic" ? 0.005 : 1, { live, set }),
        h("span", { className: "unit" }, unitOf(j)));
      pointOut(row, j.child, () => rangeMark(j, size * 0.22, middleOf(robot, measures, j.child)));
      return row;
    })));
  }

  const positionsOf = (pose: Record<string, number>): Positions => Object.fromEntries(session.ctx.joints.map((j) => [j.name, fromShown(j, pose[j.name] ?? 0)]));
  function savedSection() {
    const { robot, measures, doc } = session, saved = Object.entries(doc.poses), pictures = sticks(robot, measures, saved.map(([, pose]) => positionsOf(pose)), WIDE, HIGH);
    let free = "";
    for (let n = 1; !free; n++) if (!Object.hasOwn(doc.poses, `pose ${n}`)) free = `pose ${n}`;
    return h("section", {}, h("h2", {}, "Poses"), h("p", { className: "soft" }, "Move the robot how you want it, then save the pose to use in your program."),
      h("div", { className: "drawings" }, ...saved.map(([name, pose], i) => h("span", { className: "drawing" },
        h("button", { type: "button", id: `pose-${i}`, title: "Show this pose", onclick: () => { player.hold(positionsOf(pose)); app.moved(); render(); } }, drawn(pictures[i]), h("span", {}, name)),
        iconButton(`pose-x-${i}`, "close", `Delete pose ${name}`, () => change((d) => { delete d.poses[name]; }), { className: "quiet" })))),
      h("form", {
        className: "row save", onsubmit: (e: Event) => {
          e.preventDefault();
          attempt(() => {
            const name = $<HTMLInputElement>("pose-name").value.trim() || free, replaced = Object.hasOwn(doc.poses, name);
            change((d) => { d.poses = { ...d.poses, [name]: Object.fromEntries(session.ctx.joints.map((j) => [j.name, tidyShown(j, player.positions[j.name])])) }; });
            $<HTMLInputElement>("pose-name").value = "";
            notify(replaced ? `Updated "${name}".` : `Saved "${name}".`);
          });
        },
      }, h("input", { id: "pose-name", type: "text", placeholder: free, "aria-label": "Pose name", maxlength: 40 }), h("button", { type: "submit", id: "pose-save", className: "main" }, "Save pose")));
  }

  return {
    draw: () => (session.ctx.joints.length ? [savedSection(), partSection(), jointSection()]
      : [h("section", {}, h("h2", {}, "Poses"), h("p", {}, "This robot has no joints with limits, so there is nothing to pose."))]),
    /** Shows where the joints are now, without drawing the tab again. */
    moved() {
      session.ctx.joints.forEach((j, i) => {
        const box = $<HTMLInputElement>(`hand-${i}`);
        if (!box) return;
        box.value = String(angleNow(j));
        gauges[i].show(player.positions[j.name]);
      });
    },
    /** Lights up the part under the mouse if it can be taken hold of. */
    hovered(link: string | null): boolean {
      const can = link !== null && movers(session.robot, link).length > 0;
      app.viewer?.highlight(can ? [link!] : []);
      return can;
    },
    /** Takes hold of a part that was tapped on the robot. */
    tapped(link: string, point: Vec3) {
      if (!movers(session.robot, link).length) return notify(`${link} can't move: no joint carries it.`);
      grip = { link, point };
      render();
      app.viewer?.highlight([link]);
    },
  };
}
