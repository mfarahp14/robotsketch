from __future__ import annotations
from typing import Dict, List, Tuple
import numpy as np
from dash import dcc, html


def nice_step(lo: float, hi: float, target_steps: int = 250) -> float:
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


def marks_min_max(lo: float, hi: float) -> Dict[float, str]:
    return {float(lo): f"{lo:g}", float(hi): f"{hi:g}"}


def control_row(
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
                            marks=marks_min_max(lo, hi),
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


def build_workspace_toggle(*, have_scipy: bool, supported: bool, default_on: bool, samples: int):
    label = "Workspace (solid)" if have_scipy else "Workspace (dots; install SciPy for solid)"
    return html.Div(
        [
            html.Div(label, style={"fontWeight": 700, "marginTop": "12px"}),
            dcc.Checklist(
                id="toggle-cloud",
                options=[{"label": " Show reachable workspace", "value": "on"}],
                value=["on"] if default_on else [],
                style={"marginTop": "6px"},
            ),
            html.Div(
                f"{samples:,} samples (recomputed only when Design changes)",
                style={"fontSize": "12px", "opacity": 0.75, "marginTop": "4px"},
            ),
        ],
        style={
            "padding": "10px 12px",
            "border": "1px solid rgba(0,0,0,0.10)",
            "borderRadius": "12px",
            "background": "rgba(0,0,0,0.02)",
            "marginTop": "12px",
            "display": "block" if supported else "none",
        },
    )


def build_layout(fig, design_controls, q_controls, workspace_toggle):
    return html.Div(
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
