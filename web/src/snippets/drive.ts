import type { Move } from "../motion";
import { type Field, type Snippet, needsWheels, seconds, times, tooFast } from "./types";

const metres = (key: string, label: string, min: number): Field => ({ key, label, kind: "number", min, max: 50, step: 0.01, unit: "m" });

export const driveStraight: Snippet = {
  id: "drive", title: "Drive", blurb: "Roll forwards or backwards",
  icon: { line: "M13.5 13a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM17 13h5.5M19.5 9.5 23 13l-3.5 3.5M2 21.5h20", pen: [7.5, 13] },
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
  lesson: {
    on: "rover",
    use: "Use it for the straight parts of a trip: up to a table, or back out of a corner.",
    how: [
      "Works out how fast to roll at every moment. ROS turns that into how fast the wheels have to turn, from how big they are.",
      "Picks up speed, rolls, and slows down again.",
      "Counts on the way how far the wheels have turned, and catches up if they lag behind.",
    ],
    code: [["robot.drive(distance, seconds)", "That's the whole snippet. It has a name of its own so that your program reads like your list of steps."]],
    tasks: [
      { ask: "Drive backwards.", solve: (v) => [{ distance: -(v.distance as number) }], see: "A minus sign is all it takes." },
      { ask: "Ask for two metres in one second. Does the robot manage it?", solve: () => [{ distance: 2, seconds: 1 }], see: tooFast },
    ],
    trouble: [
      ["A real robot goes too far, or not far enough", "Its wheels aren't exactly the size the URDF says. Measure them again and correct `wheel_radius` in `config/controllers.yaml`. Exporting again brings the old number back, so correct the robot here too."],
      ["It drives into things", "It goes straight, whatever is in the way. Nothing here looks where it's going."],
    ],
  },
};

export const turnOnTheSpot: Snippet = {
  id: "turn", title: "Turn", blurb: "Turn on the spot to face another way",
  icon: { line: "M5.5 7A8.5 8.5 0 1 1 3.7 14M5.5 2v5h5", pen: [12, 12] },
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
  lesson: {
    on: "rover",
    use: "Use it between two drives, to face the next place to go.",
    how: [
      "Rolls the wheels on one side forwards and those on the other side backwards, by the same amount.",
      "Turns about the point midway between the wheels, so the robot stays where it is.",
      "Counts on the way how far the wheels have turned, and catches up if they lag behind. If they slip, it can't tell.",
    ],
    code: [["robot.turn(angle, seconds)", "Seen from above, angles count to the left. That's the rule all over ROS, so it's the rule here too."]],
    tasks: [
      { ask: "Turn to the right instead.", solve: (v) => [{ angle: -(v.angle as number) }], see: "A minus sign turns it the other way." },
      { ask: "Spin all the way round.", solve: () => [{ angle: 360 }], see: "It ends up facing the way it began. Ask for 720 and it goes round twice." },
    ],
    trouble: [
      ["A real robot turns too far, or not far enough", "Measure the distance between its left and right wheels again, and correct `wheel_separation` in `config/controllers.yaml`. Exporting again brings the old number back, so correct the robot here too."],
      ["A robot with four wheels turns less than I asked", "Wheels one behind the other have to skid to turn, and a skidding wheel slips. Every floor is different, so try it out and ask for a little more."],
    ],
  },
};

export const driveShape: Snippet = {
  id: "drive_shape", title: "Drive a shape", blurb: "Go round a square, triangle or other even shape",
  icon: { line: "M5 5v14h14V5h-6.5", pen: [12, 5] },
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
  lesson: {
    on: "rover",
    use: "Use it to patrol around something, or to test how well a robot keeps its course: a good one ends up where it began.",
    how: [
      "Drives along one side.",
      "Turns left at the corner. All the corners together make one full turn, so each gets an equal share of 360 degrees.",
      "Does that for every side, and ends where it began, facing the same way.",
    ],
    code: [
      ["for _ in range(sides * times):", "A loop: the two lines indented under it happen once for every side. Twice round a square is eight sides."],
      ["robot.drive(length, seconds)", "One side."],
      ["robot.turn(360 / sides, seconds / 2)", "One corner: 90 degrees for a square, 120 for a triangle. A corner gets half the time of a side."],
    ],
    tasks: [
      { ask: "Drive a triangle.", solve: () => [{ sides: 3 }], see: "The corners are sharper: 120 degrees each, because three of them have to make 360." },
      { ask: "Make it nearly round.", solve: () => [{ sides: 12, length: 0.2 }], see: "Many short sides with small corners look like a circle." },
    ],
    trouble: [
      ["It doesn't end where it began", "On a real floor every corner is off by a little, and that adds up. Lower the top speed on the Program tab, or give each side more time. If that doesn't help, measure the wheels again."],
      ["It goes round the wrong way", "It always turns left. To go round to the right, build it yourself from Drive and Turn, with a minus in front of the angle."],
    ],
  },
};
