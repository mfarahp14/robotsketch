# Says where in the camera's picture the tag ended up, and where the browser had it. Started by run.sh, which stops it.
import signal
import sys

import rclpy
from apriltag_msgs.msg import AprilTagDetectionArray
from rclpy.signals import SignalHandlerOptions

expected, out = [float(v) for v in open(sys.argv[1]).read().split()], sys.argv[2]
seen, pictures = [], 0


def save():
    with open(out, "w") as f:
        if not seen:
            f.write(f"no tag in any of {pictures} pictures\n")
            return
        x, y = seen[-1]
        f.write(f"tag seen in {len(seen)} of {pictures} pictures, ends {((x - expected[0]) ** 2 + (y - expected[1]) ** 2) ** 0.5:.0f} pixels from where it should and {abs(x - 320):.0f} beside the middle\n")


def look(msg):
    global pictures
    pictures += 1
    if msg.detections:
        seen.append((msg.detections[0].centre.x, msg.detections[0].centre.y))
    save()


running = [True]
rclpy.init(signal_handler_options=SignalHandlerOptions.NO)
signal.signal(signal.SIGTERM, lambda *_: running.clear())
node = rclpy.create_node("sees")
node.create_subscription(AprilTagDetectionArray, "/detections", look, 10)
save()
while running:
    rclpy.spin_once(node, timeout_sec=0.2)
