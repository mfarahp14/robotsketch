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
  lesson: {
    on: "rover",
    use: "Use it for the straight parts of a trip: up to a table, or back out of a corner.",
    how: [
      "Works out how far the wheels have to turn to cover the distance, from how big they are.",
      "Picks up speed, rolls, and slows down again.",
      "Counts on the way how far the wheels have really turned, and catches up if they lag behind.",
    ],
    code: [["robot.drive(distance, seconds)", "That's the whole snippet. It has a name of its own so that your program reads like your list of steps."]],
    tasks: [
      { ask: "Drive backwards.", solve: (v) => ({ distance: -(v.distance as number) }), see: "A minus sign is all it takes." },
      { ask: "Ask for two metres in one second. Does the robot manage it?", solve: () => ({ distance: 2, seconds: 1 }), see: "Look at the time it really takes. Wheels have a top speed too, so the drive gets the time it needs." },
    ],
    trouble: [
      ["A real robot goes too far, or not far enough", "Its wheels aren't exactly the size the URDF says. Measure them again and correct `wheel_radius` in `config/controllers.yaml`."],
      ["It drives into things", "It goes straight, whatever is in the way. Nothing here looks where it's going."],
    ],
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
  lesson: {
    on: "rover",
    use: "Use it between two drives, to face the next place to go.",
    how: [
      "Rolls the wheels on one side forwards and those on the other side backwards, by the same amount.",
      "Turns about the point midway between the wheels, so the robot stays where it is.",
      "Counts on the way how far it has turned, and corrects if it's off.",
    ],
    code: [["robot.turn(angle, seconds)", "Seen from above, angles count to the left. That's the rule all over ROS, so it's the rule here too."]],
    tasks: [
      { ask: "Turn to the right instead.", solve: (v) => ({ angle: -(v.angle as number) }), see: "A minus sign turns it the other way." },
      { ask: "Spin all the way round.", solve: () => ({ angle: 360 }), see: "It ends up facing the way it began. Ask for 720 and it goes round twice." },
    ],
    trouble: [
      ["A real robot turns too far, or not far enough", "Measure the distance between its left and right wheels again, and correct `wheel_separation` in `config/controllers.yaml`."],
      ["A robot with four wheels turns less than I asked", "Wheels one behind the other have to skid to turn, and a skidding wheel slips. Every floor is different, so try it out and ask for a little more."],
    ],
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
  lesson: {
    on: "rover",
    use: "Use it to patrol around something, or to test how well a robot keeps its course: a good one ends up where it began.",
    how: [
      "Drives along one side.",
      "Turns left at the corner. All the corners together make one full turn, so each gets an equal share of 360 degrees.",
      "Does that for every side, and ends where it began, facing the same way.",
    ],
    code: [
      ["for _ in range(sides * times):", "One loop is enough: twice round a square is eight sides."],
      ["robot.drive(length, seconds)", "One side."],
      ["robot.turn(360 / sides, seconds / 2)", "One corner: 90 degrees for a square, 120 for a triangle."],
    ],
    tasks: [
      { ask: "Drive a triangle.", solve: () => ({ sides: 3 }), see: "The corners are sharper: 120 degrees each, because three of them have to make 360." },
      { ask: "Make it nearly round.", solve: () => ({ sides: 12, length: 0.2 }), see: "Many short sides with small corners look like a circle." },
    ],
    trouble: [
      ["It doesn't end where it began", "On a real floor every corner is off by a little, and that adds up. Lower the top speed first. If it doesn't help, measure the wheels again."],
      ["It goes round the wrong way", "It always turns left. To go round to the right, build it yourself from Drive and Turn, with a minus in front of the angle."],
    ],
  },
};
