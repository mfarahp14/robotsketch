# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pip install -e .            # package is robot-sketch, import name is robot_sketch (src layout)
python examples/demo.py     # Dash preview at http://127.0.0.1:8050; blocks until interrupted
hatch run types:check       # mypy over src/robot_sketch and tests
hatch build                 # version comes from src/robot_sketch/__about__.py
```

`pytest tests` runs the tests (install pytest yourself); one test: `pytest tests/test_core.py::test_joints_move_by_name`. No linter is configured.

Browser app (run in `web/`):

```bash
npm run dev
npm run build                          # type-checks, then writes one self-contained dist/index.html
npm test                               # needs python3: runs the exported Python
npm run build && npm run test:browser   # clicks through the built app; needs Playwright with Chromium
npx vitest run tests/ros.test.ts -t arm   # one file, filtered by test name
```

## Keeping the code healthy

- After a large feature, or several changes to the same files, and before calling the work finished: run `/code-review` on what changed since the last review, then `/improve-codebase-architecture` on the parts that changed most. Fix what is clearly right and ask about the rest. Not after small fixes.
- `PRODUCT.md` says who the app is for and which principles win when two ideas conflict.
- `DESIGN.md` says how the app looks and why. Read it before changing anything people see, and change it with the look.
- GitHub runs the tests on every push (`.github/workflows/tests.yml`). It can't run Gazebo, so that stays a check by hand.

## Browser app (`web/`)

Independent of the Python package; `tests/fk-fixture.json` holds reference positions computed with it.

- **A URDF string is the only robot format.** Presets (`presets.ts`) generate URDF text from their variables and imports bring it; `parseUrdf` in `robot.ts` turns either into a `Robot`. Nothing downstream may depend on which preset was used.
- **Units:** `Robot` and `Positions` use radians and metres. Snippet values, saved poses and the exported Python API use degrees and metres. Convert with `toShown`/`fromShown`; use `tidyShown` to round without leaving a joint's limits.
- **Check-up** (`checkup.ts`): `checkUp` is pure, and each fix returns an edited URDF string. Size fixes run first because weights and collision shapes are worked out from sizes. Fixes that could be wrong for some robots are marked `judgement` and stay out of "fix all". Presets must come out clean (tested). Thresholds were checked against Gazebo's own URDF reader (`gz sdf -p`).
- **Adding a snippet:** write one file in `src/snippets/` and list it in `index.ts`. Its `plan()` (browser) and `python.source` (robot) must produce the same moves; `ros.test.ts` runs the exported Python against a recorder and compares them for every listed snippet. Its `lesson` is the teaching page people open from the program tab.
- **Lessons** (`lesson.ts`, drawn by `tabs/lesson.ts`): an `Example` is a short program with a player of its own, on the open robot if it can do it and on a borrowed starting robot if not. It never touches the person's program or undo. The moves in words, the Python call and the line that lights up are worked out, not written, so a lesson only holds what can't be. `lessons.test.ts` plays every example and every task on all starting robots and a few awkward ones. `#learn-sweep` in the address opens one.
- **Motion rules exist twice on purpose:** `motion.ts` and `ros/motion.py` both stretch moves that exceed speed limits. The same test keeps them equal. Snippets only ever call `move_to`, `drive`, `turn`, `sees_tag` and `face_tag`; they don't talk to motors.
- **Library** (`library.ts`): `src/library.json` lists real robots at pinned commits; the browser fetches their files from GitHub when one is opened. Never edit the list by hand: `npm run library -- <checkout of robot-descriptions/robot_descriptions.py>` rebuilds it, keeping only robots that pass import, check-up and export, and writes `library/report.md`. Then `npm run library:pictures` redraws `library.webp`, whose order follows the list, and `presets.webp` (`-- starters` draws only that one). Do the same after changing how robots look in the 3D view. Use it as a regression test: after changing `robot.ts`, `checkup.ts`, `stance.ts`, `wheels.ts` or the export, rebuild and read the diff of the report. `npm run library:here -- <ids>` copies a few robots beside the built page, for hosts that block GitHub (Claude artifacts). Downloads are cached in `library/.cache` (2 GB, ignored by git).
- **Wheels** (`wheels.ts`): `findWheels` works out from shapes which continuous joints the robot drives on, or returns the reason it can't (which the panel shows). Only side-by-side wheels rolling along x; not steered or sideways-rolling ones. Snippet moves may have `distance` (metres) or `turn` (degrees, left). The export gives them velocity motors and ROS's `diff_drive_controller`, and flips the axis of wheels listed in `backwards`, because that controller needs them all to turn the same way. Driven wheels collide as balls, because a flat wheel touches the floor at its edge and then turns come out too wide. `robot.py` corrects by the distance the wheels counted, and a drive or turn is done once the robot has stayed near its goal (`SETTLED`).
- **Block** (`block.ts`): what a program with “Pick up and put down” picks up, in the 3D view and in Gazebo (`things/*.sdf`), or the reason there's none, which the step shows. A snippet's `holds` says which of its moves close and let go. The block is only a little wider than the gripper closes, so that the joint gets within its `goal` and `move_to` counts as done; `PRESS` must stay below those goals. It's made of boxes around parts, so a hooked finger may get no block. Whatever it promises has to be tried: `run.sh slide_gripper panda_carry pincers` says how far the block went along (`tests/carry.ts`).
- **Seeing** (`sight.ts`): where the robot's camera is, whether the tag (an AprilTag) is in its picture, and which joints turn to face it. A snippet with `seeks` reacts: its `plan` gets the robot's position so far (`Moment`) and asks `ctx.sight`, and a move that `ends` stops the program when nothing was found (`session.lost`). `ros/camera.py` does the same sums in Python and `sight.test.ts` keeps the two equal. Stop and look, rather than look while moving: that is what makes the browser and the robot agree. Pretend motors work out what they'd see; in Gazebo a real detector reads real pictures and isn't told where the tag is. The detector needs `decimate: 1.0`, or it misses tags beyond about 1.5 m. `lookout.ts` draws the tag, the lines from the camera and its picture; `ros/tag.ts` makes the tag's files. `run.sh pan_tilt rover arm_camera` says where in the picture the tag ended up.
- **Player** (`player.ts`): what time it is, joint positions and the robot's place while playing. Never draws.
- **Drawing:** `drawing.ts` is how the 3D view looks (flat paint, ink lines, hatched shadows, the blue trail) and knows nothing about robots; `viewer.ts` puts the robot in it, and only draws a picture when something asks for one. What gets drawn is worked out in modules that don't draw, so that `drawing.test.ts` can check it: the line each hand makes, and where it's dashed or swells (`trace.ts`), poses as stick figures (`stick.ts`), sizes and ranges written on the robot (`marks.ts`, drawn by `annotate.ts`), and the paper that suits a robot (`paper.ts`), which the whole page takes its colour from (`--paper`).
- **Reach** (`reach.ts`): joint positions that bring a point on a part to a target, staying close to where the joints are now. The direction buttons on the poses tab use it, and so does the crouch that robots on legs start with. It only follows small steps: a target on the far side of the robot may not be found in one go.
- **ROS export** (`src/ros/`): the `.py`, `.sh` and `.rviz` files are the real exported files, with `__PACKAGE__`-style placeholders filled by `export.ts`. Imported URDFs are edited in place, not rebuilt, so unknown tags survive. `my_program.py` is created by `start.sh` and must never be in the zip, so re-exporting can't overwrite the user's code.
- **Motors** live only in `ros/motors.py`: each kind (pretend, Gazebo) says which driver it uses, how to start, and which ROS packages it needs. Add real motors there. Gazebo's physics skips a joint's motor while a limit is stopping the joint, so there joints get wider ranges and no speed limits. Its joints are told how fast to go (`config/gazebo.yaml`), because Gazebo's own position control made weak motors swing around their targets. Gazebo is started directly as a separate simulator and window; `ros_gz_sim`'s launch file left it running after shutdown, and starting both together could hang. The program starts only after the controllers are active.
- **Failures** reach the user through `report.py`: the first problem is written to a file that `start.sh` prints last. Exported programs name each step with `robot.step(...)` so the message can say which one failed.
- **Weights and standing** (`stance.ts`): the strength each joint needs (`hold` against gravity, `move` to start and stop as well), found by searching for its hardest pose; whether the base is held still (two-legged robots are, since nothing here balances them); how high to put the robot; and which parts a pose pushes through the floor. The strength check doesn't count a legged robot carrying its own body. `urdf-edit.ts` is the one place that edits URDF text.
- **What Gazebo refuses** is handled in two places. Mistakes in the robot are check-up findings (impossible or needle-thin inertia, friction above the motor's strength, a joint named like a link). Things only the simulator minds are changed in the export: plugins for the old Gazebo are dropped, and collision files without surface directions are rewritten as STL (`collidable` in `meshes.ts`).
- The vitest suite can't run ROS. After changing anything in `src/ros/`, run `bash tests/gazebo/run.sh <ids>` with ROS 2 Jazzy ready (it also says whether the joints followed their targets and how far from the right place a driving robot ended, neither of which a finished program proves), and press Ctrl-C in a real terminal at least once.
- **Session** (`session.ts`): owns the open robot, its 3D files, undo history, fixes and the saved copy, and never draws. Every edit goes through it, and it returns a `Change` that tells the view what to refresh. 3D files are kept per import, so undo finds the right ones. A change to what gets saved must still open older saves: `repair` fills gaps with defaults, so test that in `session.test.ts`.
- **UI**: `main.ts` puts the page together (tabs, redrawing, undo, dropped files) and each tab draws its own panel in `src/tabs/`, one per stage (robot, poses, program, export). Tabs reach everything else through `App` (`tabs/app.ts`), pass edits to the session, and share only small pieces such as `answers.ts` (the form for a step) and `lessonLink`. What the 3D view and the play bar (`playbar.ts`) show is an `Act`: the person's own work, or the example of the lesson that's open while that waits (`stage.ts`, which also plays it). Building blocks are in `dom.ts`, and every icon is a line in `icons.ts` or, for a snippet, in its file. Exact values get a `stepper` (hold, tap or type), or a plain box in the form of a step, not a slider, and dragging in the 3D view only turns it; sliders are left for rough values (playback, top speed). `app.follow` applies the returned `Change`. Each change redraws the whole panel. Controls need stable ids because focus is restored by id. `session.tryOut` shows an edit while a slider is dragged, without an undo step.

Snippets move only joints with limits that don't mimic another, and wheels. Other continuous joints are shown but not driven.

## Python package architecture

The public API (`__init__.py`) is `SerialChain`, `R`, `P`, `Point` and `preview`. Users declare a serial robot in its **home pose, in world coordinates**: each joint is `R`/`P` with an axis and a position, where positions may be numbers or symbolic strings (`"l1"`, `"pi/2"`). No DH parameters are involved.

### `core.py`: kinematics, no plotting

- **Two kinds of symbols.** `q_syms` are joint variables (auto-named by joint position, `q1`, `q2`, ..., or set with `q=`). `design_syms` are every other free symbol found in joint positions and `ee_at`, natural-sorted. Unspecified design values default to 0.3, unspecified joints to 0.
- **Symbols are matched by name.** Every symbol that comes in is rebuilt with `real=True`, because SymPy treats `Symbol("l1")` and `Symbol("l1", real=True)` as different. Do the same wherever a symbol or key enters.
- **Frame convention.** Each joint frame's local +Z is the joint axis, so all motion is a rotation about or translation along local +Z. FK is the product of `T_parent_to_joint_home[i] @ motion(q_i)`, then the EE point expressed in the last joint frame.
- **Compiled design cache.** Home transforms depend only on design values and are cached in `_compiled` until those change. Changing `q` is therefore cheap; changing a design value recompiles.
- **The FK loop is repeated** in `fk_points`, `fk_transforms`, `fk_ee_batch`, `fk_ee_symbolic`, `SceneComputer.compute` and `reachable_cloud_batched`. A change to joint types or motion conventions must be made in all of them.
- Symbolic FK and the Jacobian are built lazily and cached; the Jacobian is position-only (3 x dof). `jacobian_symbolic(simplify=...)` is ignored once a result is cached.

### Previews

`preview_plotly_modular.py` is the live `preview`. It uses `preview_scene.py` (joint geometry for a configuration), `preview_plotly_geom.py` (mesh/arrow primitives), `preview_workspace.py` (sampled reachable workspace) and `preview_dash_controls.py` (sliders and layout).

- **Units:** core always uses radians. The Dash previews take and show revolute values in degrees (`init_q`, `revolute_range_deg`) and convert in `SceneComputer.q_ui_to_internal`.
- **Trace order matters:** Dash updates use `Patch` with fixed indices into `fig.data` (per revolute joint: one cylinder plus four direction traces if `show_joint_direction`; then home, current, EE, optional task, workspace). Adding or reordering traces means updating both the initial fill and `_update_graph`.
- The workspace is drawn as a convex hull, so it hides holes and concavities. Without SciPy it falls back to a point cloud. It is recomputed only when a design slider moves while the toggle is on.
