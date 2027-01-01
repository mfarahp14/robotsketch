import { beforeEach, describe, expect, it } from "vitest";
import { Player } from "../src/player";
import { Session } from "../src/session";

let session: Session, player: Player;
const program = (repeat: boolean, ...steps: [string, object][]) => {
  session.change((d) => { d.repeat = repeat; d.steps = steps.map(([snippet, values], i) => ({ id: i + 1, snippet, values: values as never })); });
  player.follow(false);
};
beforeEach(() => { session = new Session(null); session.openPreset("rover"); player = new Player(session); });

describe("playing", () => {
  it("drives along, then stops at the end and starts over", () => {
    program(false, ["drive", { distance: 1, seconds: 10 }]);
    player.play();
    player.advance(5);
    expect(player.place.x).toBeCloseTo(0.5);
    expect(player.step).toBe(0);
    player.advance(99);
    expect([player.playing, player.now]).toEqual([false, player.total]);
    expect(player.place.x).toBeCloseTo(1);
    player.play();
    expect([player.now, player.place.x]).toEqual([0, 0]);
  });
  it("drives on from where it is each time round", () => {
    program(true, ["drive", { distance: 1, seconds: 10 }], ["turn", { angle: 90, seconds: 10 }]);
    player.play();
    for (let i = 0; i < 80; i++) player.advance(1); // four times round is a square
    expect(player.playing).toBe(true);
    expect(Math.hypot(player.place.x, player.place.y)).toBeCloseTo(0);
    player.advance(10);
    expect(player.place.x).toBeCloseTo(1);
    expect(player.path.some((p) => Math.hypot(p.x - 1, p.y) < 1e-6)).toBe(true);
  });
  it("moving a joint by hand stops it where it is", () => {
    program(false, ["drive", { distance: 1, seconds: 10 }]);
    player.play();
    player.advance(5);
    player.hold({ look: 0.3 });
    expect([player.playing, player.positions.look]).toEqual([false, 0.3]);
    expect(player.place.x).toBeCloseTo(0.5);
  });
  it("starts a new robot at rest, and has nothing to play without steps", () => {
    player.seek(2);
    session.openPreset("arm"); player.follow(true);
    expect([player.now, player.place.x, player.path.length]).toEqual([0, 0, 0]);
    expect(Object.keys(player.positions)).toEqual(session.ctx.joints.map((j) => j.name));
    program(false);
    player.play();
    expect(player.playing).toBe(false);
  });
  it("keeps to the program when a shorter one replaces it mid-play", () => {
    program(false, ["drive", { distance: 1, seconds: 10 }]);
    player.play(); player.advance(8);
    program(false, ["drive", { distance: 0.2, seconds: 3 }]);
    expect(player.now).toBe(3);
    expect(player.place.x).toBeCloseTo(0.2);
  });
});
