# Handoff, 2 January 2027

Work is on branch `claude/sleepy-keller-arno4l`, which continues `claude/wonderful-babbage-al6k54`. The user deleted their earlier chats, so this file and the commits are all that's left of them. There is no pull request. Read `CLAUDE.md` (commands, architecture), `PRODUCT.md` (who it's for, principles, the computer vision idea) and `DESIGN.md` (the look) first; this file only adds what they don't say. Delete it once it's out of date.

## What the user wants

- A browser tool: open or build any robot, pose it, build a program from snippets, export a ROS 2 project that runs. Very opinionated, for learners and makers, in plain language.
- Product fixes first: done. Then teaching pages in the style of GeeksforGeeks, one per snippet, opened from inside the app: done. Later, connecting ready-made computer vision modules (not writing or training them).
- "Polish the UI", "as insane and beautiful as possible", "keep reiterating", "I want an identity for the tool": done as the robot that draws. The user loves it, so keep to `DESIGN.md`.
- Short, plain replies with one recommendation. They don't know this code. They felt the last session made a lot of mistakes.

## Joints that strayed in Gazebo: solved, except that Fetch's neck is weak

Three causes, each tested alone on Fetch or read in the code:

- **Swinging.** Gazebo's position control asks for speed = 50 x error. A weak motor (Fetch's head) can't brake in time and swings on without end once the turning base knocks it. With a head motor 100 times stronger, the error fell from 0.38 to 0.001. A busy computer makes the knocks harder: 1.58.
- **Stuck on an end stop.** Joints sag when the robot is put down (Fetch's torso: 17 mm). DART, Gazebo's physics, skips the motor in steps where a limit stops the joint, so a motor under about 1.5 times the load never lifts off. Allowing 2 mm of sag failed, 20 mm worked.
- **Speed limits.** DART skips the motor there too (`JointConstraint::update`, read in 6.19.5).

The fix: Gazebo's joints take speeds (`config/gazebo.yaml`) and have more room past their limits. Fetch's head now peaks at 0.11 to 0.14, also on an overloaded computer, and settles. That is still over the test's 0.1: its motor is barely strong enough for fast turns.

All 91 library robots and 4 presets were run once with the fix, three at a time. All 95 finished and 93 followed, PR2 and Robotiq 2F-85 among them. The other two: Fetch's head (0.14), and `rsk`, reported as "hardly moved" because its program only asks for 1 mm, which it does.

## Turns that came out too wide in Gazebo: solved

The rover turned 103 degrees when asked for 90, and ended a square 11 cm and 20 degrees off. A flat wheel touches the floor at its inner edge, not in the middle where the controller counts from. Driven wheels now collide as balls. Fetch then showed a second mistake: a turn counted as done while the robot was still swinging past its goal, so `robot.py` now waits until it has stayed there for 0.3 seconds. After both, the rover ends its whole program 0.4 cm and 0.5 degrees off, and Fetch 0.3 cm and 0.5 degrees.

## Something to pick up in Gazebo: done

Asked as a question; the user answered "continue", so it was built. `block.ts` puts a block where the gripper closes, and `move_to` needed no change because the block fits within the joints' tolerance. In Gazebo the sliding gripper and the Panda (`panda_carry`, 41 cm) put it down within 0.2 cm, and a made-up gripper with turning fingers carried it too. That one squeezed the block out while its motor was ten times too strong *and* its fingers were 4 degrees from parallel; fixing either was enough. Fingers that hook round things (SO-ARM) get no block yet.

## A camera that finds a printed tag: done

The user gave creative freedom ("there is always work to do"). "Find the tag" is the first snippet that reacts to what the robot sees. In Gazebo a real detector reads real pictures, and the camera ended facing the tag within 1 pixel for `pan_tilt`, `rover`, `arm_camera` and `fetch_camera`. With pretend motors `rover` and `arm_camera` ran too. Trying it for real found what the tests couldn't:

- The tool that adds models to Gazebo ignores a model's own pose, so the tag stood inside the robot. The pose belongs on the link.
- Fetch's file has a sign wrong, so its colour camera looks into its own head. `ownCamera` turns such a camera round (only Fetch, of 91).
- A camera placed inside a shell sees only the shell, so `mounted` moves it in front.

Two reviews of this and the block found 20-odd things, and all but two are fixed. Left alone: on robots with many joints a repeating program jumps up to 3 degrees in the browser where it starts over, because facing the tag begins from wherever the joints are; and `camera.py` is in every export, for people's own programs.

Not handled: parts of the robot or the block hiding the tag (in the browser it then still "sees" it), and a real camera's driver. Next idea: go to what it found, or pick the block up where a tag says it is.

Gazebo with a camera needs `ros-jazzy-apriltag-ros` and, in a container without a screen, software EGL (`libegl-mesa0`, `LIBGL_ALWAYS_SOFTWARE=1`).

## What was and wasn't checked

| | State |
|---|---|
| App tests, type checks, clicking through the built app | Pass |
| The 4 presets in Gazebo, with every snippet | Run again after the change to driving: all finished and followed |
| 91 library robots in Gazebo | Run once, with their starter program, before driven wheels became balls: all finished, and followed except Fetch's head, see above. Only Fetch was run again after that |
| RViz's and Gazebo's windows | Opened once each on a made-up screen, for the arm and the rover (Gazebo: the arm only). Both show the robot moving |
| Library report | Rebuilt on 2 January after the redesign: no differences |
| Ordinary Ubuntu install, real robot, speed on a real graphics card | Never tried. Ctrl-C in a real terminal not since `robot.py` changed |

## Running Gazebo

ROS isn't in a fresh cloud container. The last session used micromamba with the `robostack-jazzy` and `conda-forge` channels: `ros-jazzy-ros-base`, `ros-jazzy-ros2-control`, `ros-jazzy-ros2-controllers`, `ros-jazzy-gz-ros2-control`, `ros-jazzy-ros-gz-sim`, `ros-jazzy-ros-gz-bridge`, `ros-jazzy-rviz2`, `colcon-common-extensions`. That environment also needed abseil 2605 libraries on `LD_LIBRARY_PATH`. The list was tried from scratch and works; the abseil step wasn't needed this time.

With ROS ready in the shell, from `web/`:

```bash
bash tests/gazebo/run.sh arm pan_tilt slide_gripper rover   # presets: every snippet, full speed
bash tests/gazebo/run.sh fetch                              # library robots need `npm run library` first, for their files
```

It prints whether each program finished and whether the joints followed. Look at both.

## Mistakes to not repeat

- **Calling something fixed after testing the easy cases.** The runaway joint was declared fixed after the four presets and 21 library robots. Fetch failed a few minutes later.
- **Reading "finished" as "worked".** One robot passed without moving, and Fetch passed with its head 21 degrees off.
- **Changing two things between runs.** Starting values and speed limits both changed, so old and new results can't be compared robot by robot.
- **Updating the user's link before looking at the screenshot.** Messages on phones were hidden behind the 3D view for one version.
- **Committing without running the tests** (`d3d72a2`, repaired in the next commit).

## The user's link

https://claude.ai/artifact/UPZz6rrR16nXZeoMyRZASu is private to the user and has the app as of 2 January 2027, with the lessons and the redesign. To update it, publish `web/dist/index.html` as `index.html` to that artifact, keeping its other files: they are the nine robots it carries.
