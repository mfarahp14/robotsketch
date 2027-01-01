// The second tab: moving the robot by hand, a part or a joint at a time, and saving where it is as poses.
import { Vector3 } from "three";
import { $, attempt, button, h, holdButton, iconButton, notify, picker, stepper } from "../dom";
import { along, movers } from "../reach";
import { type DrivenJoint, type Vec3, fromShown, tidyShown, unitOf } from "../robot";
import { shownLimits } from "../snippets";
import { middleOf, spaceOf } from "../stance";
import type { App } from "./app";

const WAYS: [string, string, Vec3][] = [["forward", "Forward", [1, 0, 0]], ["up", "Up", [0, 0, 1]], ["left", "Left", [0, 1, 0]], ["back", "Back", [-1, 0, 0]], ["down", "Down", [0, 0, -1]], ["right", "Right", [0, -1, 0]]];

export function posesTab(app: App) {
  const { session, player, change, render } = app;

  /** Lights up what a joint moves while its control is in use, so its name means something. */
  function pointOut(control: HTMLElement, link: string): void {
    for (const on of ["pointerenter", "focusin"]) control.addEventListener(on, () => app.viewer?.highlight([link]));
    for (const off of ["pointerleave", "focusout"]) control.addEventListener(off, () => app.viewer?.highlight([]));
  }

  /** Where a joint is, to a tenth of a degree or a millimetre: as much as fits its box. */
  const angleNow = (j: DrivenJoint) => { const k = j.type === "prismatic" ? 1000 : 10; return Math.round(tidyShown(j, player.positions[j.name]) * k) / k || 0; };

  /** The part being moved on the poses tab, and the place on it that was tapped. */
  let grip: { link: string; point: Vec3 } | null = null;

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
    const way = ([id, label, to]: (typeof WAYS)[number]) => {
      let move = along(robot, held, point, to), told = false;
      const go = (far: number) => {
        const { positions, stuck } = move(player.positions, far);
        player.hold(positions);
        if (stuck && !told) { told = true; notify(`That's as far as it goes ${label.toLowerCase()} from here.`); }
        app.moved();
      };
      return holdButton(`part-${id}`, `Move ${held} ${label.toLowerCase()}`, { step: () => { move = along(robot, held, point, to); told = false; go(tap); }, glide: (s) => go(s * size * 0.2) }, {}, label);
    };
    const block = h("div", { className: "stack" }, h("h3", {}, "Move a part"),
      h("label", { className: "field" }, app.viewer ? "Tap a part of the robot, or choose one" : "Part", picker("part", can, held, (link) => { grip = { link, point: middleOf(robot, measures, link) }; render(); })),
      h("div", { className: "ways" }, ...WAYS.map(way)),
      h("p", { className: "soft" }, `Hold a button to keep moving. One tap is ${tap >= 0.01 ? `${tap * 100} cm` : `${tap * 1000} mm`}. Forward and left are the robot's own.`));
    pointOut(block, held);
    return block;
  }

  function posesSection() {
    if (!session.ctx.joints.length) return h("section", {}, h("h2", {}, "Poses"), h("p", {}, "This robot has no joints with limits, so there is nothing to pose."));
    let free = "";
    for (let n = 1; !free; n++) if (!Object.hasOwn(session.doc.poses, `pose ${n}`)) free = `pose ${n}`;
    const shown = () => Object.fromEntries(session.ctx.joints.map((j) => [j.name, tidyShown(j, player.positions[j.name])]));
    return h("section", {}, h("h2", {}, "Poses"), h("p", { className: "soft" }, "Move the robot how you want it, then save the pose to use in your program."),
      h("div", { className: "stack" },
        partSection(),
        h("h3", { className: "gap" }, "Move one joint"),
        ...session.ctx.joints.map((j, i) => {
          const range = shownLimits(j), live = (v: number) => { player.hold({ [j.name]: fromShown(j, v) }); app.moved(); };
          const set = (v: number) => {
            if (!(v >= range.min && v <= range.max)) { app.moved(); throw new Error(`${j.name} goes from ${range.min} to ${range.max} ${unitOf(j)}.`); }
            live(v);
          };
          const row = h("div", { className: "dial" }, h("span", {}, j.name),
            stepper(`hand-${i}`, `${j.name} in ${j.type === "prismatic" ? "metres" : "degrees"}`, angleNow(j), range, j.type === "prismatic" ? 0.005 : 1, { live, set }),
            h("span", { className: "unit" }, unitOf(j)));
          pointOut(row, j.child);
          return row;
        }),
        h("form", {
          className: "row", onsubmit: (e: Event) => {
            e.preventDefault();
            attempt(() => {
              const name = $<HTMLInputElement>("pose-name").value.trim() || free;
              const replaced = Object.hasOwn(session.doc.poses, name);
              change((d) => { d.poses = { ...d.poses, [name]: shown() }; });
              $<HTMLInputElement>("pose-name").value = "";
              notify(replaced ? `Updated "${name}".` : `Saved "${name}".`);
            });
          },
        }, h("input", { id: "pose-name", type: "text", placeholder: free, "aria-label": "Pose name", maxlength: 40, style: "flex:1;width:auto" }),
          h("button", { type: "submit", id: "pose-save" }, "Save pose")),
        h("div", { className: "row" }, ...Object.entries(session.doc.poses).map(([name, pose], i) => h("span", { className: "chip" },
          button(`pose-${i}`, name, () => {
            player.hold(Object.fromEntries(session.ctx.joints.map((j) => [j.name, fromShown(j, pose[j.name] ?? 0)])));
            app.moved();
            render();
          }, { title: "Show this pose" }),
          iconButton(`pose-x-${i}`, "close", `Delete pose ${name}`, () => change((d) => { delete d.poses[name]; })))))));
  }

  return {
    draw: () => [posesSection()],
    /** Shows where the joints are now, without drawing the tab again. */
    moved() {
      session.ctx.joints.forEach((j, i) => { const box = $<HTMLInputElement>(`hand-${i}`), now = String(angleNow(j)); if (box) box.value = now; });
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
