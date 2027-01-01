# Handoff, 1 January 2027

Work is on branch `claude/wonderful-babbage-al6k54`, which continues `claude/adoring-bell-55fa66`. There is no pull request. Read `CLAUDE.md` (commands, architecture) and `PRODUCT.md` (who it's for, principles, the computer vision idea) first; this file only adds what they don't say. Delete it once it's out of date.

## What the user wants

- A browser tool: open or build any robot, pose it, build a program from snippets, export a ROS 2 project that runs. Very opinionated, for learners and makers, in plain language.
- Product fixes first. Then teaching pages in the style of GeeksforGeeks, one per snippet, opened from inside the app. Later, connecting ready-made computer vision modules (not writing or training them).
- Short, plain replies with one recommendation. They don't know this code. They felt the last session made a lot of mistakes.

## Joints that stray in Gazebo: cause found, full check still running

Three causes, each tested alone on Fetch or read in the code:

- **Swinging.** Gazebo's position control asks for speed = 50 x error. A weak motor (Fetch's head) can't brake in time and swings on without end once the turning base knocks it. With a head motor 100 times stronger, the error fell from 0.38 to 0.001. A busy computer makes the knocks harder: 1.58.
- **Stuck on an end stop.** Joints sag when the robot is put down (Fetch's torso: 17 mm). DART, Gazebo's physics, skips the motor in steps where a limit stops the joint, so a motor under about 1.5 times the load never lifts off. Allowing 2 mm of sag failed, 20 mm worked.
- **Speed limits.** DART skips the motor there too (`JointConstraint::update`, read in 6.19.5).

The fix: Gazebo's joints take speeds (`config/gazebo.yaml`) and have more room past their limits. Fetch's head now peaks at 0.11, or 0.13 on an overloaded computer, and settles. That is still over the test's 0.1: its motor is barely strong enough for fast turns.

**When this was committed, 14 of 95 robots and presets had been run with the fix. All 14 finished and followed.** Finish with `JOBS=3 SECONDS_EACH=420 bash tests/gazebo/run.sh`.

## What was and wasn't checked

| | State |
|---|---|
| App tests, type checks, clicking through the built app | Pass with the fix |
| Library and presets in Gazebo with the fix | 14 of 95 so far, see above. The rows below are from before it |
| 91 library robots in Gazebo, before `b49a4a6` | 89 finished. Robotiq 2F-85 stopped because its controller was out of sight for an instant; it finished once after `a5ed915`. PR2 ran out of time at 150 s |
| The same with `b49a4a6` | Only 26 run, then stopped. 25 finished and followed within 0.1; Fetch failed. The other 65 were never run with it |
| PR2 as exported now | Never seen to finish. Needs `SECONDS_EACH=420` |
| Library report | Out of date: `stance.ts` and the export changed since. Rebuild it on an idle machine and read the diff |
| Ordinary Ubuntu install, real robot | Never tried |

The 89 counts programs that *finished*. Nobody checked those runs for joints that strayed.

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
- **Reading "finished" as "worked".** One robot passed without moving, and Fetch passes with its head 21 degrees off.
- **Changing two things between runs.** Starting values and speed limits both changed, so old and new results can't be compared robot by robot.
- **Updating the user's link before looking at the screenshot.** Messages on phones were hidden behind the 3D view for one version.
- **Committing without running the tests** (`d3d72a2`, repaired in the next commit).

## The user's link

https://claude.ai/artifact/UPZz6rrR16nXZeoMyRZASu is private to the user and has the app as of `98451dd`. To update it, publish `web/dist/index.html` as `index.html` to that artifact, keeping its other files: they are the nine robots it carries.

## Waiting for the user's answer

1. Delete the unused older previews `preview_plotly.py` and `preview_mpl.py`? Recommended: yes.
2. Add objects to pick up in Gazebo? "Pick up and put down" closes on nothing today. Recommended: yes, before computer vision, after the open problem above.
