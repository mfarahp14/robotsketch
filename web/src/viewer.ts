// Draws a Robot at given joint positions. Knows nothing about presets, snippets or files.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Assets } from "./assets";
import { loadMesh, painting } from "./meshes";
import { type Place, START, baseMatrix } from "./wheels";
import { type Positions, type Robot, type Shape, forwardKinematics, poseMatrix } from "./robot";

const DEFAULT_COLOR: NonNullable<Shape["color"]> = [0.8, 0.8, 0.83, 1];

/** Takes hold of parts of the robot and pulls them about. Points are in the link's own frame, targets in the robot's. */
export interface Hand {
  /** Whether this link can be pulled right now. */
  holds(link: string): boolean;
  pull(link: string, point: [number, number, number], target: [number, number, number]): void;
}

export class Viewer {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.005, 500);
  private controls: OrbitControls;
  private links = new Map<string, THREE.Group>();
  private body = new THREE.Group();
  private robot: Robot | null = null;
  private grid = floor();
  private path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#ff8a4c" }));
  private place: Place = START;
  /** The height of the robot's origin above the floor, and the point it turns about. */
  private stand: { height: number; centre: [number, number] } = { height: 0, centre: [0, 0] };

  constructor(private host: HTMLElement) {
    host.append(this.renderer.domElement);
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.scene.background = new THREE.Color("#2c2937");
    this.camera.up.set(0, 0, 1); // ROS convention: z is up
    const key = new THREE.DirectionalLight("#fff", 2.6);
    key.position.set(2, -3, 5);
    const fill = new THREE.DirectionalLight("#ffd9c2", 0.9);
    fill.position.set(-3, 2, 1);
    this.path.frustumCulled = false; // its points change
    this.body.matrixAutoUpdate = false;
    this.scene.add(new THREE.HemisphereLight("#fff", "#6b6580", 1.5), key, fill, this.grid, this.path, this.body);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => this.draw());
    this.grabbing();
    painting.arrived = () => this.draw();
    new ResizeObserver(() => this.resize()).observe(host);
  }

  /** Takes on a robot, to be drawn by the next `pose`. 3D models that can't be read are left out. */
  show(robot: Robot, assets: Assets, stand: Viewer["stand"]): void {
    this.robot = robot;
    this.stand = stand;
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); }
    });
    this.body.clear();
    this.links = new Map(robot.links.map((l) => [l.name, new THREE.Group()]));
    for (const g of this.links.values()) { g.matrixAutoUpdate = false; this.body.add(g); }
    for (const link of robot.links) for (const shape of link.shapes) {
      const holder = new THREE.Group(), g = shape.geometry;
      holder.applyMatrix4(poseMatrix(shape.pose));
      this.links.get(link.name)!.add(holder);
      if (g.kind !== "mesh") { holder.add(solid(shape)); continue; }
      holder.scale.set(...g.scale);
      try { holder.add(painted(loadMesh(g.filename, assets), shape)); } catch { /* the panel lists what's missing */ }
    }
  }

  /** What happens when parts are dragged. Without it, dragging only turns the view. */
  hand: Hand | null = null;

  private grabbing(): void {
    const canvas = this.renderer.domElement, ray = new THREE.Raycaster();
    let held: { link: string; point: THREE.Vector3; plane: THREE.Plane; id: number } | null = null;
    const aim = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
      return ray;
    };
    const under = (e: PointerEvent) => {
      const hit = this.hand && aim(e).intersectObject(this.body, true)[0];
      if (!hit) return null;
      for (const [link, group] of this.links) for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o === group) return this.hand!.holds(link) ? { link, at: hit.point } : null;
      return null;
    };
    // Before the camera controls get it, so that they stay still while a part is pulled.
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button || !e.isPrimary) return;
      const part = under(e);
      if (!part) return;
      this.controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
      held = {
        link: part.link, point: this.links.get(part.link)!.worldToLocal(part.at.clone()), id: e.pointerId,
        plane: new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), part.at),
      };
      this.highlight([part.link]);
    }, { capture: true });
    canvas.addEventListener("pointermove", (e) => {
      if (!held) { if (e.pointerType === "mouse" && !e.buttons) canvas.style.cursor = under(e) ? "grab" : ""; return; }
      const to = e.pointerId === held.id && aim(e).ray.intersectPlane(held.plane, new THREE.Vector3());
      if (to) this.hand?.pull(held.link, held.point.toArray(), this.body.worldToLocal(to).toArray());
    });
    for (const end of ["pointerup", "pointercancel"] as const) canvas.addEventListener(end, (e) => {
      if (e.pointerId !== held?.id) return;
      held = null;
      this.controls.enabled = true;
      canvas.style.cursor = "";
      this.highlight([]);
    });
  }

  /** Makes these links stand out until the next call. */
  highlight(names: string[]): void {
    for (const [name, group] of this.links) group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of [o.material].flat()) if ("emissive" in m) m.emissive.set(names.includes(name) ? "#e04a00" : "#000");
    });
    this.draw();
  }

  /** Moves the joints, and the robot itself to a place on the floor. The camera goes along. */
  pose(positions: Positions, place: Place): void {
    if (!this.robot) return;
    this.body.matrix.copy(baseMatrix(place, this.stand.centre)).premultiply(new THREE.Matrix4().makeTranslation(0, 0, this.stand.height));
    const moved = new THREE.Vector3(place.x - this.place.x, place.y - this.place.y, 0);
    this.place = place;
    if (moved.lengthSq()) {
      this.camera.position.add(moved);
      this.controls.target.add(moved);
      this.grid.position.set(Math.round(place.x), Math.round(place.y), 0); // whole squares, so the floor seems endless and still
      this.controls.update();
    }
    for (const [name, m] of forwardKinematics(this.robot, positions)) this.links.get(name)!.matrix.copy(m);
    this.body.updateMatrixWorld(true);
    this.draw();
  }

  /** Draws the way a robot with wheels will go. */
  plan(places: Place[]): void {
    const [cx, cy] = this.stand.centre;
    this.path.geometry.dispose();
    this.path.geometry = new THREE.BufferGeometry().setFromPoints(places.map((p) => new THREE.Vector3(p.x + cx, p.y + cy, 0.001)));
    this.draw();
  }

  fit(): void {
    const box = new THREE.Box3().setFromObject(this.body);
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const narrow = Math.min(1, this.camera.aspect);
    const distance = (Math.max(ball.radius, 0.05) * 1.35) / (Math.sin((this.camera.fov * Math.PI) / 360) * narrow);
    // Robots in the wrong units can be 1000 times too big or small, and still need to be seen.
    this.camera.near = Math.min(0.005, distance / 100);
    this.camera.far = Math.max(500, distance * 20);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(ball.center);
    this.camera.position.copy(ball.center).add(new THREE.Vector3(0.75, -1, 0.5).normalize().multiplyScalar(distance));
    this.controls.update();
    this.draw();
  }
  /** A small picture of the robot alone, for the library's list. */
  portrait(width: number, height: number): string {
    const box = new THREE.Box3().setFromObject(this.body), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    const eye = new THREE.PerspectiveCamera(20, width / height, r / 50, r * 50);
    eye.up.set(0, 0, 1);
    eye.position.copy(c).add(new THREE.Vector3(0.75, -1, 0.5).normalize().multiplyScalar(r * 5));
    eye.lookAt(c);
    // Zoom until the corners of its box just fit.
    eye.updateMatrixWorld(true);
    let most = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(box[i & 1 ? "max" : "min"].x, box[i & 2 ? "max" : "min"].y, box[i & 4 ? "max" : "min"].z).project(eye);
      most = Math.max(most, Math.abs(p.x), Math.abs(p.y));
    }
    eye.zoom = 0.92 / most;
    eye.updateProjectionMatrix();
    const was = this.scene.background, size = this.renderer.getSize(new THREE.Vector2()), ratio = this.renderer.getPixelRatio();
    this.grid.visible = this.path.visible = false;
    this.scene.background = new THREE.Color("#8d899c");
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height);
    this.renderer.render(this.scene, eye);
    const picture = this.renderer.domElement.toDataURL("image/png");
    this.grid.visible = this.path.visible = true;
    this.scene.background = was;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(size.x, size.y);
    this.draw();
    return picture;
  }
  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
  }
  private draw(): void { this.renderer.render(this.scene, this.camera); }
}

/** Squares of 10 cm, a line every metre standing out. Drawn cell by cell: some graphics drivers drop long lines that pass behind the camera. */
function floor(reach = 40): THREE.LineSegments {
  const at: number[] = [], colors: number[] = [], bright = new THREE.Color("#767088"), dim = new THREE.Color("#454055");
  for (let i = -reach; i <= reach; i++) for (let k = -reach; k < reach; k++) {
    at.push(i / 10, k / 10, 0, i / 10, (k + 1) / 10, 0, k / 10, i / 10, 0, (k + 1) / 10, i / 10, 0);
    for (let c = 0; c < 4; c++) colors.push(...(i % 10 ? dim : bright).toArray());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
}

function paint(color: Shape["color"]): THREE.MeshStandardMaterial {
  const [r, g, b, a] = color ?? DEFAULT_COLOR;
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), opacity: a, transparent: a < 1, roughness: 0.55, side: THREE.DoubleSide,
  });
}
function solid(shape: Shape): THREE.Mesh {
  const g = shape.geometry;
  const geometry = g.kind === "box" ? new THREE.BoxGeometry(...g.size)
    : g.kind === "cylinder" ? new THREE.CylinderGeometry(g.radius, g.radius, g.length, 40).rotateX(Math.PI / 2) // URDF cylinders stand along z
    : g.kind === "sphere" ? new THREE.SphereGeometry(g.radius, 32, 20) : new THREE.BufferGeometry();
  return new THREE.Mesh(geometry, paint(shape.color));
}

/** A copy of a 3D model with materials of its own, so parts can be coloured separately. */
function painted(model: THREE.Object3D, shape: Shape): THREE.Object3D {
  const copy = model.clone();
  copy.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (shape.color || !model.userData.coloured) o.material = paint(shape.color);
    else o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
  });
  return copy;
}
