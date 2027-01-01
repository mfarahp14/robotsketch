import numpy as np
import pytest
import sympy as sp

from robot_sketch import P, R, SerialChain


def arm():
    return SerialChain.world_home(joints=[R("z", (0, 0, 0)), R("y", (0, 0, "l1")), P("x", ("l2", 0, "l1"), q="reach")], ee_at=("l2", 0, "l1"))


@pytest.mark.parametrize("key", [str, sp.Symbol, lambda name: sp.Symbol(name, real=True)])
def test_design_values_work_by_name_or_symbol(key):
    tip = arm().fk_points({key("l1"): 0.5, key("l2"): 0.2})[-1]
    assert np.allclose(tip, [0.2, 0, 0.5])


def test_joints_move_by_name():
    tip = arm().fk_points({"l1": 0.5, "l2": 0.2}, {"reach": 0.1})[-1]
    assert np.allclose(tip, [0.3, 0, 0.5])


def test_unspecified_lengths_default():
    assert np.allclose(arm().fk_points({})[-1], [0.3, 0, 0.3])


def test_symbols_given_as_expressions():
    length = sp.Symbol("l1")
    chain = SerialChain.world_home(joints=[R("y", (0, 0, 0))], ee_at=(2 * length, 0, 0))
    assert [s.name for s in chain.design_syms] == ["l1"]
    assert np.allclose(chain.fk_points({"l1": 0.5})[-1], [1, 0, 0])


def test_position_cannot_use_a_joint_variable():
    with pytest.raises(ValueError, match="q1"):
        SerialChain.world_home(joints=[R("z", (0, 0, 0))], ee_at=("q1", 0, 0))
