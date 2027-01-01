// Real robots, ready to open. The app holds only the list (library/build.mjs writes it); the files come from each
// robot's maker when it's opened, at the exact version that was tested.
import type { Assets } from "./assets";
import list from "./library.json";

export interface RealRobot {
  id: string; title: string; maker: string | null; kind: string; licence: string;
  /** Path of the licence's own text, if the robot has one. */
  terms?: string;
  /** Where people can read about it. */
  home: string;
  /** Files are at base + path. */
  base: string; urdf: string; files: string[];
  bytes: number; joints: number; fixed?: boolean;
}
export const LIBRARY: RealRobot[] = list;
export const KINDS: Record<string, string> = {
  arm: "Arms", dual_arm: "Two arms", wheeled: "Wheels", mobile_manipulator: "Wheels and arms", quadruped: "Four legs", biped: "Two legs", humanoid: "Humanoids",
  drone: "Drones", end_effector: "Hands and grippers", educational: "For learning",
};

/** Some copies of the app come with a few robots' files beside the page (library/here.mjs), for places that can't reach the web. */
let beside: Promise<string[]> | undefined;
const nearby = () => beside ??= location.protocol.startsWith("http")
  ? fetch("library/here.json").then((r) => r.json()).then((ids) => (Array.isArray(ids) ? ids as string[] : []), () => []) : Promise.resolve([]);

/** The robots this copy of the app can open. */
export async function offered(): Promise<RealRobot[]> {
  const ids = await nearby();
  return ids.length ? LIBRARY.filter((r) => ids.includes(r.id)) : LIBRARY;
}

async function bytes(url: string): Promise<Uint8Array> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(String(reply.status));
  return new Uint8Array(await reply.arrayBuffer());
}
/** Fetches a robot and its 3D files. `progress` hears how much of it has arrived, from 0 to 1. */
export async function download(robot: RealRobot, progress: (part: number) => void): Promise<{ xml: string; files: Assets }> {
  const wanted = [robot.urdf, ...robot.files], got = new Map<string, Uint8Array>(), queue = wanted.values();
  const here = (await nearby()).includes(robot.id);
  const at = (path: string) => (here ? `library/${robot.id}/${wanted.indexOf(path)}${/\.\w+$/.exec(path)?.[0] ?? ""}` : robot.base + path.split("/").map(encodeURIComponent).join("/"));
  try {
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (const path of queue) {
        got.set(path, await bytes(at(path)).catch(() => bytes(at(path)))); // one more try, for a flaky connection
        progress(got.size / wanted.length);
      }
    }));
  } catch {
    throw new Error(`${robot.title} couldn't be downloaded. Check your internet connection, or that this page is allowed to reach GitHub.`);
  }
  const xml = new TextDecoder().decode(got.get(robot.urdf));
  got.delete(robot.urdf);
  return { xml, files: got };
}
