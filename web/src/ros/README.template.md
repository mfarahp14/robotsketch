# __TITLE__ for ROS 2

Made with robotsketch. It needs **ROS 2 Jazzy** on Ubuntu 24.04.

## Run it

    bash start.sh

This builds the project, opens the 3D view and runs the program you made in the browser. The motors are pretend, so nothing real moves. Press Ctrl-C to stop.

## Write your own program

    bash start.sh mine

The first time, this copies the browser program to `src/__PACKAGE__/__PACKAGE__/my_program.py`. Edit that file and run the command again.

    robot.move_to({__EXAMPLE__}, seconds=2)   # degrees and metres
    robot.where()                                # where every joint is now
    robot.wait(1)

## What you can change

| File | What it's for |
|---|---|
| `my_program.py` | Your code. Exporting again never touches it. |
| `config/settings.yaml` | Saved poses and overall speed. Replaced when you export again. |
| `urdf/robot.urdf` | The robot: its shape, limits and motors. Replaced when you export again. |

To update, unzip a new export over this folder.

## Connect real motors

In `urdf/robot.urdf`, `mock_components/GenericSystem` is the pretend motor driver. Replace it with the `ros2_control` driver for your motors, and add the settings that driver asks for. Your programs stay the same.

Before powering real motors, set `speed` in `settings.yaml` low (0.1), keep clear of the robot, and have a physical emergency stop. Software limits are not a safety system.
