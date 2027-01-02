"""Asks Gazebo where the block is, over and over until stopped, and says whether it was carried as it should and where it ended.
Usage: block.py <file with how far it should get, and x, y and z of where it should end, from where it began> <summary file>"""
import math
import re
import signal
import subprocess
import sys

plan, summary = sys.argv[1:]
running, began, last, far = [True], None, None, 0.0
signal.signal(signal.SIGTERM, lambda *_: running.clear())
while running:
    try:
        said = subprocess.run(["gz", "model", "-m", "block", "-p"], capture_output=True, text=True, timeout=10).stdout
    except subprocess.TimeoutExpired:
        continue
    found = re.findall(r"\[(-?[\d.e-]+) (-?[\d.e-]+) (-?[\d.e-]+)\]", said)
    if len(found) == 2:
        last = [float(v) for v in found[0]]
        began = began or last
        far = max(far, math.dist(began, last))
with open(plan) as f:
    should, *end = map(float, f.read().split()[:4])
with open(summary, "w") as f:
    if last is None:
        f.write("no block was there\n")
    else:
        off = math.dist([a - b for a, b in zip(last, began)], end)
        f.write(f"block got {far * 100:.1f} of {should * 100:.1f} cm away and ended {off * 100:.1f} cm from where it should\n")
