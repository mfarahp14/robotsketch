from __future__ import annotations
from typing import Dict, Optional, Tuple, Union
import numpy as np
import sympy as sp

from .core import SerialChain

# Optional SciPy convex hull (for solid workspace mesh)
try:
    from scipy.spatial import ConvexHull  # type: ignore
    HAVE_SCIPY = True
except Exception:
    ConvexHull = None  # type: ignore
    HAVE_SCIPY = False


def normalize_sym_map(m: Optional[Dict[Union[str, sp.Symbol], float]]) -> Dict[sp.Symbol, float]:
    """Coerce keys to SymPy symbols and values to float."""
    out: Dict[sp.Symbol, float] = {}
    if not m:
        return out
    for k, v in m.items():
        s = k if isinstance(k, sp.Symbol) else sp.Symbol(str(k), real=True)
        out[s] = float(v)
    return out


def reachable_cloud_batched(
    chain: SerialChain,
    design_vals: Dict[Union[str, sp.Symbol], float],
    *,
    n_samples: int,
    revolute_range_deg: Tuple[float, float],
    prismatic_range: Tuple[float, float],
    seed: Optional[int] = 0,
) -> np.ndarray:
    """Approx reachable workspace via fast batched FK. Returns (N,3) EE positions in base frame."""
    if n_samples <= 0:
        return np.zeros((0, 3), dtype=float)

    rng = np.random.default_rng(seed)

    # Ensure compiled design is current (compile + cache)
    dmap = normalize_sym_map(design_vals)
    chain.fk_points(dmap, {s: 0.0 for s in chain.q_syms}, include_ee=True)

    compiled = getattr(chain, "_compiled", None)
    if compiled is None:
        raise RuntimeError("SerialChain compiled design is missing; FK compile failed.")

    joints_def = getattr(chain, "_joints_def")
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


def workspace_mesh_from_points(points: np.ndarray):
    """Convex hull Mesh3d payload from points; returns (x,y,z,i,j,k) or None."""
    if (not HAVE_SCIPY) or points is None or points.shape[0] < 4:
        return None
    try:
        hull = ConvexHull(points)
        faces = hull.simplices  # (F,3)
        x = points[:, 0]
        y = points[:, 1]
        z = points[:, 2]
        i = faces[:, 0]
        j = faces[:, 1]
        k = faces[:, 2]
        return x, y, z, i, j, k
    except Exception:
        return None
