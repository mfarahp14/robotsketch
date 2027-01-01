# Handoff, 1 January 2027

Work is on branch `claude/adoring-bell-55fa66`. There is no pull request. Read `CLAUDE.md` (commands, architecture) and `PRODUCT.md` (who it's for, principles, the computer vision idea) first; this file only adds what they don't say. Delete it once it's out of date.

## What the user wants

- A browser tool: open or build any robot, pose it, build a program from snippets, export a ROS 2 project that runs. Very opinionated, for learners and makers, in plain language.
- Product fixes first. Then teaching pages in the style of GeeksforGeeks, one per snippet, opened from inside the app. Later, connecting ready-made computer vision modules (not writing or training them).
- Short, plain replies with one recommendation. They don't know this code. They felt the last session made a lot of mistakes.

## Open problem: joints that stray in Gazebo

**Not solved, although the user was first told it was.**

A joint can leave its target during a move. Sometimes the program then stops ("should be at 9 degrees, but is at 68.7"); sometimes the joint comes back and the program finishes as if nothing happened.

- Pan-tilt preset, every snippet at full speed, with the real speed limits: `tilt` followed its target to 36 degrees, then coasted to its end stop. Seen once.
- Commit `b49a4a6` therefore removes speed limits from Gazebo's copy of the robot (`Gazebo.describe` in `web/src/ros/motors.py`). All four presets then followed within 0.02 (rad or m).
- Fetch still failed once with that change: `head_pan_joint` was 2.14 rad off while the base was driving, then the next move failed, with the torso not lifting either.
- Same Fetch project, three runs each: all six finished. The head strayed about 1.0 rad with the old rule and 0.37 with the new one. So the change helps, and something else is also wrong.

The cause is unknown. Two guesses, neither tested: Fetch's head motor is weak (effort 0.32) and the turning base swings it; or a busy computer makes it worse, since the failure came with three simulations running and the calm runs had two. The torso also refused to lift on PR2 with its 0.013 m/s limit, and the reason was never found. Comments in `motors.py` and `CLAUDE.md` say a joint that touches its speed limit ignores its motor: that is a reading of what was seen, not something confirmed in Gazebo's code.

Next: reproduce with `run.sh` (below), then test one guess at a time.

## What was and wasn't checked

| | State |
|---|---|
| App tests, type checks, clicking through the built app | Pass on the last commit |
| 91 library robots in Gazebo, before `b49a4a6` | 89 finished. Robotiq 2F-85 stopped because its controller was out of sight for an instant; it finished once after `a5ed915`. PR2 ran out of time at 150 s |
| The same with `b49a4a6` | Only 26 run, then stopped. 25 finished and followed within 0.1; Fetch failed. **The other 65 are untested with the code as it is now** |
| PR2 as exported now | Never seen to finish. Needs `SECONDS_EACH=420` |
| Library report | Out of date: `stance.ts` and the export changed since. Rebuild it on an idle machine and read the diff |
| Ordinary Ubuntu install, real robot | Never tried |

The 89 counts programs that *finished*. Nobody checked those runs for joints that strayed.

## Running Gazebo

ROS isn't in a fresh cloud container. The last session used micromamba with the `robostack-jazzy` and `conda-forge` channels: `ros-jazzy-ros-base`, `ros-jazzy-ros2-control`, `ros-jazzy-ros2-controllers`, `ros-jazzy-gz-ros2-control`, `ros-jazzy-ros-gz-sim`, `ros-jazzy-ros-gz-bridge`, `ros-jazzy-rviz2`, `colcon-common-extensions`. That environment also needed abseil 2605 libraries on `LD_LIBRARY_PATH`. This list was written down afterwards and not tried from scratch.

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
