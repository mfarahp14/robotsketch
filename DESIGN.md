---
name: Robotsketch
description: Every robot is an ink drawing on its own sheet of coloured paper, and its hand draws a blue line as it moves.
colors:
  ink: "#1a1d42"
  pen: "#2032ee"
  pen-pressed: "#1422b8"
  sheet: "#ffffff"
  soft: "#55587b"
  rim: "#8083a3"
  red: "#b8122f"
  paper-sky: "#a7e3f4"
  paper-mint: "#abf0cd"
  paper-butter: "#fde68a"
  paper-apricot: "#ffc99f"
  paper-lilac: "#d8c9fb"
  paper-rose: "#fec5ca"
typography:
  display:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "clamp(30px, 2.7vw, 46px)"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.02em"
    fontVariation: "'MONO' 0, 'CASL' 1"
  headline:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "25px"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.02em"
    fontVariation: "'MONO' 0, 'CASL' 1"
  title:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 750
    lineHeight: 1.3
    letterSpacing: "-0.005em"
    fontVariation: "'MONO' 0, 'CASL' 1"
  body:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 450
    lineHeight: 1.5
    fontVariation: "'MONO' 0, 'CASL' 0"
  label:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 550
    lineHeight: 1.5
    fontVariation: "'MONO' 0, 'CASL' 0"
  button:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 650
    fontVariation: "'MONO' 0, 'CASL' 1"
  code:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 450
    lineHeight: 1.62
    fontVariation: "'MONO' 1, 'CASL' 0"
rounded:
  control: "12px"
  block: "14px"
  sheet: "20px"
  play: "28px"
spacing:
  tight: "8px"
  between: "12px"
  edge: "16px"
  inside: "24px"
  section: "30px"
components:
  button:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  button-main:
    backgroundColor: "{colors.pen}"
    textColor: "{colors.sheet}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  button-main-hover:
    backgroundColor: "{colors.pen-pressed}"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "44px"
  panel:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sheet}"
    padding: "{spacing.inside}"
  python:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
    typography: "{typography.code}"
    rounded: "{rounded.block}"
---

# Design System: Robotsketch

## Overview

**Creative North Star: "The robot that draws"**

Robotsketch takes its name literally. What you work on is a drawing: a robot in ink, with flat colours and hatched shadows, on a sheet of coloured paper. When its program plays, the robot draws too. Its hand leaves a blue line in the air, thicker where it slows down, and that line is the program made visible.

The same blue pen runs through everything. It's the dot at the end of the mark, which is an R that is also a robot arm. It ends every snippet's icon and every limb in a pose drawing. It runs along the play bar while the robot moves, and down the program as steps get done. Someone who has pressed Play once knows what blue means.

Around the drawing, the page keeps quiet and ordinary: tabs, a white sheet, plain controls where people expect them. All the character is in the drawing, the lettering and the line.

**Key Characteristics:**
- Ink outlines, flat colour with one shaded side, hatched shadows on squared paper.
- One pen colour, which always means something.
- Each robot has its own paper, and the whole page takes on that colour.
- One family of type that goes from machine to hand.
- Sizes and joint ranges written on the drawing, as on a plan.
- Flat controls without shadows. Always light; there's no dark mode.

## Colors

Dark ink and one blue pen, on white sheets and coloured paper.

### Primary

- **Pen** (#2032ee): what the robot has done, and what you can act on. The line its hand draws, the part of the play bar behind the pen, steps that are done, the line of Python that's running, the main button, links and the focus ring. The part being moved or pointed out on the robot is a lighter blue (#4a63ff), so that the ink on it still shows.

### Secondary

- **Papers** (sky #a7e3f4, mint #abf0cd, butter #fde68a, apricot #ffc99f, lilac #d8c9fb, rose #fec5ca): the page behind the drawing. `paper.ts` picks the one that sets the robot's own colours off best, and a robot keeps its paper, in the exported project's RViz window too. All six are equally light, so ink and pen read the same on every one.
- **Tints of the paper**: what you can press on a white sheet is 30% paper (`--wash`), 62% under the pointer (`--wash-more`). What you can press on the paper itself is paper with 45% white (`--veil`).

### Neutral

- **Ink** (#1a1d42): words, outlines, what's still to come, and the background of Python and commands.
- **Sheet** (#ffffff): the panel, and the inside of boxes you type in.
- **Soft** (#55587b): words that matter less.
- **Rim** (#8083a3): round anything you type in or choose from.
- **Red** (#b8122f): problems, and nothing else.

### Named Rules

**The Pen Rule.** Blue is what has been done or what you can act on. What the robot has yet to do is ink. If something is blue for any other reason, it's wrong.

**The One Paper Rule.** One paper shows at a time, and every tint on the page is mixed from it. Other papers appear only behind small pictures of other robots.

**The Readable Rule.** Words have at least 4.5:1 contrast on every paper, and rims 3:1. `tests/browser.cjs` measures every word on every tab, on all six papers.

## Typography

**Display, body and code font:** Recursive, with system-ui as a fallback.

One variable font does everything. Its casual end (`CASL 1`) is the hand that sketches, its monospaced end (`MONO 1`) is the machine, and the plain middle is for reading. The name on the page shows both: "Robot" is set as the machine and "sketch" as the hand.

### Hierarchy

- **Display** (800, clamp(30px, 2.7vw, 46px), 1.05, casual): the robot's name, on the paper.
- **Headline** (800, 25px, 1.15, casual): what a tab asks, such as "What should it do?". 34px for a lesson's title.
- **Title** (750, 17px, 1.3, casual): a part of a tab, or a step. 21px in a lesson.
- **Body** (450, 15px, 1.5, plain): everything you read. 16px at 1.6 in a lesson, in lines of at most 620px.
- **Small title** (700, 15px, casual): a group of boxes inside a step.
- **Label** (550, 14px, plain): the name of a box. Sizes and joints in a list are body text. Explanations are 14px in soft ink.
- **Button** (650, 15px, casual): also tabs. The names of robots are 14px at 700.
- **Code** (450, 13.5px, 1.62, monospaced): Python, commands (15px), and every number that changes while you look at it.

### Named Rules

**The Hand and Machine Rule.** Headings and buttons are casual, numbers and code are monospaced, and sentences are neither.

## Layout

The paper fills the window, and the drawing is always in sight. The panel is one white sheet on the left, 16px from the edges and 428px wide (468px from 1700px), with the tabs sitting on top of it. In a lesson it grows to 46% of the window, between 428 and 620px (680px from 1700px). The play bar runs along the bottom of the drawing, and the robot is centred in what the panel and the bar leave free.

A tab is one column of sections, 30px apart, with 8 to 12px between controls. Values that belong together sit side by side in pairs.

- **Small windows** (up to 860px wide or 520px high): closer together, and buttons on the drawing lose their words.
- **Too narrow for both** (up to 860px wide, unless it's a phone on its side): the drawing stays on top with 44% of the height, and the sheet slides under it.

## Elevation & Depth

There are no shadows on controls and no layers that float. Depth belongs to the drawing: bold lines where one part ends in front of another, finer ones along its edges, one shaded side, and a hatched shadow on the floor.

On the page, a white sheet on coloured paper is depth enough. What scrolls fades into the sheet at both ends.

### Named Rules

**The Drawn Things Rule.** Only drawings have outlines and shadows. A control is a flat shape in a tint of the paper.

## Shapes

Corners are soft and get rounder with size: 12px on controls, 14px on blocks such as Python, 20px on the sheet, and a round Play button. The camera's picture has 6px, because its corners are drawn square and would stick out of a rounder frame. Steps and lessons are circles on a line, 2px in ink, which becomes 4px in pen where the robot has been.

Icons are drawn with one line, 2 wide on a 24 by 24 sheet, with round ends. An icon of something the robot does ends in a filled pen dot, and its line is the path of that movement.

## Components

### Buttons

Flat and quiet until they're needed.
- **Shape:** softly rounded (12px), 44px high. Small ones inside a step or a drawing are 30 to 36px.
- **Ordinary:** ink on a tint of the paper, stronger under the pointer.
- **Main:** white on pen, at most one in a section. Darker (#1422b8) under the pointer.
- **Pressed:** moves down by 1px. A button held down to keep something moving turns pen blue.
- **Can't be pressed:** faded to 42%. If there's a reason to give, it keeps its place for the keyboard and says why when pressed.
- **Focus:** a 3px pen ring, 2px away.

### Boxes to type in

White with a 1.5px rim, 12px corners and 44px high; the rim turns ink under the pointer. Exact values have a − and a + at either end, inside the same rim. A wrong answer in a step turns the rim red, with the reason in words below it. A size or a joint position that's out of range goes back to what it was, and a message says why.

### Tabs

Four, in the order of the work. The open one is the same white as the sheet and joins it. Problems on a tab show as a red count beside its name.

### Small pictures

A robot on its own paper, drawn with lines 2.4 to 3.6 times as bold as in the 3D view, because they're seen small. The chosen one has a pen ring. Poses are stick figures with a pen dot at the end of each limb, all at one scale so they can be compared.

### The play bar

The signature control. The program is one line along time, flat where the robot holds still and rising where it moves, higher the closer a joint gets to its top speed. The part that has played is pen, and the pen's tip rides along it.

### The drawing

- **Paths:** where the hand will go is thin dashes in ink (1.25px). Where it has been is pen (4px), swelling where it slows down, with a tip that is a white dot in a blue ring.
- **What it sees:** thin ink lines fan out from the camera to the corners of its picture. When the tag is in it they go to the tag instead, in pen. The picture itself is a small drawing in the same ink on lighter paper, in the bottom right corner of the drawing, and its ink frame turns to pen when the tag is found. Words under it say the same.
- **Measures:** while a size or a joint is being changed, its length or its range is written on the robot, with ticks at both ends and the number beside it.
- **Something to pick up** is a yellow block (#fabd00) on pale tables, drawn like the robot. It goes along in the gripper.
- **Dark parts** are lifted towards indigo, so that the lines on them can still be seen.

### Motion

Feedback takes 140ms and a new panel 260ms, always easing out. There's one moment to enjoy: a new robot is drawn line by line from the floor up, coloured in, and then shown its path, in about 1.3 seconds, while the paper changes colour. None of it happens for people who ask their device for less motion.

## Do's and Don'ts

### Do:

- **Do** take every colour from the variables at the top of `style.css`, and mix tints from `--paper`.
- **Do** draw a new snippet's icon as the path the robot makes, ending in the pen dot.
- **Do** write a measure on the drawing when a number changes the robot.
- **Do** say what's wrong in words next to a red mark. Colour alone isn't enough.
- **Do** look at a change on a dark robot, a white one and a bright one, and on a phone both ways up.

### Don't:

- **Don't** use blue for decoration, or red for anything but a problem.
- **Don't** put outlines, shadows or gradients on controls. The only gradients fade out what scrolls in the panel, and the drawing behind the play bar.
- **Don't** add a second accent colour or another font.
- **Don't** put a box inside a box. A section needs a heading and room, not a border.
- **Don't** use emoji or text symbols as icons; draw them in `icons.ts`, or in the snippet's file.
- **Don't** animate anything that isn't feedback, a change of state or the drawing itself.
