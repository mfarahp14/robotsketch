#!/usr/bin/env bash
# Builds and starts the robot.
#   bash start.sh        runs the program you made in the browser
#   bash start.sh mine   runs my_program.py, your own copy to edit
set -eo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
PACKAGE="__PACKAGE__"

if ! command -v ros2 >/dev/null; then
  if [ -f /opt/ros/jazzy/setup.bash ]; then
    source /opt/ros/jazzy/setup.bash
  else
    echo "ROS 2 Jazzy isn't installed. Follow https://docs.ros.org/en/jazzy/Installation.html and run this again."
    exit 1
  fi
fi

if ! command -v colcon >/dev/null; then
  echo "The build tool colcon is missing. Install it with:"
  echo "  sudo apt install python3-colcon-common-extensions"
  exit 1
fi

missing=()
for p in controller_manager hardware_interface joint_trajectory_controller joint_state_broadcaster robot_state_publisher rviz2; do
  ros2 pkg prefix "$p" >/dev/null 2>&1 || missing+=("$p")
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "Some ROS packages are missing (${missing[*]}). Install them with:"
  echo "  sudo apt install ros-jazzy-ros2-control ros-jazzy-ros2-controllers ros-jazzy-robot-state-publisher ros-jazzy-rviz2"
  exit 1
fi

program=browser_program
if [ "${1:-}" = "mine" ]; then
  shift
  program=my_program
  code="src/$PACKAGE/$PACKAGE"
  if [ ! -f "$code/my_program.py" ]; then
    cp "$code/browser_program.py" "$code/my_program.py"
    sed -i '1s/.*/"""Your program. Edit it freely: re-exporting never touches this file./; 3s/.*/Run it with: bash start.sh mine/' "$code/my_program.py"
    echo "Created $code/my_program.py for you to edit."
  fi
fi

colcon build --packages-select "$PACKAGE"
source install/setup.bash
ros2 launch "$PACKAGE" start.launch.py "program:=$program" "$@"
