// Draws a Robot at given joint positions. Knows nothing about presets, snippets or files.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Assets } from "./assets";
import { loadMesh } from "./meshes";
import { type Positions, type Robot, type Shape, forwardKinematics, poseMatrix } from "./robot";

const DEFAULT_COLOR: NonNullable<Shape["color"]> = [0.8, 0.8, 0.83, 1];

export class Viewer {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.005, 500);
  private controls: OrbitControls;
  private links = new Map<string, THREE.Group>();
  private body = new THREE.Group();
  private robot: Robot | null = null;

  constructor(private host: HTMLElement) {
    host.append(this.renderer.domElement);
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.scene.background = new THREE.Color("#2c2937");
    this.camera.up.set(0, 0, 1); // ROS convention: z is up
    const key = new THREE.DirectionalLight("#fff", 2.6);
    key.position.set(2, -3, 5);
    const fill = new THREE.DirectionalLight("#ffd9c2", 0.9);
    fill.position.set(-3, 2, 1);
    const grid = new THREE.GridHelper(4, 40, "#767088", "#454055");
    grid.rotation.x = Math.PI / 2;
    this.scene.add(new THREE.HemisphereLight("#fff", "#6b6580", 1.5), key, fill, grid, this.body);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => this.draw());
    new ResizeObserver(() => this.resize()).observe(host);
  }

  /** Shows a robot. 3D models that can't be read are left out. */
  show(robot: Robot, assets: Assets, positions: Positions, refit: boolean): void {
    this.robot = robot;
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
    this.pose(positions);
    if (refit) this.fit();
  }

  /** Makes these links stand out until the next call. */
  highlight(names: string[]): void {
    for (const [name, group] of this.links) group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of [o.material].flat()) if ("emissive" in m) m.emissive.set(names.includes(name) ? "#e04a00" : "#000");
    });
    this.draw();
  }

  pose(positions: Positions): void {
    if (!this.robot) return;
    for (const [name, m] of forwardKinematics(this.robot, positions)) this.links.get(name)!.matrix.copy(m);
    this.body.updateMatrixWorld(true);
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
