# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pip install -e .            # package is robot-sketch, import name is robot_sketch (src layout)
python examples/demo.py     # Dash preview at http://127.0.0.1:8050; blocks until interrupted
hatch run types:check       # mypy over src/robot_sketch and tests (currently reports existing errors)
hatch build                 # version comes from src/robot_sketch/__about__.py
```

`tests/` contains only an empty package: there are no tests yet, and no test runner or linter is configured. With pytest installed, a single test would be `pytest tests/test_x.py::test_name`.

## Architecture

The public API (`__init__.py`) is `SerialChain`, `R`, `P`, `Point` and `preview`. Users declare a serial robot in its **home pose, in world coordinates**: each joint is `R`/`P` with an axis and a position, where positions may be numbers or symbolic strings (`"l1"`, `"pi/2"`). No DH parameters are involved.

### `core.py`: kinematics, no plotting

- **Two kinds of symbols.** `q_syms` are joint variables (auto-named by joint position, `q1`, `q2`, ..., or set with `q=`). `design_syms` are every other free symbol found in joint positions and `ee_at`, natural-sorted. Unspecified design values default to 0.3, unspecified joints to 0.
- **Frame convention.** Each joint frame's local +Z is the joint axis, so all motion is a rotation about or translation along local +Z. FK is the product of `T_parent_to_joint_home[i] @ motion(q_i)`, then the EE point expressed in the last joint frame.
- **Compiled design cache.** Home transforms depend only on design values and are cached in `_compiled` until those change. Changing `q` is therefore cheap; changing a design value recompiles.
- **The FK loop is repeated** in `fk_points`, `fk_transforms`, `fk_ee_batch`, `fk_ee_symbolic`, `SceneComputer.compute` and `reachable_cloud_batched`. A change to joint types or motion conventions must be made in all of them (and in legacy `preview_plotly.py`).
- Symbolic FK and the Jacobian are built lazily and cached; the Jacobian is position-only (3 x dof). `jacobian_symbolic(simplify=...)` is ignored once a result is cached.

### Previews

`preview_plotly_modular.py` is the live `preview`. It uses `preview_scene.py` (joint geometry for a configuration), `preview_plotly_geom.py` (mesh/arrow primitives), `preview_workspace.py` (sampled reachable workspace) and `preview_dash_controls.py` (sliders and layout). `preview_plotly.py` is the older monolithic version it was refactored from, and `preview_mpl.py` is a Matplotlib alternative; neither is exported.

- **Units:** core always uses radians. The Dash previews take and show revolute values in degrees (`init_q`, `revolute_range_deg`) and convert in `SceneComputer.q_ui_to_internal`. The Matplotlib preview uses radians throughout.
- **Trace order matters:** Dash updates use `Patch` with fixed indices into `fig.data` (per revolute joint: one cylinder plus four direction traces if `show_joint_direction`; then home, current, EE, optional task, workspace). Adding or reordering traces means updating both the initial fill and `_update_graph`.
- The workspace is drawn as a convex hull, so it hides holes and concavities. Without SciPy it falls back to a point cloud. It is recomputed only when a design slider moves while the toggle is on.

## Known bug

Design values given with **string keys are silently ignored** (`init_design={"l1": 0.4}`, `fk_points({"l1": 0.4})`), leaving the 0.3 default. `_parse_scalar` creates symbols without assumptions, while lookups build `Symbol(name, real=True)`, and SymPy treats those as different symbols. Use the symbols from `chain.design_syms` as keys until this is fixed. Joint variables are unaffected, since they are created with `real=True`.
