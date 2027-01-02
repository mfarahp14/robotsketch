"""Starts the robot, the 3D view and one program."""
import os

import yaml
from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, LogInfo, OpaqueFunction, RegisterEventHandler, Shutdown, TimerAction
from launch.event_handlers import OnProcessExit
from launch_ros.actions import Node

from __PACKAGE__.motors import MOTORS
from __PACKAGE__.report import write_report

PACKAGE = "__PACKAGE__"


def start(context):
    option = context.launch_configurations
    yes = lambda name: option[name] == "true"
    motors = MOTORS[option["motors"]]
    share = get_package_share_directory(PACKAGE)
    settings = [os.path.join(share, "config", name) for name in motors.settings]
    with open(os.path.join(share, "urdf", "robot.urdf"), encoding="utf-8") as f:
        urdf = motors.describe(f.read().replace(MOTORS["pretend"].driver, motors.driver), settings)
    with open(settings[0], encoding="utf-8") as f:
        setup = yaml.safe_load(f)["controller_manager"]["ros__parameters"]
    names = [name for name, value in setup.items() if isinstance(value, dict)]
    clock = {"use_sim_time": motors.simulated_clock}

    spawner = Node(package="controller_manager", executable="spawner", output="screen", parameters=[clock],
                   arguments=[*names, *(a for file in settings for a in ("--param-file", file)), "--controller-manager-timeout", "60"])
    program = Node(package=PACKAGE, executable=option["program"], output="screen", parameters=[clock, {"camera": motors.camera}])

    def controllers_ready(event, _):
        if event.returncode and not context.is_shutdown:
            write_report("starting the motors", "The motor controllers didn't start. The messages above say why.")
            return Shutdown(reason="the motors didn't start")
        return [program, RegisterEventHandler(OnProcessExit(target_action=program, on_exit=program_done))]

    def program_done(event, _):
        if event.returncode:
            return Shutdown(reason="the program stopped early")
        if not yes("stay"):
            return Shutdown(reason="the program finished")
        # After Ctrl-C everything is closing anyway, which the short wait lets happen first.
        return TimerAction(period=0.5, actions=[
            OpaqueFunction(function=lambda now: [] if now.is_shutdown else [
                LogInfo(msg="The robot is still running so you can look at it. Press Ctrl-C to close everything.")])])

    return [
        Node(package="robot_state_publisher", executable="robot_state_publisher", parameters=[{"robot_description": urdf}, clock]),
        *motors.start(settings, yes("window")),
        spawner,
        *([Node(package="rviz2", executable="rviz2", arguments=["-d", os.path.join(share, "config", "view.rviz")], parameters=[clock])] if yes("rviz") else []),
        RegisterEventHandler(OnProcessExit(target_action=spawner, on_exit=controllers_ready)),
    ]


def generate_launch_description():
    return LaunchDescription([
        DeclareLaunchArgument("motors", default_value="pretend", choices=list(MOTORS)),
        DeclareLaunchArgument("program", default_value="browser_program"),
        DeclareLaunchArgument("rviz", default_value="true", description="Open the ROS 3D view"),
        DeclareLaunchArgument("window", default_value="true", description="Open Gazebo's window"),
        DeclareLaunchArgument("stay", default_value="true", description="Keep running after the program finishes"),
        OpaqueFunction(function=start),
    ])
