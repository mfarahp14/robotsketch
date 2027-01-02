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

export function exportTab({ session }: App) {
  let calls: number[] = []; // the line of Python that does each step

  function draw(found: string[][]) {
    const { robot, assets, measures, doc: { fixed, poses, steps, repeat, speed } } = session, pkg = packageName(robot.name), start = `bash ${pkg}_ws/start.sh`;
    const blocked = found.some((p) => p.length), lines = programLines(steps, repeat);
    calls = lines.flatMap((l, i) => (/^ +robot\.step\(/.test(l) ? [i + 1] : []));
    return [
      h("section", {}, h("h2", {}, "Take it to ROS 2"),
        h("p", { className: "soft" }, "You get a project that builds and runs with one command, with pretend motors or in the Gazebo physics simulator. Needs ROS 2 Jazzy."),
        h("div", { className: "row gap" },
          button("export-ros", "Export ROS 2 project", () => save(`${pkg}.zip`, zip(rosWorkspace({ robot, assets, measures, fixed, poses, steps, repeat, speed }))), { className: "main", disabled: blocked || !session.canMove }, "out"),
          button("export-urdf", "Export URDF", () => save(`${robot.name.replace(/[^\w-]+/g, "_")}.urdf`, robot.xml))),
        session.findings.some((f) => f.level === "breaks") && h("p", { className: "bad" }, "The check-up found problems that will show up in Gazebo."),
        blocked && h("p", { className: "bad" }, "Fix the steps marked in red before exporting to ROS 2."),
        session.missing.length > 0 && h("p", { className: "bad" }, "The missing 3D models won't be in the ROS 2 project, so the robot will look incomplete there.")),
      h("section", {}, h("h3", {}, "Run it"), h("p", { className: "soft" }, "Unzip the project, open a terminal where you unzipped it, and run one of these."),
        h("div", { className: "terminal" }, command("run", "With pretend motors, to check the moves", start), command("run-gazebo", "With real physics, in Gazebo", `${start} gazebo`), command("run-mine", "From your own copy of it, to edit", `${start} mine`))),
      steps.length > 0 && h("section", {}, h("h3", {}, "Your program in Python"), h("p", { className: "soft" }, ...worded("The part of `browser_program.py` that does your steps. Press play to see each one run.")), python(lines.join("\n"), "Your program in Python", "program")),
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
