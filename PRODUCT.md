# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Learners and makers: students and hobbyists with a robot idea or a URDF file who want it moving, and don't know ROS well yet.

## Product Purpose

Robotsketch takes someone from a robot, their own or a real one, to a ROS 2 project that runs. The browser part is the quick way in: open or build a robot, fix its mistakes, put a program together and watch it play. Success is the exported project running in Gazebo, and later on a real robot.

## Positioning

The program played in the browser is the program the exported ROS 2 project runs. Snippets ask for a robot's own variables, so the same snippet works on robots that look nothing alike.

## Operating Context

- Four stages, in order: robot, poses, program, export.
- Robots come from a few simple presets, a library of real robots, or an imported URDF with its 3D files.
- The export is for ROS 2 Jazzy. `bash start.sh` runs it with pretend motors, and `bash start.sh gazebo` with physics.
- Words used in the app are defined in `GLOSSARY.md`.

## Capabilities and Constraints

- The browser plays motion only. Weight, strength and contact need the exported project and Gazebo.
- Two-legged robots are held up by their base, because nothing here balances them.
- The app is one self-contained HTML file. Library robots are downloaded from their makers' repositories when opened, and keep their makers' licences.
- Pages on claude.ai can't download them, so that copy carries a few robots with it.
- Not done yet: driving real motors, and a try-out on an ordinary Ubuntu computer.

## Brand Commitments

- Name: Robotsketch.
- Plain language: words a beginner understands, and errors that say what went wrong and what to do.

## Evidence on Hand

- `web/library/report.md`: which real robots are included, what was wrong with each and which were left out.
- There are no users' quotes, case studies or usage numbers. Don't invent any.

## Product Principles

1. **Any robot.** Nothing is built for one robot only. Every URDF goes through the same steps.
2. **One opinionated way.** A recommended setup that works, in place of choices the user has to research.
3. **Plain language.** If a beginner would have to look it up, say it differently.
4. **The browser is enough to start.** No account, no server, and nothing to install until the ROS 2 part.
5. **A running project is the goal.** A feature earns its place by getting people to one sooner.
