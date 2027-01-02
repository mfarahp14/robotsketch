"""Asks Gazebo where a robot is, over and over until stopped, and says how far it ended from where its program should bring it.
Counted from where it stood when the program began, as a robot can roll a little while it's being put down.
Usage: where.py <robot's name> <file with x, y and facing> <the run's messages> <summary file>"""
import math
import re
import signal
import subprocess
import sys

name, plan, messages, summary = sys.argv[1:]
running, began, last = [True], None, None
signal.signal(signal.SIGTERM, lambda *_: running.clear())


def has_begun():
    try:
        with open(messages, errors="replace") as f:
            return "Step 1" in f.read()
    except FileNotFoundError:
        return False


while running:
    try:
        said = subprocess.run(["gz", "model", "-m", name, "-p"], capture_output=True, text=True, timeout=10).stdout
    except subprocess.TimeoutExpired:
        continue
    found = re.findall(r"\[(-?[\d.e-]+) (-?[\d.e-]+) (-?[\d.e-]+)\]", said)
    if len(found) == 2:
        last = float(found[0][0]), float(found[0][1]), float(found[1][2])
        if began is None or not has_begun():
            began = last
if last:
    with open(plan) as f:
        x, y, facing = map(float, f.read().split())
    forwards, left = last[0] - began[0], last[1] - began[1]
    c, s = math.cos(began[2]), math.sin(began[2])
    off = math.hypot(forwards * c + left * s - x, left * c - forwards * s - y)
    turned = math.degrees(math.remainder(last[2] - began[2] - facing, 2 * math.pi))
    with open(summary, "w") as f:
        f.write(f"ended {off * 100:.1f} cm and {abs(turned):.1f} degrees from where it should\n")
