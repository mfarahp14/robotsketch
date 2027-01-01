"""Starts the robot with pretend motors, the 3D view and one program."""
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.conditions import IfCondition
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node

PACKAGE = "__PACKAGE__"


def generate_launch_description():
    share = get_package_share_directory(PACKAGE)
    controllers = os.path.join(share, "config", "controllers.yaml")
    with open(os.path.join(share, "urdf", "robot.urdf"), encoding="utf-8") as f:
        urdf = f.read()

    return LaunchDescription([
        DeclareLaunchArgument("program", default_value="browser_program"),
        DeclareLaunchArgument("rviz", default_value="true"),
        Node(package="robot_state_publisher", executable="robot_state_publisher", parameters=[{"robot_description": urdf}]),
        Node(package="controller_manager", executable="ros2_control_node", parameters=[controllers]),
        Node(package="controller_manager", executable="spawner", arguments=["joint_state_broadcaster", "joints_controller", "--param-file", controllers]),
        Node(package="rviz2", executable="rviz2", arguments=["-d", os.path.join(share, "config", "view.rviz")], condition=IfCondition(LaunchConfiguration("rviz"))),
        Node(package=PACKAGE, executable=LaunchConfiguration("program"), output="screen"),
    ])
