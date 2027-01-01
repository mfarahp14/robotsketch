from __future__ import annotations
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple
import numpy as np
import sympy as sp

from .core import SerialChain, Point, _T, _rot_from_axis_angle
from .preview_plotly_geom import cylinder_mesh, orthonormal_uv, arrowhead_lines


@dataclass
class SceneConfig:
    joint_radius: float = 0.04
    joint_height: float = 0.12
    cyl_n_theta: int = 12
    arc_pts: int = 24
    show_joint_direction: bool = True


class SceneComputer:
    """Computes plotly-friendly geometry for current joint configuration."""

    def __init__(self, chain: SerialChain, joints_def, config: SceneConfig):
        self.chain = chain
        self.joints_def = joints_def
        self.joint_kinds = [jd.kind for jd in joints_def]
        self.cfg = config

    def q_ui_to_internal(self, q_ui: Dict[sp.Symbol, float]) -> Dict[sp.Symbol, float]:
        out: Dict[sp.Symbol, float] = {}
        for jd in self.joints_def:
            s = jd.qsym
            assert s is not None
            v = float(q_ui.get(s, 0.0))
            out[s] = float(np.deg2rad(v)) if jd.kind == "R" else v
        return out

    def compute(
        self,
        design_vals: Dict[sp.Symbol, float],
        q_ui_vals: Dict[sp.Symbol, float],
        *,
        need_home: bool,
    ):
        q_internal = self.q_ui_to_internal(q_ui_vals)

        pts_home = None
        if need_home:
            pts_home = self.chain.fk_points(design_vals, {s: 0.0 for s in self.chain.q_syms}, include_ee=False)

        pts_cur = self.chain.fk_points(design_vals, q_internal, include_ee=True)

        compiled = getattr(self.chain, "_compiled", None)
        if compiled is None:
            self.chain.fk_points(design_vals, {s: 0.0 for s in self.chain.q_syms}, include_ee=True)
            compiled = getattr(self.chain, "_compiled", None)
        assert compiled is not None  # fk_points has just filled it in

        Tcur = np.eye(4, dtype=float)

        cyl_xyz: List[Tuple[np.ndarray, np.ndarray, np.ndarray]] = []
        axis_lines: List[np.ndarray] = []
        axis_heads: List[np.ndarray] = []
        arc_lines: List[np.ndarray] = []
        arc_heads: List[np.ndarray] = []

        for i, jd in enumerate(self.joints_def):
            Tcur = Tcur @ compiled.T_parent_to_joint_home[i]

            origin = Tcur[:3, 3].copy()
            axis_world = Tcur[:3, :3] @ np.array([0.0, 0.0, 1.0], dtype=float)
            na = float(np.linalg.norm(axis_world))
            axis_world = axis_world if na < 1e-12 else (axis_world / na)

            if jd.kind == "R":
                base_center = origin - 0.5 * self.cfg.joint_height * axis_world
                x, y, z, _, _, _ = cylinder_mesh(
                    base_center=base_center,
                    axis_unit=axis_world,
                    radius=self.cfg.joint_radius,
                    height=self.cfg.joint_height,
                    n_theta=self.cfg.cyl_n_theta,
                )
                cyl_xyz.append((np.asarray(x), np.asarray(y), np.asarray(z)))

                if self.cfg.show_joint_direction:
                    L = max(0.06, 0.85 * self.cfg.joint_height)
                    tip = origin + L * axis_world
                    axis_lines.append(np.vstack([origin, tip]))

                    u, v = orthonormal_uv(axis_world)
                    head = arrowhead_lines(
                        tip=tip,
                        direction_unit=axis_world,
                        side1_unit=u,
                        length=max(0.02, 0.22 * self.cfg.joint_height),
                        width=max(0.01, 0.55 * self.cfg.joint_radius),
                    )
                    axis_heads.append(head)

                    r = max(0.06, 2.2 * self.cfg.joint_radius)
                    thetas = np.linspace(0.0, 1.5 * np.pi, self.cfg.arc_pts)
                    arc = np.array([origin + r * (np.cos(th) * u + np.sin(th) * v) for th in thetas], dtype=float)
                    arc_lines.append(arc)

                    th_end = float(thetas[-1])
                    tangent = (-np.sin(th_end) * u + np.cos(th_end) * v)
                    nt = float(np.linalg.norm(tangent))
                    tangent = tangent / nt if nt > 1e-12 else tangent

                    tip2 = arc[-1]
                    head2 = arrowhead_lines(
                        tip=tip2,
                        direction_unit=tangent,
                        side1_unit=axis_world,
                        length=max(0.02, 0.22 * self.cfg.joint_height),
                        width=max(0.01, 0.55 * self.cfg.joint_radius),
                    )
                    arc_heads.append(head2)

            q = float(q_internal[jd.qsym])
            if jd.kind == "R":
                Tcur = Tcur @ _T(_rot_from_axis_angle(np.array([0.0, 0.0, 1.0]), q), np.zeros(3))
            else:
                Tcur = Tcur @ _T(np.eye(3), np.array([0.0, 0.0, q], dtype=float))

        return pts_home, pts_cur, cyl_xyz, axis_lines, axis_heads, arc_lines, arc_heads
