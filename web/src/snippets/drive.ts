import type { Move } from "../motion";
import { type Field, type Snippet, needsWheels, seconds, times } from "./types";

const metres = (key: string, label: string, min: number): Field => ({ key, label, kind: "number", min, max: 50, step: 0.01, unit: "m" });

export const driveStraight: Snippet = {
  id: "drive", title: "Drive", blurb: "Roll forwards or backwards",
  unfit: needsWheels,
  defaults: () => ({ distance: 0.5, seconds: 2 }),
  fields: () => [metres("distance", "How far, minus for backwards", -50), seconds("Takes")],
  plan: (v) => [{ distance: v.distance as number, seconds: v.seconds as number }],
  python: {
    name: "drive",
    source: `def drive(robot, distance, seconds):
    """Roll forwards, or backwards if \`distance\` is negative. In metres."""
    robot.drive(distance, seconds)
`,
    args: (v) => ({ distance: v.distance, seconds: v.seconds }),
  },
};

export const turnOnTheSpot: Snippet = {
  id: "turn", title: "Turn", blurb: "Turn on the spot to face another way",
  unfit: needsWheels,
  defaults: () => ({ angle: 90, seconds: 2 }),
  fields: () => [{ key: "angle", label: "How far left, minus for right", kind: "number", min: -3600, max: 3600, step: 1, unit: "°" }, seconds("Takes")],
  plan: (v) => [{ turn: v.angle as number, seconds: v.seconds as number }],
  python: {
    name: "turn",
    source: `def turn(robot, angle, seconds):
    """Turn on the spot: left, or right if \`angle\` is negative. In degrees."""
    robot.turn(angle, seconds)
`,
    args: (v) => ({ angle: v.angle, seconds: v.seconds }),
  },
};

export const driveShape: Snippet = {
  id: "drive_shape", title: "Drive a shape", blurb: "Go round a square, triangle or other even shape",
  unfit: needsWheels,
  defaults: () => ({ sides: 4, length: 0.5, seconds: 2, times: 1 }),
  fields: () => [
    { key: "sides", label: "Sides", kind: "number", min: 3, max: 12, step: 1, unit: "", whole: true }, metres("length", "Side length", 0.01),
    seconds("Each side takes"), times("Times around"),
  ],
  plan: (v) => {
    const side: Move[] = [{ distance: v.length as number, seconds: v.seconds as number }, { turn: 360 / (v.sides as number), seconds: v.seconds as number / 2 }];
    return Array.from({ length: (v.sides as number) * (v.times as number) }, () => side).flat();
  },
  python: {
    name: "drive_shape",
    source: `def drive_shape(robot, sides, length, seconds, times):
    """Drive round a shape with equal sides, turning left at each corner."""
    for _ in range(sides * times):
        robot.drive(length, seconds)
        robot.turn(360 / sides, seconds / 2)
`,
    args: (v) => ({ sides: v.sides, length: v.length, seconds: v.seconds, times: v.times }),
  },
};
