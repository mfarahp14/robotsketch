// The last tab: taking the robot and its program away.
import { button, h, iconButton, notify, worded } from "../dom";
import { save, zip } from "../files";
import { python } from "../python";
import { packageName, programLines, rosWorkspace } from "../ros/export";
import type { App } from "./app";

function command(id: string, what: string, text: string) {
  const code = h("code", { id }, text);
  return h("div", {}, h("span", {}, what), code, iconButton(`copy-${id}`, "copy", `Copy the command for: ${what}`, async () => {
    try { await navigator.clipboard.writeText(text); notify("Copied."); } catch { // some browsers and embedded pages don't allow it
      getSelection()?.selectAllChildren(code);
      notify("This page can't copy for you. The command is selected, so press Ctrl-C or Cmd-C.");
    }
  }));
}

/** Downloads a file and says what it's called, as some browsers do it without a word. */
async function download(name: string, data: string | Uint8Array) { await save(name, data); notify(`Downloading ${name}`); }

export function exportTab({ session, viewer }: App) {
  let calls: number[] = []; // the line of Python that does each step

  function draw(found: string[][]) {
    const { robot, assets, measures, block, sight, doc: { fixed, poses, steps, repeat, speed } } = session, pkg = packageName(robot.name);
    const blocked = found.some((p) => p.length), why = !session.canMove ? "This robot has no wheels to drive on and no joints with limits, so there is nothing for ROS to move." : blocked ? "Fix the steps marked in red before exporting to ROS 2." : "", lines = programLines(steps, repeat);
    calls = lines.flatMap((l, i) => (/^ +robot\.step\(/.test(l) ? [i + 1] : []));
    return [
      h("section", {}, h("h2", {}, "Take it to ROS 2"),
        h("p", { className: "soft" }, "You get a project that builds and runs with one command, with pretend motors or in the Gazebo physics simulator. Needs ROS 2 Jazzy."),
        h("div", { className: "row gap" },
          button("export-ros", "Export ROS 2 project", () => why ? notify(why) : download(`${pkg}.zip`, zip(rosWorkspace({ robot, assets, measures, fixed, poses, steps, repeat, speed, paper: viewer?.paper, block: typeof block === "string" ? null : block, sight }))), { className: "main", "aria-disabled": !!why }, "out"),
          button("export-urdf", "Export URDF", () => download(`${robot.name.replace(/[^\w-]+/g, "_")}.urdf`, robot.xml))),
        session.findings.some((f) => f.level === "breaks") && h("p", { className: "bad" }, "The check-up found problems that will show up in Gazebo."),
        why && h("p", { className: "bad" }, why),
        session.missing.length > 0 && h("p", { className: "bad" }, "The missing 3D models won't be in the ROS 2 project, so the robot will look incomplete there.")),
      h("section", {}, h("h3", {}, "Run it"), h("p", { className: "soft" }, ...worded(`Unzip the project, open a terminal in its folder, \`${pkg}_ws\`, and run one of these.`)),
        h("div", { className: "terminal" }, command("run", "With pretend motors, to check the moves", "bash start.sh"), command("run-gazebo", "With real physics, in Gazebo", "bash start.sh gazebo"), command("run-mine", "From your own copy of it, to edit", "bash start.sh mine")),
        block && h("p", { className: "soft hint", id: "to-pick-up" }, typeof block === "string" ? `Gazebo will have nothing to pick up. ${block}` : "In Gazebo there's a yellow block to pick up, just as you see it here.")),
      steps.length > 0 && h("section", {}, h("h3", {}, "Your program in Python"), h("p", { className: "soft" }, ...worded("This part of `browser_program.py` does your steps. `robot.step` only gives the next one a name, for messages. Press play to see each line run.")), python(lines.join("\n"), "Your program in Python", "program")),
    ].filter((s) => s !== false);
  }
  return {
    draw,
    /** Lights up the line that does this step. */
    mark(now: number | null) {
      document.querySelectorAll("#program .line").forEach((el, i) => el.classList.toggle("now", now !== null && i === calls[now]));
    },
  };
}
