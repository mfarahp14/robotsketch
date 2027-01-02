// Plays the open program: what time it is, where every joint is, and where the robot has got to.
// Never draws. Whoever shows the robot reads `positions` and `place` after each call.
import type { Block } from "./block";
import { type Segment, sample, totalTime } from "./motion";
import { type Positions, restOf } from "./robot";
import type { Sight } from "./sight";
import type { Context } from "./snippets";
import { type Place, START, back, onwards } from "./wheels";

/** What is played. It may change at any time; call `follow` when it has. */
export interface Playable { ctx: Context; segments: Segment[]; loopFrom: number | null; block: Block | string | null; sight: Sight | null }

export class Player {
  now = 0;
  playing = false;
  positions: Positions = {};
  /** Where a robot with wheels has got to. */
  place = START;
  /** How far it has been carried off by going round: what's added to every place in the program. */
  lap: Place = START;
  /** Whether it has been moved by hand, away from where the program had it. */
  strayed = false;

  constructor(private program: Playable) { this.follow(true); }

  get total() { return totalTime(this.program.segments); }
  /** The program step being done, if playing has begun. */
  get step(): number | null { return this.at()?.step ?? null; }
  /** The same for the move, counted over the whole program. */
  get move(): number | null { return this.at()?.move ?? null; }

  /** Carries on after the program or robot changed. A new robot starts at rest. */
  follow(isNew: boolean): void {
    this.now = isNew ? 0 : Math.min(this.now, this.total);
    if (isNew || !this.program.segments.length) this.playing = false;
    this.positions = Object.fromEntries(this.program.ctx.joints.map((j) =>
      [j.name, isNew ? restOf(j) : Math.min(j.limit.upper, Math.max(j.limit.lower, this.positions[j.name] ?? 0))]));
    if (!this.playing) this.lap = START;
    if (isNew) this.strayed = false;
    this.place = onwards(this.lap, this.at()?.place ?? START);
  }
  /** Moves joints by hand, which stops playing. */
  hold(positions: Positions): void {
    this.playing = false;
    this.strayed = true;
    this.positions = { ...this.positions, ...positions };
  }
  play(): void {
    if (!this.program.segments.length) return;
    if (this.now >= this.total) this.jump(0);
    this.playing = true;
  }
  stop(): void { this.playing = false; }
  /** Shows this moment of the program, and stops there. */
  seek(t: number): void {
    this.playing = false;
    this.jump(t);
  }
  /** Plays on by this many seconds. At the end, a repeating program goes round and others stop. */
  advance(seconds: number): void {
    if (!this.playing) return;
    const { total } = this, { segments, loopFrom } = this.program;
    let t = this.now + seconds;
    if (t >= total) {
      if (loopFrom === null) { t = total; this.playing = false; } else {
        const end = sample(segments, total)!.place, again = sample(segments, loopFrom)!.place;
        this.lap = onwards(this.lap, onwards(end, back(again))); // drives on from where it is
        t = Math.min(total, loopFrom + (t - total));
      }
    }
    this.show(t);
  }

  private at() { return this.now > 0 ? sample(this.program.segments, this.now) : null; }
  private jump(t: number): void { this.lap = START; this.show(t); }
  private show(t: number): void {
    this.now = t;
    this.strayed = false;
    const at = sample(this.program.segments, t);
    if (!at) return;
    this.positions = at.positions;
    this.place = onwards(this.lap, at.place);
  }
}
