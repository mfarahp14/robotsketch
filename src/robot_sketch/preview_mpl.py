# preview_mpl.py
# Matplotlib preview UI for robot_sketch.SerialChain.

from __future__ import annotations

from typing import Dict, List, Optional, Tuple, Union

import numpy as np
import sympy as sp
import matplotlib.pyplot as plt
from matplotlib.widgets import Slider, CheckButtons
from mpl_toolkits.mplot3d import Axes3D  # noqa: F401

from .core import Point, SerialChain


def preview(
    chain: SerialChain,
    task: Optional[Point] = None,
    init_design: Optional[Dict[Union[str, sp.Symbol], float]] = None,
    init_q: Optional[Dict[Union[str, sp.Symbol], float]] = None,
    design_range: Tuple[float, float] = (0.05, 1.5),
    revolute_range: Tuple[float, float] = (-np.pi, np.pi),
    prismatic_range: Tuple[float, float] = (-0.5, 0.5),
    show_q_by_default: bool = False,
):
    # Initialize values
    design_map: Dict[sp.Symbol, float] = {s: 0.3 for s in chain.design_syms}
    if init_design:
        for k, v in init_design.items():
            s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
            if s in design_map:
                design_map[s] = float(v)

    q_map: Dict[sp.Symbol, float] = {s: 0.0 for s in chain.q_syms}
    if init_q:
        for k, v in init_q.items():
            s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
            if s in q_map:
                q_map[s] = float(v)

    t = task.as_array() if task is not None else None

    # Figure
    fig = plt.figure(figsize=(9, 6))
    ax = fig.add_subplot(111, projection="3d")
    plt.subplots_adjust(left=0.1, bottom=0.30)

    pts = chain.fk_points(design_map, q_map, include_ee=True)
    (line,) = ax.plot(pts[:, 0], pts[:, 1], pts[:, 2], marker="o")
    ee_sc = ax.scatter([pts[-1, 0]], [pts[-1, 1]], [pts[-1, 2]], s=40)
    if t is not None:
        ax.scatter([t[0]], [t[1]], [t[2]], marker="x", s=80)

    info = ax.text2D(0.02, 0.98, "", transform=ax.transAxes)

    def autoscale_from_points(pts_now: np.ndarray):
        max_norm = float(np.max(np.linalg.norm(pts_now, axis=1)))
        if t is not None:
            max_norm = max(max_norm, float(np.linalg.norm(t)))
        lim = 1.2 * max(0.5, max_norm)
        ax.set_xlim(-lim, lim)
        ax.set_ylim(-lim, lim)
        ax.set_zlim(-lim, lim)
        ax.set_xlabel("X")
        ax.set_ylabel("Y")
        ax.set_zlabel("Z")

    autoscale_from_points(pts)

    # Slider layout mitigation
    total_sliders = len(chain.design_syms) + len(chain.q_syms)
    dy = 0.04
    if total_sliders > 10:
        dy = max(0.02, 0.40 / total_sliders)
    y0 = 0.24

    sliders_design: List[Tuple[sp.Symbol, Slider]] = []
    sliders_q: List[Tuple[sp.Symbol, Slider]] = []

    # Design sliders
    for i, sym in enumerate(chain.design_syms):
        a = plt.axes([0.1, y0 - i * dy, 0.75, 0.03])
        sld = Slider(a, sym.name, design_range[0], design_range[1], valinit=design_map[sym])
        sliders_design.append((sym, sld))

    # Q sliders (auto-range by joint kind)
    # NOTE: We need joint kinds; chain keeps them internally, so we use a small duck-typed access.
    # If you prefer stricter design, add a public `joint_kinds` property to SerialChain.
    joint_kinds = [jd.kind for jd in chain._joints_def]  # type: ignore[attr-defined]

    q_start = y0 - len(chain.design_syms) * dy - 0.02
    for j, (sym, kind) in enumerate(zip(chain.q_syms, joint_kinds)):
        a = plt.axes([0.1, q_start - j * dy, 0.75, 0.03])
        lo, hi = revolute_range if kind == "R" else prismatic_range
        sld = Slider(a, sym.name, lo, hi, valinit=q_map[sym])
        sliders_q.append((sym, sld))
        a.set_visible(show_q_by_default)

    # Toggle q sliders
    cb_ax = plt.axes([0.87, 0.06, 0.1, 0.08])
    cb = CheckButtons(cb_ax, ["show q"], [show_q_by_default])

    def set_q_visible(vis: bool):
        for _, sld in sliders_q:
            sld.ax.set_visible(vis)
        fig.canvas.draw_idle()

    cb.on_clicked(lambda _label: set_q_visible(cb.get_status()[0]))

    def update(_=None):
        for sym, sld in sliders_design:
            design_map[sym] = float(sld.val)
        for sym, sld in sliders_q:
            q_map[sym] = float(sld.val)

        pts2 = chain.fk_points(design_map, q_map, include_ee=True)

        line.set_data(pts2[:, 0], pts2[:, 1])
        line.set_3d_properties(pts2[:, 2])
        ee_sc._offsets3d = ([pts2[-1, 0]], [pts2[-1, 1]], [pts2[-1, 2]])

        msg = f"EE: ({pts2[-1,0]:.3f}, {pts2[-1,1]:.3f}, {pts2[-1,2]:.3f})"
        if t is not None:
            msg += f"   |   dist(task): {float(np.linalg.norm(pts2[-1] - t)):.4f}"
        info.set_text(msg)

        autoscale_from_points(pts2)
        fig.canvas.draw_idle()

    for _, sld in sliders_design:
        sld.on_changed(update)
    for _, sld in sliders_q:
        sld.on_changed(update)

    update()
    plt.show()
