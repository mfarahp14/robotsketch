# Handoff, 2 January 2027

Work is on branch `claude/sleepy-keller-arno4l`, which continues `claude/wonderful-babbage-al6k54`. The user deleted their earlier chats, so this file and the commits are all that's left of them. There is no pull request. Read `CLAUDE.md` (commands, architecture) and `PRODUCT.md` (who it's for, principles, the computer vision idea) first; this file only adds what they don't say. Delete it once it's out of date.

## What the user wants

- A browser tool: open or build any robot, pose it, build a program from snippets, export a ROS 2 project that runs. Very opinionated, for learners and makers, in plain language.
- Product fixes first. Then teaching pages in the style of GeeksforGeeks, one per snippet, opened from inside the app. Later, connecting ready-made computer vision modules (not writing or training them).
- Short, plain replies with one recommendation. They don't know this code. They felt the last session made a lot of mistakes.

## Joints that strayed in Gazebo: solved, except that Fetch's neck is weak

Three causes, each tested alone on Fetch or read in the code:

- **Swinging.** Gazebo's position control asks for speed = 50 x error. A weak motor (Fetch's head) can't brake in time and swings on without end once the turning base knocks it. With a head motor 100 times stronger, the error fell from 0.38 to 0.001. A busy computer makes the knocks harder: 1.58.
- **Stuck on an end stop.** Joints sag when the robot is put down (Fetch's torso: 17 mm). DART, Gazebo's physics, skips the motor in steps where a limit stops the joint, so a motor under about 1.5 times the load never lifts off. Allowing 2 mm of sag failed, 20 mm worked.
- **Speed limits.** DART skips the motor there too (`JointConstraint::update`, read in 6.19.5).

The fix: Gazebo's joints take speeds (`config/gazebo.yaml`) and have more room past their limits. Fetch's head now peaks at 0.11 to 0.14, also on an overloaded computer, and settles. That is still over the test's 0.1: its motor is barely strong enough for fast turns.

All 91 library robots and 4 presets were run once with the fix, three at a time. All 95 finished and 93 followed, PR2 and Robotiq 2F-85 among them. The other two: Fetch's head (0.14), and `rsk`, reported as "hardly moved" because its program only asks for 1 mm, which it does.

## What was and wasn't checked

| | State |
|---|---|
| App tests, type checks, clicking through the built app | Pass with the fix |
| 91 library robots and 4 presets in Gazebo | All finished; joints followed except Fetch's head, see above. Library robots ran their starter program only; Gazebo's window was never opened |
| Library report | Rebuilt on 2 January with the fix: no differences |
| Ordinary Ubuntu install, real robot | Never tried |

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

https://claude.ai/artifact/UPZz6rrR16nXZeoMyRZASu is private to the user and has the app as of `3d83b6a`. To update it, publish `web/dist/index.html` as `index.html` to that artifact, keeping its other files: they are the nine robots it carries.

## Waiting for the user's answer

1. Delete the unused older previews `preview_plotly.py` and `preview_mpl.py`? Recommended: yes.
2. Add objects to pick up in Gazebo? "Pick up and put down" closes on nothing today. Recommended: yes, before computer vision.
