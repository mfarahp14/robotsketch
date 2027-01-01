# Glossary

**Robot**: what a URDF describes: links held together by joints.

**Snippet**: a reusable behaviour with blanks to fill in, such as "sweep a joint".

**Step**: one filled-in snippet in a program.

**Program**: the steps of a robot, run from top to bottom.

**Pose**: a saved, named position for the robot's joints.

**Motors**: what moves the exported robot: pretend ones that do exactly as told, or Gazebo's, which have weight, limited strength and contact.

**Check-up**: the look over an imported robot for mistakes that would fail later. Each mistake is a **finding**, and may come with a **fix**.

**Session**: the open robot together with everything that belongs to it: its 3D files, poses, program, undo history and saved copy.
