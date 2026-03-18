from robot_sketch import SerialChain, R, P, Point, preview

robot = SerialChain.world_home(
    joints=[
        R("z", (0,0,0)),          # q1
        R("y", (0,0,"l1")),       # q2
        P("x", ("l2",0,"l1"), q="l3"),  # l3 is now the prismatic extension
    ],
    ee_at=("l2", 0, "l1"),        # EE at joint 3 origin at home
)


preview(robot, task=Point(0.5,0.2,0.3), init_design={"l1":0.4,"l2":0.3,"l3":0.2})
