"""Records how closely joints follow their targets, until stopped. Usage: watch.py <summary file>"""
import signal
import sys

import rclpy
from control_msgs.msg import JointTrajectoryControllerState
from rclpy.node import Node

worst, seen = {}, {}


def on_state(m):
    for name, want, at in zip(m.joint_names, m.reference.positions, m.feedback.positions):
        if want == want and at == at:
            worst[name] = max(worst.get(name, 0), abs(want - at))
            low, high = seen.get(name, (at, at))
            seen[name] = (min(low, at), max(high, at))


running = [True]
signal.signal(signal.SIGTERM, lambda *_: running.clear())
rclpy.init(signal_handler_options=rclpy.signals.SignalHandlerOptions.NO)
node = Node("watch")
node.create_subscription(JointTrajectoryControllerState, "/joints_controller/controller_state", on_state, 50)
while running:
    rclpy.spin_once(node, timeout_sec=0.1)
strayed = {k: round(v, 2) for k, v in worst.items() if v > 0.1}
moved = max((high - low for low, high in seen.values()), default=0)
with open(sys.argv[1], "w") as f:
    f.write(("nothing recorded" if not worst else "hardly moved" if moved < 0.002 else f"strayed {strayed}" if strayed else "followed") + "\n")
