from __future__ import annotations
from typing import List, Tuple
import numpy as np


def cylinder_mesh(
    base_center: np.ndarray,
    axis_unit: np.ndarray,
    radius: float = 0.04,
    height: float = 0.12,
    n_theta: int = 12,
):
    """Cylinder side-surface mesh (verts + triangle indices) for Plotly Mesh3d."""
    a = np.array(axis_unit, dtype=float)
    n = float(np.linalg.norm(a))
    a = np.array([0.0, 0.0, 1.0], dtype=float) if n < 1e-12 else (a / n)

    tmp = np.array([1.0, 0.0, 0.0], dtype=float)
    if abs(float(np.dot(a, tmp))) > 0.9:
        tmp = np.array([0.0, 1.0, 0.0], dtype=float)

    u = np.cross(a, tmp); u /= np.linalg.norm(u)
    v = np.cross(a, u);   v /= np.linalg.norm(v)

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


def orthonormal_uv(axis_unit: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Return u,v perpendicular to axis_unit such that (u,v,axis) is right-handed."""
    a = np.array(axis_unit, dtype=float)
    n = float(np.linalg.norm(a))
    a = np.array([0.0, 0.0, 1.0], dtype=float) if n < 1e-12 else (a / n)

    tmp = np.array([1.0, 0.0, 0.0], dtype=float)
    if abs(float(np.dot(a, tmp))) > 0.9:
        tmp = np.array([0.0, 1.0, 0.0], dtype=float)

    u = np.cross(a, tmp); u /= np.linalg.norm(u)
    v = np.cross(a, u);   v /= np.linalg.norm(v)
    return u, v


def arrowhead_lines(
    tip: np.ndarray,
    direction_unit: np.ndarray,
    side1_unit: np.ndarray,
    *,
    length: float,
    width: float,
) -> np.ndarray:
    """Cheap 3D arrowhead as 2 line segments meeting at tip."""
    d = direction_unit / (np.linalg.norm(direction_unit) + 1e-12)
    s1 = side1_unit / (np.linalg.norm(side1_unit) + 1e-12)

    p1 = tip - length * d + width * s1
    p2 = tip - length * d - width * s1

    return np.array(
        [tip, p1, [np.nan, np.nan, np.nan], tip, p2],
        dtype=float,
    )
