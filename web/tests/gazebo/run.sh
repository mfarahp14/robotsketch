#!/bin/bash
# Runs exported projects in Gazebo, two at a time (JOBS=3 for more), and says how each went. Needs ROS 2 Jazzy ready in this shell.
# Usage, from web/:  bash tests/gazebo/run.sh arm rover fetch     (preset or library ids; none means all of them)
# Prints: id, exit code (0 = the program finished), then followed / strayed / hardly moved. Finishing isn't enough:
# a joint that strayed more than 0.1 rad or m, even for a moment, was not under control.
# For a program that picks something up it says whether the block went along, and where it ended.
# For a program that looks for the tag it says in how many pictures the tag was, and where in the picture it ended. Add _camera to a
# starting robot's id (arm_camera) to put a camera on its hand, or to a library robot's to have it look with its own (fetch_camera).
# For a robot that drives it also says how far from the right place it ended up, which its wheels can't tell.
export HERE=$(cd "$(dirname "$0")" && pwd) OUT=${OUT:-$(mktemp -d)} SECONDS_EACH=${SECONDS_EACH:-150}
echo "projects and logs: $OUT"
cd "$HERE/../.." || exit 1
ids=$(IFS=,; echo "$*")
if [ -n "$ids" ]; then export ROBOTS=$ids; fi
GAZEBO_OUT=$OUT npx vitest run tests/gazebo/make.test.ts > "$OUT/make.txt" 2>&1 || { tail -20 "$OUT/make.txt"; exit 1; }
one() {
  cd "$OUT/$1"/*_ws || exit
  export ROS_DOMAIN_ID=$2 GZ_PARTITION=p$2 GZ_IP=127.0.0.1
  python3 "$HERE/watch.py" "$OUT/$1/followed.txt" & watcher=$!
  if [ -f "$OUT/$1/place.txt" ]; then python3 "$HERE/where.py" "$(ls src)" "$OUT/$1/place.txt" "$OUT/$1/run.txt" "$OUT/$1/ended.txt" & finder=$!; fi
  if [ -f "$OUT/$1/block.txt" ]; then python3 "$HERE/block.py" "$OUT/$1/block.txt" "$OUT/$1/carried.txt" & carrier=$!; fi
  if [ -f "$OUT/$1/sees.txt" ]; then python3 "$HERE/sees.py" "$OUT/$1/sees.txt" "$OUT/$1/seen.txt" & looker=$!; fi
  timeout -s INT -k 8 "$SECONDS_EACH" bash start.sh gazebo window:=false stay:=false > "$OUT/$1/run.txt" 2>&1 < /dev/null; code=$?
  kill $watcher $finder $carrier $looker; wait $watcher $finder $carrier $looker
  echo "$1: exit $code, $(cat "$OUT/$1/followed.txt")$(sed 's/^/, /' "$OUT/$1/ended.txt" "$OUT/$1/carried.txt" "$OUT/$1/seen.txt" 2>/dev/null | tr -d '\n')"
  [ $code = 0 ] || sed 's/^/    /' log/report.txt 2>/dev/null
}
export -f one
n=0; for d in "$OUT"/*/; do n=$((n + 1)); echo "$(basename "$d") $((n % 90 + 1))"; done | xargs -P "${JOBS:-2}" -L 1 bash -c 'one $0 $1'
