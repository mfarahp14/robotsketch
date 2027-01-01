#!/usr/bin/env bash
# Builds and starts the robot.
#   bash start.sh               runs your browser program with pretend motors
#   bash start.sh gazebo        runs it in Gazebo, with weight, strength and contact
#   bash start.sh mine          runs my_program.py, your own copy to edit
#   bash start.sh gazebo mine   both
set -eo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
PACKAGE="__PACKAGE__"

stop() { # what was happening, then what to do about it
  printf '\n--------------------------------------------------\nStopped while %s.\n' "$1"
  shift
  printf '%s\n' "$@"
  exit 1
}

motors=pretend
program=browser_program
options=()
for word in "$@"; do
  case "$word" in
    gazebo) motors=gazebo ;;
    mine) program=my_program ;;
    *:=*) options+=("$word") ;;
    *) stop "reading the command" "\"$word\" isn't something this understands. Try: bash start.sh, bash start.sh gazebo, bash start.sh mine" ;;
  esac
done
# In Gazebo one window is enough. Add rviz:=true to have both.
[ "$motors" = gazebo ] && options=("rviz:=false" "${options[@]}")

echo "[1/4] Looking for ROS 2"
if ! command -v ros2 >/dev/null; then
  [ -f /opt/ros/jazzy/setup.bash ] || stop "looking for ROS 2" "ROS 2 Jazzy isn't installed. Follow https://docs.ros.org/en/jazzy/Installation.html and run this again."
  source /opt/ros/jazzy/setup.bash
fi
command -v colcon >/dev/null || stop "looking for ROS 2" "The build tool colcon is missing. Install it with:" "  sudo apt install python3-colcon-common-extensions"

echo "[2/4] Checking what's installed"
missing=$(python3 "src/$PACKAGE/$PACKAGE/motors.py" "$motors") || stop "checking what's installed" "The messages above say why."
[ -z "$missing" ] || stop "checking what's installed" "Some parts of ROS are missing. Install them with:" "  sudo apt install $missing"

if [ "$program" = my_program ]; then
  code="src/$PACKAGE/$PACKAGE"
  if [ ! -f "$code/my_program.py" ]; then
    cp "$code/browser_program.py" "$code/my_program.py"
    sed -i '1s/.*/"""Your program. Edit it freely: re-exporting never touches this file./; 3s/.*/Run it with: bash start.sh mine/' "$code/my_program.py"
    echo "Created $code/my_program.py for you to edit."
  fi
fi

echo "[3/4] Building"
mkdir -p log
if ! colcon build --packages-select "$PACKAGE" >log/build.txt 2>&1; then
  cat log/build.txt
  stop "building" "The messages above say why. They're also in $PWD/log/build.txt"
fi
source install/setup.bash

echo "[4/4] Starting the robot"
export ROBOT_REPORT="$PWD/log/report.txt"
rm -f "$ROBOT_REPORT"
code=0
cancelled=
trap 'cancelled=1' INT TERM # Ctrl-C also reaches the robot, which then stops by itself
ros2 launch "$PACKAGE" start.launch.py "motors:=$motors" "program:=$program" "${options[@]}" || code=$?
[ -z "$cancelled" ] || exit 0
if [ -f "$ROBOT_REPORT" ]; then
  printf '\n--------------------------------------------------\n'
  cat "$ROBOT_REPORT"
  exit 1
fi
exit "$code"
