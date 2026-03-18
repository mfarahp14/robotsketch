from __future__ import annotations

from typing import Dict, Optional, Tuple, Union, List

import numpy as np
import sympy as sp
import plotly.graph_objects as go

from dash import Dash, dcc, html, Input, Output, State, ctx, Patch

from .core import SerialChain, Point
from .preview_workspace import reachable_cloud_batched, workspace_mesh_from_points, HAVE_SCIPY
from .preview_plotly_geom import cylinder_mesh
from .preview_dash_controls import (
    control_row,
    nice_step,
    build_workspace_toggle,
    build_layout,
)
from .preview_scene import SceneComputer, SceneConfig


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
    cyl_n_theta: int = 12,
    arc_pts: int = 24,
    show_joint_direction: bool = True,
    # --- workspace config ---
    show_reachable_cloud: bool = True,
    reachable_cloud_samples: int = 40_000,
    reachable_cloud_seed: Optional[int] = 0,
):
    """Dash+Plotly interactive preview. Modular refactor of preview_plotly.py."""

    # --- normalize init maps ---
    design_map: Dict[sp.Symbol, float] = {s: 0.3 for s in chain.design_syms}
    if init_design:
        for k, v in init_design.items():
            s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
            if s in design_map:
                design_map[s] = float(v)

    q_map_ui: Dict[sp.Symbol, float] = {s: 0.0 for s in chain.q_syms}
    if init_q:
        for k, v in init_q.items():
            s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
            if s in q_map_ui:
                q_map_ui[s] = float(v)

    t = task.as_array() if task is not None else None

    joints_def = getattr(chain, "_joints_def")
    scene = SceneComputer(
        chain,
        joints_def,
        SceneConfig(
            joint_radius=joint_radius,
            joint_height=joint_height,
            cyl_n_theta=cyl_n_theta,
            arc_pts=arc_pts,
            show_joint_direction=show_joint_direction,
        ),
    )
    joint_kinds = scene.joint_kinds

    # --- fixed scene bounds ---
    q_zero_internal = {s: 0.0 for s in chain.q_syms}
    pts_home0 = chain.fk_points(design_map, q_zero_internal, include_ee=True)
    max_norm0 = float(np.max(np.linalg.norm(pts_home0, axis=1))) if pts_home0.size else 1.0
    if t is not None:
        max_norm0 = max(max_norm0, float(np.linalg.norm(t)))
    lim_fixed = 1.2 * max(0.5, max_norm0)

    # ---- trace indexing plan (stable for Patch updates) ----
    rev_indices: List[int] = []

    fig = go.Figure()
    rev_counter = 0
    for jd in joints_def:
        if jd.kind != "R":
            continue

        rev_indices.append(len(fig.data))

        x, y, z, I, J, K = cylinder_mesh(
            np.zeros(3), np.array([0.0, 0.0, 1.0]),
            radius=joint_radius, height=joint_height, n_theta=cyl_n_theta
        )
        fig.add_trace(go.Mesh3d(x=x, y=y, z=z, i=I, j=J, k=K, opacity=0.65, showscale=False, name=f"joint{rev_counter+1}"))

        if show_joint_direction:
            fig.add_trace(go.Scatter3d(x=[0, 0], y=[0, 0], z=[0, 0], mode="lines", showlegend=False, opacity=0.9))
            fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines", showlegend=False, opacity=0.9))
            fig.add_trace(go.Scatter3d(x=[0, 0], y=[0, 0], z=[0, 0], mode="lines", showlegend=False, opacity=0.9))
            fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines", showlegend=False, opacity=0.9))

        rev_counter += 1

    fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines+markers", name="home (q=0)", line=dict(dash="dash"), opacity=0.35))
    home_trace_i = len(fig.data) - 1

    fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="lines+markers", name="current"))
    cur_trace_i = len(fig.data) - 1

    fig.add_trace(go.Scatter3d(x=[0], y=[0], z=[0], mode="markers", name="EE", marker=dict(size=6)))
    ee_trace_i = len(fig.data) - 1

    if t is not None:
        fig.add_trace(go.Scatter3d(x=[t[0]], y=[t[1]], z=[t[2]], mode="markers", name="task", marker=dict(symbol="x", size=8)))

    workspace_trace_i: Optional[int] = None
    cached_workspace_pts: Optional[np.ndarray] = None

    workspace_supported = reachable_cloud_samples > 0
    workspace_default_on = bool(show_reachable_cloud and workspace_supported)

    if workspace_supported:
        if HAVE_SCIPY:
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

    cached_home_pts = chain.fk_points(design_map, {s: 0.0 for s in chain.q_syms}, include_ee=False)

    pts_home, pts_cur, cyl_xyz, axis_lines, axis_heads, arc_lines, arc_heads = scene.compute(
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
            fig.data[base_idx + 4].y = arc_heads[r_i][:, 1]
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

    if workspace_trace_i is not None and workspace_default_on:
        cached_workspace_pts = reachable_cloud_batched(
            chain,
            design_map,
            n_samples=int(reachable_cloud_samples),
            revolute_range_deg=revolute_range_deg,
            prismatic_range=prismatic_range,
            seed=reachable_cloud_seed,
        )

        if HAVE_SCIPY:
            mesh = workspace_mesh_from_points(cached_workspace_pts)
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

    app = Dash(__name__)

    design_controls = []
    for sym in chain.design_syms:
        lo, hi = design_range
        step = nice_step(lo, hi, target_steps=250)
        design_controls.append(
            control_row(sym.name, f"design-{sym.name}", f"designin-{sym.name}",
                        lo=lo, hi=hi, step=step, value=design_map[sym], unit="m", pill_decimals=3)
        )

    q_controls = []
    for sym, kind in zip(chain.q_syms, joint_kinds):
        if kind == "R":
            lo, hi = revolute_range_deg
            step = nice_step(lo, hi, target_steps=360)
            unit = "deg"
            dec = 2
        else:
            lo, hi = prismatic_range
            step = nice_step(lo, hi, target_steps=300)
            unit = "m"
            dec = 3

        q_controls.append(
            control_row(f"{sym.name} ({'rev' if kind=='R' else 'pris'})",
                        f"q-{sym.name}", f"qin-{sym.name}",
                        lo=lo, hi=hi, step=step, value=q_map_ui[sym], unit=unit, pill_decimals=dec)
        )

    workspace_toggle = build_workspace_toggle(
        have_scipy=HAVE_SCIPY,
        supported=workspace_supported,
        default_on=workspace_default_on,
        samples=reachable_cloud_samples,
    )

    app.layout = build_layout(fig, design_controls, q_controls, workspace_toggle)

    # --- callbacks: sync slider <-> numeric input (unchanged behavior) ---
    slider_ids: List[str] = []
    input_ids: List[str] = []
    units: List[str] = []
    pill_decimals: List[int] = []

    for sym in chain.design_syms:
        slider_ids.append(f"design-{sym.name}")
        input_ids.append(f"designin-{sym.name}")
        units.append("m"); pill_decimals.append(3)

    for sym, kind in zip(chain.q_syms, joint_kinds):
        slider_ids.append(f"q-{sym.name}")
        input_ids.append(f"qin-{sym.name}")
        if kind == "R":
            units.append("deg"); pill_decimals.append(2)
        else:
            units.append("m"); pill_decimals.append(3)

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

    cached_home_pts_local = cached_home_pts
    cached_workspace_pts_local = cached_workspace_pts

    @app.callback(
        Output("graph-3d", "figure"),
        design_slider_inputs + q_slider_inputs + [Input("toggle-cloud", "value")],
    )
    def _update_graph(*vals):
        nonlocal cached_home_pts_local, cached_workspace_pts_local

        toggle_val = vals[-1]
        workspace_on = bool(workspace_supported and isinstance(toggle_val, list) and ("on" in toggle_val))

        all_slider_vals = vals[:-1]
        d_vals = np.array(all_slider_vals[: len(chain.design_syms)], dtype=float) if chain.design_syms else np.array([], dtype=float)
        q_vals_ui = all_slider_vals[len(chain.design_syms):]

        dmap = {sym: float(v) for sym, v in zip(chain.design_syms, d_vals)}
        qmap_ui2 = {sym: float(v) for sym, v in zip(chain.q_syms, q_vals_ui)}

        trig = ctx.triggered_id
        design_changed = isinstance(trig, str) and trig.startswith("design-")

        if chain.design_syms and design_changed:
            cached_home_pts_local = chain.fk_points(dmap, {s: 0.0 for s in chain.q_syms}, include_ee=False)

            if workspace_trace_i is not None and workspace_supported and workspace_on:
                cached_workspace_pts_local = reachable_cloud_batched(
                    chain,
                    dmap,
                    n_samples=int(reachable_cloud_samples),
                    revolute_range_deg=revolute_range_deg,
                    prismatic_range=prismatic_range,
                    seed=reachable_cloud_seed,
                )

        _, pts_cur2, cyl_xyz2, axis_lines2, axis_heads2, arc_lines2, arc_heads2 = scene.compute(
            dmap, qmap_ui2, need_home=False
        )

        p = Patch()

        for r_i, base_idx in enumerate(rev_indices):
            p["data"][base_idx]["x"] = cyl_xyz2[r_i][0]
            p["data"][base_idx]["y"] = cyl_xyz2[r_i][1]
            p["data"][base_idx]["z"] = cyl_xyz2[r_i][2]

            if show_joint_direction:
                p["data"][base_idx + 1]["x"] = axis_lines2[r_i][:, 0]
                p["data"][base_idx + 1]["y"] = axis_lines2[r_i][:, 1]
                p["data"][base_idx + 1]["z"] = axis_lines2[r_i][:, 2]

                p["data"][base_idx + 2]["x"] = axis_heads2[r_i][:, 0]
                p["data"][base_idx + 2]["y"] = axis_heads2[r_i][:, 1]
                p["data"][base_idx + 2]["z"] = axis_heads2[r_i][:, 2]

                p["data"][base_idx + 3]["x"] = arc_lines2[r_i][:, 0]
                p["data"][base_idx + 3]["y"] = arc_lines2[r_i][:, 1]
                p["data"][base_idx + 3]["z"] = arc_lines2[r_i][:, 2]

                p["data"][base_idx + 4]["x"] = arc_heads2[r_i][:, 0]
                p["data"][base_idx + 4]["y"] = arc_heads2[r_i][:, 1]
                p["data"][base_idx + 4]["z"] = arc_heads2[r_i][:, 2]

        if design_changed:
            p["data"][home_trace_i]["x"] = cached_home_pts_local[:, 0]
            p["data"][home_trace_i]["y"] = cached_home_pts_local[:, 1]
            p["data"][home_trace_i]["z"] = cached_home_pts_local[:, 2]

        p["data"][cur_trace_i]["x"] = pts_cur2[:, 0]
        p["data"][cur_trace_i]["y"] = pts_cur2[:, 1]
        p["data"][cur_trace_i]["z"] = pts_cur2[:, 2]

        p["data"][ee_trace_i]["x"] = [pts_cur2[-1, 0]]
        p["data"][ee_trace_i]["y"] = [pts_cur2[-1, 1]]
        p["data"][ee_trace_i]["z"] = [pts_cur2[-1, 2]]

        if workspace_trace_i is not None and workspace_supported:
            p["data"][workspace_trace_i]["visible"] = bool(workspace_on)

            if workspace_on and (cached_workspace_pts_local is None):
                cached_workspace_pts_local = reachable_cloud_batched(
                    chain,
                    dmap,
                    n_samples=int(reachable_cloud_samples),
                    revolute_range_deg=revolute_range_deg,
                    prismatic_range=prismatic_range,
                    seed=reachable_cloud_seed,
                )

            if workspace_on and (cached_workspace_pts_local is not None):
                if HAVE_SCIPY:
                    mesh = workspace_mesh_from_points(cached_workspace_pts_local)
                    if mesh is not None:
                        x, y, z, i, j, k = mesh
                        p["data"][workspace_trace_i]["x"] = x
                        p["data"][workspace_trace_i]["y"] = y
                        p["data"][workspace_trace_i]["z"] = z
                        p["data"][workspace_trace_i]["i"] = i
                        p["data"][workspace_trace_i]["j"] = j
                        p["data"][workspace_trace_i]["k"] = k
                else:
                    p["data"][workspace_trace_i]["x"] = cached_workspace_pts_local[:, 0]
                    p["data"][workspace_trace_i]["y"] = cached_workspace_pts_local[:, 1]
                    p["data"][workspace_trace_i]["z"] = cached_workspace_pts_local[:, 2]

        msg = f"EE: ({pts_cur2[-1,0]:.3f}, {pts_cur2[-1,1]:.3f}, {pts_cur2[-1,2]:.3f})"
        if t is not None:
            msg += f" | dist(task): {float(np.linalg.norm(pts_cur2[-1] - t)):.4f}"
        if workspace_supported:
            msg += " | workspace: ON" if workspace_on else " | workspace: OFF"
        if workspace_supported and (not HAVE_SCIPY):
            msg += " (SciPy missing → dots)"
        p["layout"]["title"]["text"] = msg

        return p

    app.run(port=port, debug=debug)
