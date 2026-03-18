# preview_plotly.py
# Interactive Plotly preview using Dash (sliders call back into Python FK).
# Performance-focused version:
# - Revolute joints are DEGREE-ONLY in the UI
# - Internally converts degrees -> radians for FK
# - Centered joint cylinders
# - Right-hand-rule indicator: axis arrow (+axis) + CCW arc (+q) using LINE-ARROWHEADS (no Cone traces)
# - Smooth dragging: Dash Patch updates traces in-place
# - Extra smooth: avoid recomputing/repatching "home" unless DESIGN sliders changed
# - Stable camera/grid: fixed axis ranges + uirevision
#
# + Workspace visualization toggle in the Dash UI:
#   - Checkbox turns workspace ON/OFF instantly (no recompute)
#   - Workspace recomputes ONLY when Design sliders change AND workspace is ON
#
# NEW: Workspace is rendered as a "solid" shape via a convex hull Mesh3d (when SciPy is available).
#      If SciPy is not installed, we fall back to the original dot cloud Scatter3d.

from __future__ import annotations

from typing import Dict, Optional, Tuple, Union, List

import numpy as np
import sympy as sp
import plotly.graph_objects as go

from dash import Dash, dcc, html, Input, Output, State, ctx, Patch

from .core import SerialChain, Point, _T, _rot_from_axis_angle

# Optional SciPy convex hull (for solid workspace mesh)
try:
    from scipy.spatial import ConvexHull  # type: ignore
    _HAVE_SCIPY = True
except Exception:
    ConvexHull = None  # type: ignore
    _HAVE_SCIPY = False


# -----------------------------
# Reachable workspace (fast batched FK)
# -----------------------------

def _normalize_sym_map(m: Optional[Dict[Union[str, sp.Symbol], float]]) -> Dict[sp.Symbol, float]:
    out: Dict[sp.Symbol, float] = {}
    if not m:
        return out
    for k, v in m.items():
        s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
        out[s] = float(v)
    return out


def _reachable_cloud_batched(
    chain: SerialChain,
    design_vals: Dict[Union[str, sp.Symbol], float],
    *,
    n_samples: int,
    revolute_range_deg: Tuple[float, float],
    prismatic_range: Tuple[float, float],
    seed: Optional[int] = 0,
) -> np.ndarray:
    """
    Returns (n_samples, 3) EE positions in BASE frame (approx reachable workspace).

    Key performance properties:
      - Vectorized over samples (one loop over joints, no Python loop over samples)
      - Reuses SerialChain compiled design cache (updated when design changes)
    """
    if n_samples <= 0:
        return np.zeros((0, 3), dtype=float)

    rng = np.random.default_rng(seed)

    # Ensure compiled design is current for design_vals (triggers compile + cache)
    dmap = _normalize_sym_map(design_vals)
    chain.fk_points(dmap, {s: 0.0 for s in chain.q_syms}, include_ee=True)

    compiled = chain._compiled  # type: ignore[attr-defined]
    if compiled is None:
        raise RuntimeError("SerialChain compiled design is missing; FK compile failed.")

    joints_def = chain._joints_def  # type: ignore[attr-defined]
    n_j = len(joints_def)

    # Sample q (internal units: radians for R, meters for P)
    q = np.zeros((n_samples, n_j), dtype=float)
    rlo, rhi = revolute_range_deg
    plo, phi = prismatic_range

    for i, jd in enumerate(joints_def):
        if jd.kind == "R":
            q[:, i] = np.deg2rad(rng.uniform(rlo, rhi, size=n_samples))
        else:
            q[:, i] = rng.uniform(plo, phi, size=n_samples)

    # Batched transform for all samples: (N,4,4)
    T = np.repeat(np.eye(4, dtype=float)[None, :, :], n_samples, axis=0)
    A_list = compiled.T_parent_to_joint_home  # list of (4,4)

    for i, jd in enumerate(joints_def):
        A = A_list[i]
        T = np.einsum("nij,jk->nik", T, A)  # T = T @ A

        qi = q[:, i]
        if jd.kind == "R":
            c = np.cos(qi)
            s = np.sin(qi)
            M = np.zeros((n_samples, 4, 4), dtype=float)
            M[:, 0, 0] = c
            M[:, 0, 1] = -s
            M[:, 1, 0] = s
            M[:, 1, 1] = c
            M[:, 2, 2] = 1.0
            M[:, 3, 3] = 1.0
        else:
            M = np.repeat(np.eye(4, dtype=float)[None, :, :], n_samples, axis=0)
            M[:, 2, 3] = qi  # translate along local +Z

        T = np.einsum("nij,njk->nik", T, M)  # T = T @ M

    # Apply EE point in last joint frame at home: p = R*p0 + t
    p0 = compiled.p_ee_in_last_home.reshape(3, 1)  # (3,1)
    R = T[:, :3, :3]
    t = T[:, :3, 3]
    p = (R @ p0).reshape(n_samples, 3) + t
    return p


def _workspace_mesh_from_points(points: np.ndarray):
    """
    Build a convex hull Mesh3d from sampled workspace points.
    Returns (x, y, z, i, j, k) or None.

    If SciPy is unavailable or hull fails, returns None.
    """
    if (not _HAVE_SCIPY) or points is None or points.shape[0] < 4:
        return None
    try:
        hull = ConvexHull(points)
        faces = hull.simplices  # (F,3) indices into points
        x = points[:, 0]
        y = points[:, 1]
        z = points[:, 2]
        i = faces[:, 0]
        j = faces[:, 1]
        k = faces[:, 2]
        return x, y, z, i, j, k
    except Exception:
        return None


# -----------------------------
# Plotly helpers
# -----------------------------

def _cylinder_mesh(
    base_center: np.ndarray,
    axis_unit: np.ndarray,
    radius: float = 0.04,
    height: float = 0.12,
    n_theta: int = 12,  # lower = faster
):
    """Build a cylinder side-surface mesh for Plotly Mesh3d."""
    a = np.array(axis_unit, dtype=float)
    n = float(np.linalg.norm(a))
    a = np.array([0.0, 0.0, 1.0], dtype=float) if n < 1e-12 else (a / n)

    tmp = np.array([1.0, 0.0, 0.0], dtype=float)
    if abs(float(np.dot(a, tmp))) > 0.9:
        tmp = np.array([0.0, 1.0, 0.0], dtype=float)

    u = np.cross(a, tmp)
    u /= np.linalg.norm(u)
    v = np.cross(a, u)
    v /= np.linalg.norm(v)

    thetas = np.linspace(0.0, 2.0 * np.pi, n_theta, endpoint=False)
    top_center = base_center + height * a

    base_ring = []
    top_ring = []
    for th in thetas:
        circle = radius * (np.cos(th) * u + np.sin(th) * v)
        base_ring.append(base_center + circle)
        top_ring.append(top_center + circle)

    verts = np.vstack([np.array(base_ring), np.array(top_ring)])  # (2*n_theta, 3)

    I: List[int] = []
    J: List[int] = []
    K: List[int] = []
    n = n_theta
    for t in range(n):
        t2 = (t + 1) % n
        b0, b1 = t, t2
        t0, t1 = t + n, t2 + n
        I += [b0, b0]
        J += [b1, t1]
        K += [t1, t0]

    return verts[:, 0], verts[:, 1], verts[:, 2], I, J, K


def _orthonormal_uv(axis_unit: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Return u,v perpendicular to axis_unit such that (u,v,axis) is right-handed."""
    a = np.array(axis_unit, dtype=float)
    n = float(np.linalg.norm(a))
    a = np.array([0.0, 0.0, 1.0], dtype=float) if n < 1e-12 else (a / n)

    tmp = np.array([1.0, 0.0, 0.0], dtype=float)
    if abs(float(np.dot(a, tmp))) > 0.9:
        tmp = np.array([0.0, 1.0, 0.0], dtype=float)

    u = np.cross(a, tmp)
    u /= np.linalg.norm(u)
    v = np.cross(a, u)
    v /= np.linalg.norm(v)
    return u, v


def _nice_step(lo: float, hi: float, target_steps: int = 250) -> float:
    span = float(hi - lo)
    if span <= 0:
        return 0.01
    raw = span / float(max(20, target_steps))
    p = 10 ** np.floor(np.log10(raw))
    for m in [1, 2, 5, 10]:
        step = float(m * p)
        if step >= raw:
            return step
    return float(10 * p)


def _marks_min_max(lo: float, hi: float) -> Dict[float, str]:
    return {float(lo): f"{lo:g}", float(hi): f"{hi:g}"}


def _control_row(
    label: str,
    slider_id: str,
    input_id: str,
    *,
    lo: float,
    hi: float,
    step: float,
    value: float,
    unit: str = "",
    pill_decimals: int = 3,
):
    unit_txt = f" {unit}" if unit else ""
    return html.Div(
        [
            html.Div(
                [
                    html.Div(label, style={"fontWeight": 600}),
                    html.Div(
                        id=f"{slider_id}-pill",
                        children=f"{value:.{pill_decimals}f}{unit_txt}",
                        style={
                            "fontFamily": "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                            "fontSize": "12px",
                            "padding": "2px 8px",
                            "borderRadius": "999px",
                            "border": "1px solid rgba(0,0,0,0.12)",
                            "background": "rgba(0,0,0,0.02)",
                            "whiteSpace": "nowrap",
                        },
                    ),
                ],
                style={"display": "flex", "justifyContent": "space-between", "alignItems": "center"},
            ),
            html.Div(
                [
                    html.Div(
                        dcc.Slider(
                            id=slider_id,
                            min=lo,
                            max=hi,
                            step=step,
                            value=value,
                            marks=_marks_min_max(lo, hi),
                            updatemode="drag",
                            tooltip={"placement": "bottom", "always_visible": False},
                        ),
                        style={"flex": "1", "minWidth": "260px"},
                    ),
                    dcc.Input(
                        id=input_id,
                        type="number",
                        min=lo,
                        max=hi,
                        step=step,
                        value=value,
                        style={
                            "width": "120px",
                            "marginLeft": "12px",
                            "padding": "6px 8px",
                            "borderRadius": "10px",
                            "border": "1px solid rgba(0,0,0,0.18)",
                        },
                    ),
                ],
                style={"display": "flex", "alignItems": "center"},
            ),
        ],
        style={"marginBottom": "14px"},
    )


def _arrowhead_lines(
    tip: np.ndarray,
    direction_unit: np.ndarray,
    side1_unit: np.ndarray,
    side2_unit: np.ndarray,
    length: float,
    width: float,
) -> np.ndarray:
    """
    Build a cheap 3D arrowhead as two line segments meeting at 'tip'.
    side1_unit and side2_unit should be perpendicular-ish to direction_unit.
    """
    d = direction_unit / (np.linalg.norm(direction_unit) + 1e-12)
    s1 = side1_unit / (np.linalg.norm(side1_unit) + 1e-12)

    p1 = tip - length * d + width * s1
    p2 = tip - length * d - width * s1

    out = np.array(
        [
            tip, p1,
            [np.nan, np.nan, np.nan],
            tip, p2,
        ],
        dtype=float,
    )
    return out


# -----------------------------
# Preview
# -----------------------------

def preview(
    chain: SerialChain,
    task: Optional[Point] = None,
    init_design: Optional[Dict[Union[str, sp.Symbol], float]] = None,
    init_q: Optional[Dict[Union[str, sp.Symbol], float]] = None,
    design_range: Tuple[float, float] = (0.05, 1.5),
    revolute_range_deg: Tuple[float, float] = (-180.0, 180.0),
    prismatic_range: Tuple[float, float] = (-0.5, 0.5),
    port: int = 8050,
    debug: bool = False,
    joint_radius: float = 0.04,
    joint_height: float = 0.12,
    cyl_n_theta: int = 12,          # lower = faster
    arc_pts: int = 24,              # lower = faster
    show_joint_direction: bool = True,
    # --- workspace config ---
    show_reachable_cloud: bool = True,          # initial default ON/OFF
    reachable_cloud_samples: int = 40_000,
    reachable_cloud_seed: Optional[int] = 0,
):
    # --- normalize init maps ---
    design_map: Dict[sp.Symbol, float] = {s: 0.3 for s in chain.design_syms}
    if init_design:
        for k, v in init_design.items():
            s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
            if s in design_map:
                design_map[s] = float(v)

    # init_q UI: revolute degrees, prismatic meters
    q_map_ui: Dict[sp.Symbol, float] = {s: 0.0 for s in chain.q_syms}
    if init_q:
        for k, v in init_q.items():
            s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
            if s in q_map_ui:
                q_map_ui[s] = float(v)

    t = task.as_array() if task is not None else None

    joints_def = chain._joints_def  # type: ignore[attr-defined]
    joint_kinds = [jd.kind for jd in joints_def]

    def _q_ui_to_internal(q_ui: Dict[sp.Symbol, float]) -> Dict[sp.Symbol, float]:
        out: Dict[sp.Symbol, float] = {}
        for jd in joints_def:
            s = jd.qsym  # type: ignore[assignment]
            assert s is not None
            v = float(q_ui.get(s, 0.0))
            out[s] = float(np.deg2rad(v)) if jd.kind == "R" else v
        return out

    # --- FIXED scene bounds (keeps camera + grid stable) ---
    q_zero_internal = {s: 0.0 for s in chain.q_syms}
    pts_home0 = chain.fk_points(design_map, q_zero_internal, include_ee=True)
    max_norm0 = float(np.max(np.linalg.norm(pts_home0, axis=1))) if pts_home0.size else 1.0
    if t is not None:
        max_norm0 = max(max_norm0, float(np.linalg.norm(t)))
    lim_fixed = 1.2 * max(0.5, max_norm0)

    # ---- trace indexing plan (stable for Patch updates) ----
    rev_indices: List[int] = []  # base index for each revolute block

    def _compute_scene(
        design_vals: Dict[sp.Symbol, float],
        q_ui_vals: Dict[sp.Symbol, float],
        *,
        need_home: bool,
    ):
        q_internal = _q_ui_to_internal(q_ui_vals)

        pts_home = None
        if need_home:
            pts_home = chain.fk_points(design_vals, {s: 0.0 for s in chain.q_syms}, include_ee=False)

        pts_cur = chain.fk_points(design_vals, q_internal, include_ee=True)

        compiled = chain._compiled  # type: ignore[attr-defined]
        if compiled is None:
            chain.fk_points(design_vals, {s: 0.0 for s in chain.q_syms}, include_ee=True)
            compiled = chain._compiled  # type: ignore[assignment]

        Tcur = np.eye(4, dtype=float)

        cyl_xyz: List[Tuple[np.ndarray, np.ndarray, np.ndarray]] = []
        axis_lines: List[np.ndarray] = []
        axis_heads: List[np.ndarray] = []
        arc_lines: List[np.ndarray] = []
        arc_heads: List[np.ndarray] = []

        for i, jd in enumerate(joints_def):
            Tcur = Tcur @ compiled.T_parent_to_joint_home[i]

            origin = Tcur[:3, 3].copy()
            axis_world = Tcur[:3, :3] @ np.array([0.0, 0.0, 1.0], dtype=float)
            na = float(np.linalg.norm(axis_world))
            axis_world = axis_world if na < 1e-12 else (axis_world / na)

            if jd.kind == "R":
                # centered cylinder
                base_center = origin - 0.5 * joint_height * axis_world
                x, y, z, _, _, _ = _cylinder_mesh(
                    base_center=base_center,
                    axis_unit=axis_world,
                    radius=joint_radius,
                    height=joint_height,
                    n_theta=cyl_n_theta,
                )
                cyl_xyz.append((np.asarray(x), np.asarray(y), np.asarray(z)))

                if show_joint_direction:
                    # axis line + arrowhead
                    L = max(0.06, 0.85 * joint_height)
                    tip = origin + L * axis_world
                    axis_lines.append(np.vstack([origin, tip]))

                    u, v = _orthonormal_uv(axis_world)
                    head = _arrowhead_lines(
                        tip=tip,
                        direction_unit=axis_world,
                        side1_unit=u,
                        side2_unit=v,
                        length=max(0.02, 0.22 * joint_height),
                        width=max(0.01, 0.55 * joint_radius),
                    )
                    axis_heads.append(head)

                    # CCW arc around axis (viewed along +axis)
                    r = max(0.06, 2.2 * joint_radius)
                    thetas = np.linspace(0.0, 1.5 * np.pi, arc_pts)
                    arc = np.array([origin + r * (np.cos(th) * u + np.sin(th) * v) for th in thetas], dtype=float)
                    arc_lines.append(arc)

                    # arc arrowhead: tangent at end
                    th_end = float(thetas[-1])
                    tangent = (-np.sin(th_end) * u + np.cos(th_end) * v)
                    nt = float(np.linalg.norm(tangent))
                    tangent = tangent / nt if nt > 1e-12 else tangent

                    tip2 = arc[-1]
                    head2 = _arrowhead_lines(
                        tip=tip2,
                        direction_unit=tangent,
                        side1_unit=axis_world,  # stabilize in 3D
                        side2_unit=u,
                        length=max(0.02, 0.22 * joint_height),
                        width=max(0.01, 0.55 * joint_radius),
                    )
                    arc_heads.append(head2)

            # apply motion
            q = float(q_internal[jd.qsym])  # type: ignore[index]
            if jd.kind == "R":
                Tcur = Tcur @ _T(_rot_from_axis_angle(np.array([0.0, 0.0, 1.0]), q), np.zeros(3))
            else:
                Tcur = Tcur @ _T(np.eye(3), np.array([0.0, 0.0, q], dtype=float))

        return pts_home, pts_cur, cyl_xyz, axis_lines, axis_heads, arc_lines, arc_heads

    # --- build initial figure once ---
    fig = go.Figure()

    rev_counter = 0
    for jd in joints_def:
        if jd.kind != "R":
            continue

        rev_indices.append(len(fig.data))

        # Mesh cylinder with fixed topology; we patch x/y/z only
        x, y, z, I, J, K = _cylinder_mesh(
            np.zeros(3), np.array([0.0, 0.0, 1.0]),
            radius=joint_radius, height=joint_height, n_theta=cyl_n_theta
        )
        fig.add_trace(go.Mesh3d(x=x, y=y, z=z, i=I, j=J, k=K, opacity=0.65, showscale=False, name=f"joint{rev_counter+1}"))

        # indicator traces (cheap lines)
        if show_joint_direction:
            fig.add_trace(go.Scatter3d(x=[0, 0], y=[0, 0], z=[0, 0], mode="lines", showlegend=False, opacity=0.9))
            fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines", showlegend=False, opacity=0.9))
            fig.add_trace(go.Scatter3d(x=[0, 0], y=[0, 0], z=[0, 0], mode="lines", showlegend=False, opacity=0.9))
            fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines", showlegend=False, opacity=0.9))

        rev_counter += 1

    # Fixed traces
    fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines+markers", name="home (q=0)", line=dict(dash="dash"), opacity=0.35))
    home_trace_i = len(fig.data) - 1

    fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines+markers", name="current"))
    cur_trace_i = len(fig.data) - 1

    fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="markers", name="EE", marker=dict(size=6)))
    ee_trace_i = len(fig.data) - 1

    if t is not None:
        fig.add_trace(go.Scatter3d(x=[t[0]], y=[t[1]], z=[t[2]], mode="markers", name="task", marker=dict(symbol="x", size=8)))

    # Workspace trace (Mesh3d if SciPy available; otherwise Scatter3d)
    workspace_trace_i: Optional[int] = None
    cached_workspace_pts: Optional[np.ndarray] = None

    workspace_supported = reachable_cloud_samples > 0
    workspace_default_on = bool(show_reachable_cloud and workspace_supported)

    if workspace_supported:
        if _HAVE_SCIPY:
            fig.add_trace(go.Mesh3d(
                x=[0], y=[0], z=[0],
                i=[0], j=[0], k=[0],
                name="reachable workspace",
                opacity=0.25,
                showscale=False,
                visible=workspace_default_on,
            ))
        else:
            fig.add_trace(go.Scatter3d(
                x=[0], y=[0], z=[0],
                mode="markers",
                name="reachable cloud",
                marker=dict(size=2, opacity=0.18),
                showlegend=True,
                visible=workspace_default_on,
            ))
        workspace_trace_i = len(fig.data) - 1

    # Lighter grid settings: looks smoother (less visual “buzz”)
    grid_color = "rgba(0,0,0,0.10)"
    zero_color = "rgba(0,0,0,0.18)"
    bg_color = "rgba(245,245,245,0.35)"

    fig.update_layout(
        scene=dict(
            xaxis=dict(range=[-lim_fixed, lim_fixed], title="X", gridcolor=grid_color, zerolinecolor=zero_color, backgroundcolor=bg_color),
            yaxis=dict(range=[-lim_fixed, lim_fixed], title="Y", gridcolor=grid_color, zerolinecolor=zero_color, backgroundcolor=bg_color),
            zaxis=dict(range=[-lim_fixed, lim_fixed], title="Z", gridcolor=grid_color, zerolinecolor=zero_color, backgroundcolor=bg_color),
            aspectmode="cube",
            uirevision="keep-camera",
        ),
        margin=dict(l=0, r=0, t=40, b=0),
        legend=dict(orientation="h"),
        uirevision="keep-camera",
    )

    # Cache home points to avoid recomputing during pure q drags
    cached_home_pts = chain.fk_points(design_map, {s: 0.0 for s in chain.q_syms}, include_ee=False)

    # Prime initial data
    pts_home, pts_cur, cyl_xyz, axis_lines, axis_heads, arc_lines, arc_heads = _compute_scene(
        design_map, q_map_ui, need_home=False
    )
    pts_home = cached_home_pts

    for r_i, base_idx in enumerate(rev_indices):
        fig.data[base_idx].x = cyl_xyz[r_i][0]
        fig.data[base_idx].y = cyl_xyz[r_i][1]
        fig.data[base_idx].z = cyl_xyz[r_i][2]

        if show_joint_direction:
            fig.data[base_idx + 1].x = axis_lines[r_i][:, 0]
            fig.data[base_idx + 1].y = axis_lines[r_i][:, 1]
            fig.data[base_idx + 1].z = axis_lines[r_i][:, 2]

            fig.data[base_idx + 2].x = axis_heads[r_i][:, 0]
            fig.data[base_idx + 2].y = axis_heads[r_i][:, 1]
            fig.data[base_idx + 2].z = axis_heads[r_i][:, 2]

            fig.data[base_idx + 3].x = arc_lines[r_i][:, 0]
            fig.data[base_idx + 3].y = arc_lines[r_i][:, 1]
            fig.data[base_idx + 3].z = arc_lines[r_i][:, 2]

            fig.data[base_idx + 4].x = arc_heads[r_i][:, 0]
            fig.data[base_idx + 4].y = axis_heads[r_i][:, 1]
            fig.data[base_idx + 4].z = arc_heads[r_i][:, 2]

    fig.data[home_trace_i].x = pts_home[:, 0]
    fig.data[home_trace_i].y = pts_home[:, 1]
    fig.data[home_trace_i].z = pts_home[:, 2]

    fig.data[cur_trace_i].x = pts_cur[:, 0]
    fig.data[cur_trace_i].y = pts_cur[:, 1]
    fig.data[cur_trace_i].z = pts_cur[:, 2]

    fig.data[ee_trace_i].x = [pts_cur[-1, 0]]
    fig.data[ee_trace_i].y = [pts_cur[-1, 1]]
    fig.data[ee_trace_i].z = [pts_cur[-1, 2]]

    # Compute initial workspace once if default is ON
    if workspace_trace_i is not None and workspace_default_on:
        cached_workspace_pts = _reachable_cloud_batched(
            chain,
            design_map,
            n_samples=int(reachable_cloud_samples),
            revolute_range_deg=revolute_range_deg,
            prismatic_range=prismatic_range,
            seed=reachable_cloud_seed,
        )

        if _HAVE_SCIPY:
            mesh = _workspace_mesh_from_points(cached_workspace_pts)
            if mesh is not None:
                x, y, z, i, j, k = mesh
                fig.data[workspace_trace_i].x = x
                fig.data[workspace_trace_i].y = y
                fig.data[workspace_trace_i].z = z
                fig.data[workspace_trace_i].i = i
                fig.data[workspace_trace_i].j = j
                fig.data[workspace_trace_i].k = k
        else:
            fig.data[workspace_trace_i].x = cached_workspace_pts[:, 0]
            fig.data[workspace_trace_i].y = cached_workspace_pts[:, 1]
            fig.data[workspace_trace_i].z = cached_workspace_pts[:, 2]

    # --- Dash app ---
    app = Dash(__name__)

    design_controls = []
    for sym in chain.design_syms:
        lo, hi = design_range
        step = _nice_step(lo, hi, target_steps=250)
        design_controls.append(
            _control_row(sym.name, f"design-{sym.name}", f"designin-{sym.name}",
                         lo=lo, hi=hi, step=step, value=design_map[sym], unit="m", pill_decimals=3)
        )

    q_controls = []
    for sym, kind in zip(chain.q_syms, joint_kinds):
        if kind == "R":
            lo, hi = revolute_range_deg
            step = _nice_step(lo, hi, target_steps=360)
            unit = "deg"
            dec = 2
        else:
            lo, hi = prismatic_range
            step = _nice_step(lo, hi, target_steps=300)
            unit = "m"
            dec = 3

        q_controls.append(
            _control_row(f"{sym.name} ({'rev' if kind=='R' else 'pris'})",
                         f"q-{sym.name}", f"qin-{sym.name}",
                         lo=lo, hi=hi, step=step, value=q_map_ui[sym], unit=unit, pill_decimals=dec)
        )

    workspace_label = "Workspace (solid)" if _HAVE_SCIPY else "Workspace (dots; install SciPy for solid)"
    workspace_toggle = html.Div(
        [
            html.Div(workspace_label, style={"fontWeight": 700, "marginTop": "12px"}),
            dcc.Checklist(
                id="toggle-cloud",
                options=[{"label": " Show reachable workspace", "value": "on"}],
                value=["on"] if workspace_default_on else [],
                style={"marginTop": "6px"},
            ),
            html.Div(
                f"{reachable_cloud_samples:,} samples (recomputed only when Design changes)",
                style={"fontSize": "12px", "opacity": 0.75, "marginTop": "4px"},
            ),
        ],
        style={
            "padding": "10px 12px",
            "border": "1px solid rgba(0,0,0,0.10)",
            "borderRadius": "12px",
            "background": "rgba(0,0,0,0.02)",
            "marginTop": "12px",
            "display": "block" if workspace_supported else "none",
        },
    )

    app.layout = html.Div(
        [
            html.Div(
                [
                    html.H3("robot_sketch preview (Plotly)", style={"margin": "0 0 10px 0"}),
                    dcc.Graph(
                        id="graph-3d",
                        figure=fig,
                        style={"height": "72vh"},
                        config={"scrollZoom": True, "displayModeBar": False},
                    ),
                ],
                style={"flex": "2", "minWidth": "560px"},
            ),
            html.Div(
                [
                    html.Details(
                        [html.Summary("Design", style={"fontWeight": 700, "fontSize": "16px"}), html.Div(design_controls)],
                        open=True,
                        style={"marginBottom": "14px"},
                    ),
                    html.Details(
                        [html.Summary("Joints", style={"fontWeight": 700, "fontSize": "16px"}), html.Div(q_controls)],
                        open=True,
                    ),
                    workspace_toggle,
                ],
                style={
                    "flex": "1",
                    "padding": "14px",
                    "maxWidth": "560px",
                    "minWidth": "360px",
                    "overflowY": "auto",
                    "height": "92vh",
                    "borderLeft": "1px solid rgba(0,0,0,0.08)",
                },
            ),
        ],
        style={
            "display": "flex",
            "gap": "16px",
            "alignItems": "flex-start",
            "padding": "14px",
            "fontFamily": "system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
        },
    )

    # --- callbacks: sync slider <-> numeric input ---
    slider_ids: List[str] = []
    input_ids: List[str] = []
    units: List[str] = []
    pill_decimals: List[int] = []

    for sym in chain.design_syms:
        slider_ids.append(f"design-{sym.name}")
        input_ids.append(f"designin-{sym.name}")
        units.append("m")
        pill_decimals.append(3)

    for sym, kind in zip(chain.q_syms, joint_kinds):
        slider_ids.append(f"q-{sym.name}")
        input_ids.append(f"qin-{sym.name}")
        if kind == "R":
            units.append("deg")
            pill_decimals.append(2)
        else:
            units.append("m")
            pill_decimals.append(3)

    sync_outputs = []
    sync_inputs = []
    sync_states = []
    for sid, iid in zip(slider_ids, input_ids):
        sync_outputs += [Output(sid, "value"), Output(iid, "value"), Output(f"{sid}-pill", "children")]
        sync_inputs += [Input(sid, "value"), Input(iid, "value")]
        sync_states += [State(sid, "min"), State(sid, "max")]

    @app.callback(sync_outputs, sync_inputs, sync_states)
    def _sync(*args):
        n_controls = len(slider_ids)
        in_vals = args[: n_controls * 2]
        st_vals = args[n_controls * 2 :]
        trig = ctx.triggered_id

        out = []
        for idx in range(n_controls):
            sid = slider_ids[idx]
            iid = input_ids[idx]
            sval = in_vals[idx * 2 + 0]
            ival = in_vals[idx * 2 + 1]
            lo = float(st_vals[idx * 2 + 0])
            hi = float(st_vals[idx * 2 + 1])

            v = ival if trig == iid else sval
            if v is None:
                v = sval if sval is not None else ival
            if v is None:
                v = lo

            v = float(v)
            v = max(lo, min(hi, v))

            unit = units[idx]
            dec = pill_decimals[idx]
            out += [v, v, f"{v:.{dec}f} {unit}"]
        return out

    # --- callback: Patch update for smooth rendering ---
    design_slider_inputs = [Input(f"design-{s.name}", "value") for s in chain.design_syms]
    q_slider_inputs = [Input(f"q-{s.name}", "value") for s in chain.q_syms]

    # local cache in closure
    cached_design_vec = np.array([design_map[s] for s in chain.design_syms], dtype=float)
    cached_home_pts = cached_home_pts
    cached_workspace_pts = cached_workspace_pts

    @app.callback(
        Output("graph-3d", "figure"),
        design_slider_inputs + q_slider_inputs + [Input("toggle-cloud", "value")],
    )
    def _update_graph(*vals):
        nonlocal cached_design_vec, cached_home_pts, cached_workspace_pts

        toggle_val = vals[-1]
        workspace_on = bool(workspace_supported and isinstance(toggle_val, list) and ("on" in toggle_val))

        all_slider_vals = vals[:-1]
        d_vals = np.array(all_slider_vals[: len(chain.design_syms)], dtype=float) if chain.design_syms else np.array([], dtype=float)
        q_vals_ui = all_slider_vals[len(chain.design_syms):]

        dmap = {sym: float(v) for sym, v in zip(chain.design_syms, d_vals)}
        qmap_ui2 = {sym: float(v) for sym, v in zip(chain.q_syms, q_vals_ui)}

        trig = ctx.triggered_id
        design_changed = isinstance(trig, str) and trig.startswith("design-")

        # Only recompute home points when design changes
        if chain.design_syms and design_changed:
            cached_design_vec = d_vals.copy()
            cached_home_pts = chain.fk_points(dmap, {s: 0.0 for s in chain.q_syms}, include_ee=False)

            # Recompute workspace ONLY if workspace is ON
            if workspace_trace_i is not None and workspace_supported and workspace_on:
                cached_workspace_pts = _reachable_cloud_batched(
                    chain,
                    dmap,
                    n_samples=int(reachable_cloud_samples),
                    revolute_range_deg=revolute_range_deg,
                    prismatic_range=prismatic_range,
                    seed=reachable_cloud_seed,
                )

        # Compute current + joint visuals always (depends on upstream q)
        _, pts_cur, cyl_xyz, axis_lines, axis_heads, arc_lines, arc_heads = _compute_scene(
            dmap, qmap_ui2, need_home=False
        )

        p = Patch()

        for r_i, base_idx in enumerate(rev_indices):
            p["data"][base_idx]["x"] = cyl_xyz[r_i][0]
            p["data"][base_idx]["y"] = cyl_xyz[r_i][1]
            p["data"][base_idx]["z"] = cyl_xyz[r_i][2]

            if show_joint_direction:
                p["data"][base_idx + 1]["x"] = axis_lines[r_i][:, 0]
                p["data"][base_idx + 1]["y"] = axis_lines[r_i][:, 1]
                p["data"][base_idx + 1]["z"] = axis_lines[r_i][:, 2]

                p["data"][base_idx + 2]["x"] = axis_heads[r_i][:, 0]
                p["data"][base_idx + 2]["y"] = axis_heads[r_i][:, 1]
                p["data"][base_idx + 2]["z"] = axis_heads[r_i][:, 2]

                p["data"][base_idx + 3]["x"] = arc_lines[r_i][:, 0]
                p["data"][base_idx + 3]["y"] = arc_lines[r_i][:, 1]
                p["data"][base_idx + 3]["z"] = arc_lines[r_i][:, 2]

                p["data"][base_idx + 4]["x"] = arc_heads[r_i][:, 0]
                p["data"][base_idx + 4]["y"] = axis_heads[r_i][:, 1]
                p["data"][base_idx + 4]["z"] = arc_heads[r_i][:, 2]

        # Update home only on design change (big smoothness win)
        if design_changed:
            p["data"][home_trace_i]["x"] = cached_home_pts[:, 0]
            p["data"][home_trace_i]["y"] = cached_home_pts[:, 1]
            p["data"][home_trace_i]["z"] = cached_home_pts[:, 2]

        p["data"][cur_trace_i]["x"] = pts_cur[:, 0]
        p["data"][cur_trace_i]["y"] = pts_cur[:, 1]
        p["data"][cur_trace_i]["z"] = pts_cur[:, 2]

        p["data"][ee_trace_i]["x"] = [pts_cur[-1, 0]]
        p["data"][ee_trace_i]["y"] = [pts_cur[-1, 1]]
        p["data"][ee_trace_i]["z"] = [pts_cur[-1, 2]]

        # Workspace visibility + (lazy) compute-on-enable
        if workspace_trace_i is not None and workspace_supported:
            p["data"][workspace_trace_i]["visible"] = bool(workspace_on)

            # If user turns it ON and we don't have cached points yet, compute once
            if workspace_on and (cached_workspace_pts is None):
                cached_workspace_pts = _reachable_cloud_batched(
                    chain,
                    dmap,
                    n_samples=int(reachable_cloud_samples),
                    revolute_range_deg=revolute_range_deg,
                    prismatic_range=prismatic_range,
                    seed=reachable_cloud_seed,
                )

            # When turning ON, push cached points into the trace
            if workspace_on and (cached_workspace_pts is not None):
                if _HAVE_SCIPY:
                    mesh = _workspace_mesh_from_points(cached_workspace_pts)
                    if mesh is not None:
                        x, y, z, i, j, k = mesh
                        p["data"][workspace_trace_i]["x"] = x
                        p["data"][workspace_trace_i]["y"] = y
                        p["data"][workspace_trace_i]["z"] = z
                        p["data"][workspace_trace_i]["i"] = i
                        p["data"][workspace_trace_i]["j"] = j
                        p["data"][workspace_trace_i]["k"] = k
                else:
                    p["data"][workspace_trace_i]["x"] = cached_workspace_pts[:, 0]
                    p["data"][workspace_trace_i]["y"] = cached_workspace_pts[:, 1]
                    p["data"][workspace_trace_i]["z"] = cached_workspace_pts[:, 2]

        msg = f"EE: ({pts_cur[-1,0]:.3f}, {pts_cur[-1,1]:.3f}, {pts_cur[-1,2]:.3f})"
        if t is not None:
            msg += f" | dist(task): {float(np.linalg.norm(pts_cur[-1] - t)):.4f}"
        if workspace_supported:
            msg += " | workspace: ON" if workspace_on else " | workspace: OFF"
        if workspace_supported and (not _HAVE_SCIPY):
            msg += " (SciPy missing → dots)"
        p["layout"]["title"]["text"] = msg

        return p

    app.run(port=port, debug=debug)
