# core.py
# Minimal, teaching-friendly robot sketch / kinematics core (no plotting).

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple, Union

import re
import numpy as np
import sympy as sp


# -----------------------------
# Public types / helpers
# -----------------------------

Number = Union[int, float]
Scalar = Union[Number, sp.Expr, str]
Vec3 = Tuple[Scalar, Scalar, Scalar]
AxisLike = Union[str, Tuple[Number, Number, Number], Sequence[Number]]


@dataclass(frozen=True)
class Point:
    x: float
    y: float
    z: float

    def as_array(self) -> np.ndarray:
        return np.array([self.x, self.y, self.z], dtype=float)


def _parse_scalar(v: Scalar) -> sp.Expr:
    if isinstance(v, sp.Expr):
        # SymPy treats Symbol("l1") and Symbol("l1", real=True) as different, so every symbol here is made real.
        return v.xreplace({s: sp.Symbol(s.name, real=True) for s in v.free_symbols})
    if isinstance(v, (int, float)):
        return sp.Float(v)
    if isinstance(v, str):
        # Teaching-friendly: allow "pi" in strings like "pi/2"
        return _parse_scalar(sp.sympify(v, locals={"pi": sp.pi}))
    raise TypeError(f"Unsupported scalar type: {type(v)}")


def _parse_vec3(v: Vec3) -> Tuple[sp.Expr, sp.Expr, sp.Expr]:
    return (_parse_scalar(v[0]), _parse_scalar(v[1]), _parse_scalar(v[2]))


def _axis_to_unit(axis: AxisLike) -> np.ndarray:
    """Axis spec for joint axis or x_hint. Strings 'x','y','z' supported."""
    if isinstance(axis, str):
        ax = axis.lower().strip()
        if ax == "x":
            return np.array([1.0, 0.0, 0.0])
        if ax == "y":
            return np.array([0.0, 1.0, 0.0])
        if ax == "z":
            return np.array([0.0, 0.0, 1.0])
        raise ValueError(f"Unknown axis string: {axis}")
    a = np.array(list(axis), dtype=float).reshape(3)
    n = np.linalg.norm(a)
    if n < 1e-12:
        raise ValueError("Axis vector must be nonzero")
    return a / n


# -----------------------------
# Joint definitions (user-facing)
# -----------------------------

@dataclass(frozen=True)
class JointDef:
    kind: str  # "R" or "P"
    axis_base: np.ndarray  # unit vector in base at home
    at_base: Tuple[sp.Expr, sp.Expr, sp.Expr]  # joint origin in base at home (symbolic allowed)
    qsym: Optional[sp.Symbol] = None           # joint variable (auto if None)
    x_hint: Optional[np.ndarray] = None        # base-frame direction hint for joint-frame +X at home
    twist: float = 0.0                         # rotate frame about +Z at home (radians)


def R(
    axis: AxisLike,
    at: Vec3,
    q: Optional[Union[str, sp.Symbol]] = None,
    *,
    x_hint: Optional[AxisLike] = None,
    twist: float = 0.0,
) -> JointDef:
    qsym = None if q is None else sp.Symbol(str(q), real=True)
    xh = None if x_hint is None else _axis_to_unit(x_hint)
    return JointDef("R", _axis_to_unit(axis), _parse_vec3(at), qsym=qsym, x_hint=xh, twist=float(twist))


def P(
    axis: AxisLike,
    at: Vec3,
    q: Optional[Union[str, sp.Symbol]] = None,
    *,
    x_hint: Optional[AxisLike] = None,
    twist: float = 0.0,
) -> JointDef:
    qsym = None if q is None else sp.Symbol(str(q), real=True)
    xh = None if x_hint is None else _axis_to_unit(x_hint)
    return JointDef("P", _axis_to_unit(axis), _parse_vec3(at), qsym=qsym, x_hint=xh, twist=float(twist))


# -----------------------------
# Internal math (SE(3))
# -----------------------------

def _skew(w: np.ndarray) -> np.ndarray:
    wx, wy, wz = w
    return np.array([[0.0, -wz, wy],
                     [wz, 0.0, -wx],
                     [-wy, wx, 0.0]], dtype=float)


def _rot_from_axis_angle(axis_unit: np.ndarray, theta: float) -> np.ndarray:
    # Rodrigues
    w = axis_unit
    K = _skew(w)
    I = np.eye(3)
    return I + np.sin(theta) * K + (1.0 - np.cos(theta)) * (K @ K)


def _T(Rm: np.ndarray, p: np.ndarray) -> np.ndarray:
    Tm = np.eye(4, dtype=float)
    Tm[:3, :3] = Rm
    Tm[:3, 3] = p
    return Tm


def _invT(Tm: np.ndarray) -> np.ndarray:
    Rm = Tm[:3, :3]
    p = Tm[:3, 3]
    Ti = np.eye(4, dtype=float)
    Ti[:3, :3] = Rm.T
    Ti[:3, 3] = -Rm.T @ p
    return Ti


def _apply_T(Tm: np.ndarray, p: np.ndarray) -> np.ndarray:
    hp = np.ones(4, dtype=float)
    hp[:3] = p
    out = Tm @ hp
    return out[:3]


# -----------------------------
# Internal math (SE(3)) — symbolic (SymPy)
# -----------------------------

def _rotz_sym(theta: sp.Expr) -> sp.Matrix:
    """Symbolic rotation about +Z (right-hand rule)."""
    c = sp.cos(theta)
    s = sp.sin(theta)
    return sp.Matrix([[c, -s, 0],
                      [s,  c, 0],
                      [0,  0, 1]])


def _T_sym(Rm: sp.Matrix, p: sp.Matrix) -> sp.Matrix:
    """Symbolic homogeneous transform from R (3x3) and p (3x1)."""
    return sp.Matrix([
        [Rm[0, 0], Rm[0, 1], Rm[0, 2], p[0]],
        [Rm[1, 0], Rm[1, 1], Rm[1, 2], p[1]],
        [Rm[2, 0], Rm[2, 1], Rm[2, 2], p[2]],
        [0,        0,        0,        1],
    ])


def _invT_sym(Rm: sp.Matrix, p: sp.Matrix) -> sp.Matrix:
    """Symbolic inverse of a rigid transform [R, p]. Assumes R is orthonormal."""
    Rt = Rm.T
    return _T_sym(Rt, -Rt * p)


def _make_joint_frame_from_axis(
    z_axis_unit: np.ndarray,
    *,
    x_hint_unit: Optional[np.ndarray] = None,
    twist: float = 0.0,
) -> np.ndarray:
    """
    Construct an orthonormal frame R (base->joint) at home:
      - joint +Z aligns with z_axis_unit (the joint axis)
      - x_hint (if given) is treated as a direction and projected orthogonal to +Z
      - if x_hint is parallel to +Z, we fall back deterministically
      - optional twist rotates about joint +Z at home
    """
    z = z_axis_unit / np.linalg.norm(z_axis_unit)

    x = None
    if x_hint_unit is not None:
        xh = x_hint_unit / np.linalg.norm(x_hint_unit)
        xproj = xh - (xh @ z) * z
        if np.linalg.norm(xproj) >= 1e-8:
            x = xproj / np.linalg.norm(xproj)

    if x is None:
        ref = np.array([1.0, 0.0, 0.0])
        if abs(float(z @ ref)) > 0.95:
            ref = np.array([0.0, 1.0, 0.0])
        x = np.cross(ref, z)
        x /= np.linalg.norm(x)

    y = np.cross(z, x)
    y /= np.linalg.norm(y)

    Rm = np.column_stack([x, y, z])  # columns = joint frame axes in base

    if abs(twist) > 1e-12:
        Rz = _rot_from_axis_angle(np.array([0.0, 0.0, 1.0]), twist)
        Rm = Rm @ Rz

    return Rm


# -----------------------------
# Sorting helpers (natural sort)
# -----------------------------

_natural_re = re.compile(r"(\d+)")


def _natural_key(name: str) -> Tuple:
    parts = _natural_re.split(name)
    out: List[Union[str, int]] = []
    for p in parts:
        out.append(int(p) if p.isdigit() else p)
    return tuple(out)


# -----------------------------
# Compiled design (cached numeric)
# -----------------------------

@dataclass
class _CompiledDesign:
    T0_base_to_joint_home: List[np.ndarray]     # base->joint transforms at home (numeric)
    T_parent_to_joint_home: List[np.ndarray]    # parent->joint transforms at home (numeric)
    p_ee_in_last_home: np.ndarray               # EE point expressed in last-joint frame at home
    p_ee_base_home: np.ndarray                  # EE in base at home (for 0-joint chains)


# -----------------------------
# SerialChain
# -----------------------------

class SerialChain:
    """
    Kinematic chain defined by world/home joint frames.

    fk_points() returns "moving joint origins": the origins of each joint frame
    after applying upstream transforms and the joint's own motion.
    (At q=0 these coincide with the user-declared `at` positions in base.)
    """

    def __init__(self, joints: Sequence[JointDef], ee_home_base: Tuple[sp.Expr, sp.Expr, sp.Expr]):
        self._joints_def = list(joints)
        self._ee_home_base = ee_home_base

        # Auto-name q's q1, q2, ... unless explicitly provided
        q_counter = 1
        q_syms: List[sp.Symbol] = []
        fixed_defs: List[JointDef] = []
        for jd in self._joints_def:
            qsym = jd.qsym if jd.qsym is not None else sp.Symbol(f"q{q_counter}", real=True)
            q_counter += 1
            q_syms.append(qsym)
            fixed_defs.append(JointDef(
                kind=jd.kind,
                axis_base=jd.axis_base,
                at_base=jd.at_base,
                qsym=qsym,
                x_hint=jd.x_hint,
                twist=jd.twist,
            ))
        self._joints_def = fixed_defs
        self.q_syms = q_syms

        # Discover design symbols (everything in at/ee except q's)
        exprs = list(self._ee_home_base)
        for jd in self._joints_def:
            exprs.extend(jd.at_base)

        all_syms = sorted({s for e in exprs for s in e.free_symbols}, key=lambda s: _natural_key(s.name))
        q_set = set(self.q_syms)
        clash = sorted(s.name for s in all_syms if s in q_set)
        if clash:
            raise ValueError(f"{', '.join(clash)}: a position can't depend on a joint variable. Give the length another name.")
        self.design_syms = [s for s in all_syms if s not in q_set]

        # Precompute joint frame orientations at home
        self._R0 = [
            _make_joint_frame_from_axis(jd.axis_base, x_hint_unit=jd.x_hint, twist=jd.twist)
            for jd in self._joints_def
        ]

        # Lambdify home positions for speed
        self._p0_funcs = []
        if self.design_syms:
            for jd in self._joints_def:
                self._p0_funcs.append((
                    sp.lambdify(self.design_syms, jd.at_base[0], "numpy"),
                    sp.lambdify(self.design_syms, jd.at_base[1], "numpy"),
                    sp.lambdify(self.design_syms, jd.at_base[2], "numpy"),
                ))
            self._pee_func: Optional[tuple] = (
                sp.lambdify(self.design_syms, self._ee_home_base[0], "numpy"),
                sp.lambdify(self.design_syms, self._ee_home_base[1], "numpy"),
                sp.lambdify(self.design_syms, self._ee_home_base[2], "numpy"),
            )
        else:
            self._pee_func = None

        # Cache compiled design
        self._compiled: Optional[_CompiledDesign] = None
        self._compiled_design_vec: Optional[np.ndarray] = None

        # Cache symbolic FK/Jacobian (built lazily)
        self._sym_p_ee: Optional[sp.Matrix] = None
        self._sym_J: Optional[sp.Matrix] = None

    @classmethod
    def world_home(cls, joints: Sequence[JointDef], ee_at: Vec3) -> "SerialChain":
        return cls(joints=joints, ee_home_base=_parse_vec3(ee_at))

    # ---------- numeric evaluation helpers ----------

    def _get_design_vec(self, design_vals: Dict[Union[str, sp.Symbol], float]) -> np.ndarray:
        dmap: Dict[sp.Symbol, float] = {}
        for k, v in (design_vals or {}).items():
            s = sp.Symbol(str(k), real=True)
            dmap[s] = float(v)
        return np.array([float(dmap.get(s, 0.3)) for s in self.design_syms], dtype=float)

    @staticmethod
    def _eval_vec3_funcs(funcs, design_vec: np.ndarray) -> np.ndarray:
        fx, fy, fz = funcs
        return np.array([float(fx(*design_vec)), float(fy(*design_vec)), float(fz(*design_vec))], dtype=float)

    def _compile_design_if_needed(self, design_vec: np.ndarray):
        if self._compiled is not None and self._compiled_design_vec is not None:
            if design_vec.shape == self._compiled_design_vec.shape and np.allclose(design_vec, self._compiled_design_vec):
                return

        n = len(self._joints_def)

        # Evaluate joint origins and EE home point in base at home
        if self.design_syms:
            p0 = [self._eval_vec3_funcs(self._p0_funcs[i], design_vec) for i in range(n)]
            pee0 = self._eval_vec3_funcs(self._pee_func, design_vec)  # type: ignore[arg-type]
        else:
            p0 = [
                np.array([float(jd.at_base[0]), float(jd.at_base[1]), float(jd.at_base[2])], dtype=float)
                for jd in self._joints_def
            ]
            pee0 = np.array([float(self._ee_home_base[0]), float(self._ee_home_base[1]), float(self._ee_home_base[2])], dtype=float)

        # Base->joint transforms at home
        T0 = [_T(self._R0[i], p0[i]) for i in range(n)]

        # Parent->joint transforms at home
        T_parent_to_joint: List[np.ndarray] = []
        for i in range(n):
            T_parent = np.eye(4, dtype=float) if i == 0 else T0[i - 1]
            T_parent_to_joint.append(_invT(T_parent) @ T0[i])

        # EE in last-joint frame at home
        p_ee_in_last = _apply_T(_invT(T0[-1]), pee0) if n > 0 else pee0.copy()

        self._compiled = _CompiledDesign(
            T0_base_to_joint_home=T0,
            T_parent_to_joint_home=T_parent_to_joint,
            p_ee_in_last_home=p_ee_in_last,
            p_ee_base_home=pee0,
        )
        self._compiled_design_vec = design_vec.copy()

    # ---------- FK ----------

    def fk_points(
        self,
        design_vals: Dict[Union[str, sp.Symbol], float],
        q_vals: Optional[Dict[Union[str, sp.Symbol], float]] = None,
        include_ee: bool = True,
    ) -> np.ndarray:
        """
        Returns points in BASE frame:
          - base origin
          - each joint origin AFTER applying upstream transforms and this joint's motion
          - optional EE point rigidly attached to the last joint frame

        Note: at q=0, joint origins coincide with the user-declared `at` locations in base.
        """
        design_vec = self._get_design_vec(design_vals)
        self._compile_design_if_needed(design_vec)
        assert self._compiled is not None

        qmap: Dict[sp.Symbol, float] = {s: 0.0 for s in self.q_syms}
        if q_vals:
            for k, v in q_vals.items():
                s = sp.Symbol(str(k), real=True)
                if s in qmap:
                    qmap[s] = float(v)

        pts = [np.zeros(3, dtype=float)]
        Tcur = np.eye(4, dtype=float)

        for i, jd in enumerate(self._joints_def):
            Tcur = Tcur @ self._compiled.T_parent_to_joint_home[i]

            q = qmap[jd.qsym]  # type: ignore[index]
            if jd.kind == "R":
                Tcur = Tcur @ _T(_rot_from_axis_angle(np.array([0.0, 0.0, 1.0]), q), np.zeros(3))
            else:
                Tcur = Tcur @ _T(np.eye(3), np.array([0.0, 0.0, q], dtype=float))

            pts.append(Tcur[:3, 3].copy())

        if include_ee:
            if len(self._joints_def) > 0:
                pts.append(_apply_T(Tcur, self._compiled.p_ee_in_last_home))
            else:
                # 0-joint chain: EE is just a point in base
                pts.append(self._compiled.p_ee_base_home.copy())

        return np.vstack(pts)

    # ---------- Public API helpers ----------

    @property
    def joints(self) -> Tuple[JointDef, ...]:
        """Read-only joint definitions (safe to expose)."""
        return tuple(self._joints_def)

    @property
    def joint_kinds(self) -> List[str]:
        """Convenience: list like ['R','R','P',...]."""
        return [jd.kind for jd in self._joints_def]

    def compiled_home_transforms(
        self,
        design_vals: Dict[Union[str, sp.Symbol], float],
    ) -> Tuple[List[np.ndarray], List[np.ndarray]]:
        """Return numeric home transforms for the current design.

        Returns:
            (T0_base_to_joint_home, T_parent_to_joint_home)
        """
        design_vec = self._get_design_vec(design_vals)
        self._compile_design_if_needed(design_vec)
        assert self._compiled is not None
        return (
            list(self._compiled.T0_base_to_joint_home),
            list(self._compiled.T_parent_to_joint_home),
        )

    def fk_transforms(
        self,
        design_vals: Dict[Union[str, sp.Symbol], float],
        q_vals: Optional[Dict[Union[str, sp.Symbol], float]] = None,
        include_ee: bool = True,
    ) -> List[np.ndarray]:
        """Forward kinematics as SE(3) transforms (numeric).

        Returns a list of 4x4 transforms in BASE frame:
          - index 0: base frame (identity)
          - index i+1: joint i frame after applying upstream transforms and joint motion
          - optional last: EE frame (position set to EE point, orientation = last joint)
        """
        design_vec = self._get_design_vec(design_vals)
        self._compile_design_if_needed(design_vec)
        assert self._compiled is not None

        qmap: Dict[sp.Symbol, float] = {s: 0.0 for s in self.q_syms}
        if q_vals:
            for k, v in q_vals.items():
                s = sp.Symbol(str(k), real=True)
                if s in qmap:
                    qmap[s] = float(v)

        out: List[np.ndarray] = []
        Tcur = np.eye(4, dtype=float)
        out.append(Tcur.copy())

        for i, jd in enumerate(self._joints_def):
            Tcur = Tcur @ self._compiled.T_parent_to_joint_home[i]
            q = qmap[jd.qsym]  # type: ignore[index]
            if jd.kind == "R":
                Tcur = Tcur @ _T(_rot_from_axis_angle(np.array([0.0, 0.0, 1.0]), q), np.zeros(3))
            else:
                Tcur = Tcur @ _T(np.eye(3), np.array([0.0, 0.0, q], dtype=float))
            out.append(Tcur.copy())

        if include_ee:
            if len(self._joints_def) > 0:
                Tee = out[-1].copy()
                Tee[:3, 3] = _apply_T(out[-1], self._compiled.p_ee_in_last_home)
                out.append(Tee)
            else:
                Tee = np.eye(4, dtype=float)
                Tee[:3, 3] = self._compiled.p_ee_base_home.copy()
                out.append(Tee)

        return out


    # ---------- Symbolic FK + Jacobian ----------

    def fk_ee_symbolic(self) -> sp.Matrix:
        """Symbolic end-effector position p_ee(q, design) in BASE frame.

        Returns:
            SymPy Matrix of shape (3, 1).

        Notes:
            - Uses the same joint motion convention as numeric FK:
                Revolute: rotation about the joint frame's local +Z by q
                Prismatic: translation along the joint frame's local +Z by q
            - Home joint frame orientations are numeric (derived from axis/x_hint/twist),
              so the symbolic expression will include numeric constants in rotations.
            - Built once and cached; independent of numeric design substitutions.
        """
        if self._sym_p_ee is not None:
            return self._sym_p_ee

        n = len(self._joints_def)
        if n == 0:
            self._sym_p_ee = sp.Matrix(self._ee_home_base)
            return self._sym_p_ee

        # Base->joint home transforms T0_i = [R0_i, p0_i]
        R0: List[sp.Matrix] = [sp.Matrix(self._R0[i]) for i in range(n)]  # numeric -> SymPy
        p0: List[sp.Matrix] = [sp.Matrix(self._joints_def[i].at_base) for i in range(n)]  # (3,1)

        T0: List[sp.Matrix] = [_T_sym(R0[i], p0[i]) for i in range(n)]

        # Parent->joint home transforms A_i = inv(T0_{i-1}) * T0_i (A_0 = T0_0)
        A: List[sp.Matrix] = []
        for i in range(n):
            if i == 0:
                A.append(T0[0])
            else:
                A.append(_invT_sym(R0[i - 1], p0[i - 1]) * T0[i])

        # EE position expressed in last joint frame at home:
        #   pee_last = R_last^T * (pee_base_home - p_last_home)
        pee0 = sp.Matrix(self._ee_home_base)
        pee_last = R0[-1].T * (pee0 - p0[-1])

        # Multiply chain: T = A0 * M0(q0) * A1 * M1(q1) * ...
        Tcur = sp.eye(4)
        for i, jd in enumerate(self._joints_def):
            Tcur = Tcur * A[i]
            qi = jd.qsym  # type: ignore[assignment]
            assert qi is not None

            if jd.kind == "R":
                Mi = _T_sym(_rotz_sym(qi), sp.Matrix([0, 0, 0]))
            else:
                Mi = _T_sym(sp.eye(3), sp.Matrix([0, 0, qi]))

            Tcur = Tcur * Mi

        pee_h = sp.Matrix([pee_last[0], pee_last[1], pee_last[2], 1])
        out = Tcur * pee_h

        self._sym_p_ee = sp.Matrix([sp.simplify(out[0]), sp.simplify(out[1]), sp.simplify(out[2])])
        return self._sym_p_ee

    def jacobian_symbolic(self, *, simplify: bool = True) -> sp.Matrix:
        """Symbolic Jacobian of EE position wrt joint variables.

        Returns:
            SymPy Matrix of shape (3, dof), where dof = len(self.q_syms).
        """
        if self._sym_J is not None:
            return self._sym_J

        p = self.fk_ee_symbolic()  # (3,1)
        J = p.jacobian(self.q_syms)  # (3,dof)
        self._sym_J = sp.simplify(J) if simplify else J
        return self._sym_J

    def fk_ee_batch(
        self,
        design_vals: Dict[Union[str, sp.Symbol], float],
        q_samples: np.ndarray,
    ) -> np.ndarray:
        """Batched EE positions for many joint configurations.

        Args:
            design_vals: design parameters (symbols -> floats)
            q_samples: array of shape (N, dof) in the SAME order as self.q_syms

        Returns:
            ee_positions: array of shape (N, 3) in BASE frame
        """
        q = np.asarray(q_samples, dtype=float)
        if q.ndim != 2:
            raise ValueError("q_samples must have shape (N, dof)")
        dof = len(self._joints_def)
        if q.shape[1] != dof:
            raise ValueError(f"q_samples second dimension must be dof={dof}, got {q.shape[1]}")

        design_vec = self._get_design_vec(design_vals)
        self._compile_design_if_needed(design_vec)
        assert self._compiled is not None

        N = q.shape[0]

        # Extract constant parent->joint home transforms into R/p pieces.
        Rh = np.empty((dof, 3, 3), dtype=float)
        ph = np.empty((dof, 3), dtype=float)
        for i in range(dof):
            T = self._compiled.T_parent_to_joint_home[i]
            Rh[i] = T[:3, :3]
            ph[i] = T[:3, 3]

        # Current transform for each sample: R (N,3,3), p (N,3)
        Rcur = np.repeat(np.eye(3, dtype=float)[None, :, :], N, axis=0)
        pcur = np.zeros((N, 3), dtype=float)

        ez = np.array([0.0, 0.0, 1.0], dtype=float)

        for i, jd in enumerate(self._joints_def):
            # Apply constant home transform: (R,p) <- (R,p) * (Rh,ph)
            pcur = pcur + np.einsum("nij,j->ni", Rcur, ph[i])
            Rcur = np.einsum("nij,jk->nik", Rcur, Rh[i])

            qi = q[:, i]
            if jd.kind == "R":
                c = np.cos(qi)
                s = np.sin(qi)
                Rz = np.zeros((N, 3, 3), dtype=float)
                Rz[:, 0, 0] = c
                Rz[:, 0, 1] = -s
                Rz[:, 1, 0] = s
                Rz[:, 1, 1] = c
                Rz[:, 2, 2] = 1.0
                Rcur = np.einsum("nij,njk->nik", Rcur, Rz)
            else:
                # translate along local +Z by qi: p += R * (0,0,qi)
                pcur = pcur + (Rcur @ ez) * qi[:, None]

        if dof > 0:
            pee = self._compiled.p_ee_in_last_home
            pcur = pcur + np.einsum("nij,j->ni", Rcur, pee)
            return pcur
        else:
            # 0-joint chain: broadcast EE point
            return np.repeat(self._compiled.p_ee_base_home[None, :], N, axis=0)
