// Plays the open program: what time it is, where every joint is, and where the robot has got to.
// Never draws. Whoever shows the robot reads `positions` and `place` after each call.
import { type Segment, sample, totalTime } from "./motion";
import { type Positions, restOf } from "./robot";
import type { Context } from "./snippets";
import { type Place, START, back, onwards } from "./wheels";

/** What is played. It may change at any time; call `follow` when it has. */
export interface Playable { ctx: Context; segments: Segment[]; loopFrom: number | null }

export class Player {
  now = 0;
  playing = false;
  positions: Positions = {};
  /** Where a robot with wheels has got to. */
  place = START;
  private lapStart: Place = START; // where it was when the program last went round

  constructor(private program: Playable) { this.follow(true); }

  get total() { return totalTime(this.program.segments); }
  /** The program step being done, if playing has begun. */
  get step(): number | null { return this.at()?.step ?? null; }
  /** The same for the move, counted over the whole program. */
  get move(): number | null { return this.at()?.move ?? null; }
  /** The places this program drives through, in order. Empty if it doesn't drive. */
  get path(): Place[] {
    const { segments } = this.program;
    if (!segments.some((s) => s.distance)) return [];
    return [...segments.map((s) => s.place), sample(segments, this.total)!.place].map((p) => onwards(this.lapStart, p));
  }

  /** Carries on after the program or robot changed. A new robot starts at rest. */
  follow(isNew: boolean): void {
    this.now = isNew ? 0 : Math.min(this.now, this.total);
    if (isNew || !this.program.segments.length) this.playing = false;
    this.positions = Object.fromEntries(this.program.ctx.joints.map((j) =>
      [j.name, isNew ? restOf(j) : Math.min(j.limit.upper, Math.max(j.limit.lower, this.positions[j.name] ?? 0))]));
    if (!this.playing) this.lapStart = START;
    this.place = onwards(this.lapStart, this.at()?.place ?? START);
  }
  /** Moves joints by hand, which stops playing. */
  hold(positions: Positions): void {
    this.playing = false;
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
        this.lapStart = onwards(this.lapStart, onwards(end, back(again))); // drives on from where it is
        t = Math.min(total, loopFrom + (t - total));
      }
    }
    this.show(t);
  }

  private at() { return this.now > 0 ? sample(this.program.segments, this.now) : null; }
  private jump(t: number): void { this.lapStart = START; this.show(t); }
  private show(t: number): void {
    this.now = t;
    const at = sample(this.program.segments, t);
    if (!at) return;
    this.positions = at.positions;
    this.place = onwards(this.lapStart, at.place);
  }
}
