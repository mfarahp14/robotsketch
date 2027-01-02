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
- Every snippet has a lesson that plays on the open robot, or on a borrowed one if that can't do it, and shows the Python behind it, line by line.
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

## Later: seeing

Connect ready-made computer vision and AI modules, without writing or training any. Not started; kept here so that nothing built before it gets in its way.

- **Same idea as snippets.** People choose what to look for and what to do about it. The export wires up an existing ROS 2 module and hides the setup.
- **What's new is reacting.** Programs are a fixed list of steps today, played the same in the browser and on the robot. "When you see it, go there" needs a step whose target is only known while running, and a stand-in object to play it with in the browser.
- **Order:** a camera on the robot, in Gazebo too. Then printed tags (AprilTags), which give a position in space with no training. Then detectors that name things, which also need a way to tell how far away they are. Larger AI models last.
- **The hard part isn't the module.** It's getting from a spot in a picture to a place the robot can reach. `reach.ts` does the second half in the browser; the exported project would need the same.
