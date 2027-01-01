// Draws a Robot at given joint positions. Knows nothing about presets, snippets or files.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { type Assets, findAsset } from "./assets";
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
  private positions: Positions = {};
  private loading = 0;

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

  /** Shows a robot. Returns the meshes that couldn't be drawn, as written in the URDF. */
  async show(robot: Robot, assets: Assets, positions: Positions, refit: boolean): Promise<string[]> {
    const turn = ++this.loading;
    this.robot = robot;
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); }
    });
    this.body.clear();
    this.links = new Map(robot.links.map((l) => [l.name, new THREE.Group()]));
    for (const g of this.links.values()) { g.matrixAutoUpdate = false; this.body.add(g); }

    const failed = new Set<string>();
    const pending: Promise<void>[] = [];
    for (const link of robot.links) for (const shape of link.shapes) {
      const holder = new THREE.Group();
      holder.applyMatrix4(poseMatrix(shape.pose));
      this.links.get(link.name)!.add(holder);
      const g = shape.geometry;
      if (g.kind !== "mesh") { holder.add(solid(shape)); continue; }
      holder.scale.set(...g.scale);
      pending.push(loadMesh(g.filename, assets, shape).then(
        (o) => { if (turn === this.loading) holder.add(o); },
        () => { failed.add(g.filename); },
      ));
    }
    this.pose(positions);
    if (refit) this.fit();
    await Promise.all(pending);
    if (turn !== this.loading) return [];
    this.pose(this.positions);
    if (refit && pending.length) this.fit();
    return [...failed];
  }

  pose(positions: Positions): void {
    this.positions = positions;
    if (!this.robot) return;
    for (const [name, m] of forwardKinematics(this.robot, positions)) this.links.get(name)!.matrix.copy(m);
    this.body.updateMatrixWorld(true);
    this.draw();
  }

  private fit(): void {
    const box = new THREE.Box3().setFromObject(this.body);
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const narrow = Math.min(1, this.camera.aspect);
    const distance = (Math.max(ball.radius, 0.05) * 1.35) / (Math.sin((this.camera.fov * Math.PI) / 360) * narrow);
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

async function loadMesh(filename: string, assets: Assets, shape: Shape): Promise<THREE.Object3D> {
  const path = findAsset(assets, filename);
  if (!path) throw new Error("missing");
  const bytes = assets.get(path)!;
  const text = () => new TextDecoder().decode(bytes);
  const ext = path.split(".").pop()!.toLowerCase();
  if (ext === "stl") {
    const geometry = new STLLoader().parse(bytes.slice().buffer);
    geometry.computeVertexNormals(); // many exporters leave these as zeros, which draws black
    return new THREE.Mesh(geometry, paint(shape.color));
  }
  let object: THREE.Object3D;
  if (ext === "obj") object = new OBJLoader().parse(text());
  else if (ext === "dae") {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      const image = findAsset(assets, decodeURIComponent(url));
      return image ? URL.createObjectURL(new Blob([assets.get(image)!.slice()])) : url;
    });
    const parsed = new ColladaLoader(manager).parse(text(), "");
    if (!parsed) throw new Error("unreadable");
    object = parsed.scene;
    object.quaternion.identity(); // three.js turns z-up files to y-up; URDF is already z-up
  } else throw new Error("unsupported");
  if (shape.color || ext === "obj") object.traverse((o) => { if (o instanceof THREE.Mesh) o.material = paint(shape.color); });
  return object;
}
