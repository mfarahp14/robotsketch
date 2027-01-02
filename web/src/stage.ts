// What's on the stage: someone's own robot with its program, or a lesson's example. Keeps the 3D view, the robot's name
// and the play bar in line with it, and plays it.
import { Vector3 } from "three";
import { $, count, h } from "./dom";
import { type Controls, playBar } from "./playbar";
import type { Playable, Player } from "./player";
import type { Change, Session } from "./session";
import { spaceOf, standOf } from "./stance";
import { trace } from "./trace";
import { type Eye, Viewer } from "./viewer";

export interface Act {
  session: Session;
  player: Player;
  program: Playable;
  /** How many steps the program has. */
  steps: number;
  /** What the robot is doing now, in words. */
  doing: string;
}

/** What there is to know about a robot at a glance: what moves, and its size. */
function facts({ robot, measures, ctx, wheels }: Session): string {
  const { x = 0, y = 0, z = 0 } = spaceOf(robot, measures)?.getSize(new Vector3()) ?? {}, most = Math.max(x, y, z), rolling = (wheels?.left.length ?? 0) + (wheels?.right.length ?? 0);
  const size = most < 0.995 ? `${Math.round(most * 100)} cm` : `${most.toFixed(1)} m`;
  return [(ctx.joints.length > 0 || !rolling) && count(ctx.joints.length, "joint"), rolling && count(rolling, "wheel"), most > 0 && `${size} ${z > most * 0.8 ? "tall" : "long"}`].filter(Boolean).join(", ");
}

export class Stage {
  /** Null in a browser without 3D graphics. */
  readonly viewer: Viewer | null = null;
  private bar: ReturnType<typeof playBar>;
  private shown: Session | null = null; // whose robot the 3D view has
  private ticking = 0;
  private last = 0;

  /** `act` says what's on, and `moved` is called whenever the robot has moved. */
  constructor(private act: () => Act, private moved: () => void) {
    const controls: Controls = { play: () => this.play(), stop: () => { act().player.stop(); moved(); }, seek: (t) => { act().player.seek(t); moved(); } };
    this.bar = playBar(act, controls);
    try { this.viewer = new Viewer($("view"), $("clear")); } catch {
      $("whole").hidden = true;
      $("view").append(h("p", {}, "This browser can't show 3D graphics (WebGL). You can still build a program and export it."));
    }
  }

  /** Takes in that something else is on now, or what changed about it. `eye` is where to look at it from, if it was here before. */
  follow(robot: Change["robot"] = "same", eye?: Eye): void {
    const { session, program } = this.act(), another = this.shown !== session, stand = standOf(session);
    if (another || robot !== "same") this.viewer?.show(session.robot, session.assets, stand);
    this.shown = session;
    this.viewer?.plan(trace(session.robot, session.measures, stand, program.segments));
    this.viewer?.stock(typeof program.block === "string" ? null : program.block);
    this.viewer?.watch(program.sight);
    this.pose();
    if (another || robot === "new") this.viewer?.present(!eye);
    else if (robot === "filled") this.viewer?.present(false); // its colours are known only now
    if (eye) this.viewer?.lookFrom(eye);
    if (this.viewer) {
      document.documentElement.style.setProperty("--paper", this.viewer.paper);
      document.querySelector("meta[name=theme-color]")?.setAttribute("content", this.viewer.paper); // a phone colours the bar above the page with it
    }
    $("name").replaceChildren(h("b", {}, session.title), facts(session));
  }
  /** Shows the robot where its player has it, and what time it is. */
  pose(): void {
    const { player } = this.act();
    this.viewer?.linesFrom(player.lap);
    this.viewer?.pose(player.positions, player.place, player.strayed ? null : player.now);
    this.bar.show();
  }

  play(): void {
    this.act().player.play();
    this.last = performance.now();
    cancelAnimationFrame(this.ticking); // it may be playing already
    this.ticking = requestAnimationFrame((ms) => this.frame(ms));
    this.moved();
  }
  private frame(ms: number): void {
    const { player } = this.act();
    if (!player.playing) return;
    player.advance(Math.min(0.1, Math.max(0, ms - this.last) / 1000));
    this.last = ms;
    this.moved();
    this.ticking = requestAnimationFrame((next) => this.frame(next));
  }
}
