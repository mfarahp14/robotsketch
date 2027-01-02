# robot-sketch

[![PyPI - Version](https://img.shields.io/pypi/v/robot-sketch.svg)](https://pypi.org/project/robot-sketch)
[![PyPI - Python Version](https://img.shields.io/pypi/pyversions/robot-sketch.svg)](https://pypi.org/project/robot-sketch)

-----

## Browser tool

`web/` is a browser app for sketching a robot and getting ROS 2 code out of it:

1. Pick a simple robot (arm, pan-tilt, gripper on a slide, rover), open one of about 90 real ones, or import a URDF with its meshes.
   An imported robot gets a check-up: missing weights, impossible inertia, wrong units and more, most with a one-click fix.
2. Set its variables.
3. Build a program from snippets (go to a pose, sweep a joint, pick up and put down, scan an area, drive and turn on wheels, find a printed tag with a camera) and watch it play.
   Every snippet has a lesson: a page that explains it, plays an example you can change, and shows the Python behind it line by line.
4. Export a URDF, or a ROS 2 Jazzy project. `bash start.sh` runs it with pretend motors, and `bash start.sh gazebo` runs it with real physics.

```console
cd web
npm install
npm run dev      # develop
npm run build    # writes one self-contained file, web/dist/index.html
```

Real robots come from their makers' own repositories, at exact versions listed by [robot_descriptions](https://github.com/robot-descriptions/robot_descriptions.py). Each keeps its maker's licence, which the app shows. `web/library/report.md` says which are included, what was wrong with them and which were left out.

## Table of Contents

- [Installation](#installation)
- [License](#license)

## Installation

```console
pip install robot-sketch
```

## License

`robot-sketch` is distributed under the terms of the [MIT](https://spdx.org/licenses/MIT.html) license.
