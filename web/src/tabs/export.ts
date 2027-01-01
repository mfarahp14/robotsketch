import { button, h, notify } from "../dom";
import { save, zip } from "../files";
import { packageName, rosWorkspace } from "../ros/export";
import type { App } from "./app";

function command(id: string, what: string, text: string) {
  const code = h("code", { id }, text);
  return h("div", { className: "command" }, h("span", { className: "soft" }, what), code, button(`copy-${id}`, "Copy", async () => {
    try { await navigator.clipboard.writeText(text); notify("Copied."); } catch { // some browsers and embedded pages don't allow it
      getSelection()?.selectAllChildren(code);
      notify("This page can't copy for you. The command is selected, so press Ctrl-C or Cmd-C.");
    }
  }, { "aria-label": `Copy the command for: ${what}` }));
}

/** The last tab: taking the robot and its program away. */
export function exportSection({ session }: App, found: string[][]) {
  const { robot, assets } = session;
  const blocked = found.some((p) => p.length);
  const pkg = packageName(robot.name);
  return h("section", {}, h("h2", {}, "Take it to ROS 2"),
    h("p", { className: "soft" }, "You get a project that builds and runs with one command, with pretend motors or in the Gazebo physics simulator. Needs ROS 2 Jazzy."),
    h("div", { className: "row" },
      button("export-ros", "Export ROS 2 project", () => save(`${pkg}.zip`, zip(rosWorkspace({ robot, assets, measures: session.measures, fixed: session.doc.fixed, poses: session.doc.poses, steps: session.doc.steps, repeat: session.doc.repeat, speed: session.doc.speed }))),
        { className: "main", disabled: blocked || !session.canMove }),
      button("export-urdf", "Export URDF", () => save(`${robot.name.replace(/[^\w-]+/g, "_")}.urdf`, robot.xml))),
    session.findings.some((f) => f.level === "breaks") && h("p", { className: "bad" }, "The check-up found problems that will show up in Gazebo."),
    blocked && h("p", { className: "bad" }, "Fix the steps marked in red before exporting to ROS 2."),
    session.missing.length > 0 && h("p", { className: "bad" }, "The missing 3D models won't be in the ROS 2 project, so the robot will look incomplete there."),
    h("h3", { className: "gap" }, "Run it"), h("p", { className: "soft" }, "Unzip the project, open a terminal where you unzipped it, and run one of these."),
    command("run", "Pretend motors, to check the moves", `bash ${pkg}_ws/start.sh`),
    command("run-gazebo", "Real physics, in Gazebo", `bash ${pkg}_ws/start.sh gazebo`));
}
