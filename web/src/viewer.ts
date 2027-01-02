// Draws a Robot at given joint positions. Knows nothing about presets, snippets or files.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Marks } from "./annotate";
import type { Assets } from "./assets";
import { BLOCK_COLOUR, type Block, TABLE_COLOUR, blockAt } from "./block";
import { still } from "./dom";
import { type Area, MARKED, Outlines, Shadows, Squares, Trail, flat, lights } from "./drawing";
import { Lookout } from "./lookout";
import type { Mark } from "./marks";
import { loadMesh, painting } from "./meshes";
import { PAPERS, paperFor } from "./paper";
import { FRONT } from "./stick";
import { type Sight, TAG_RANGE, type TagSpot } from "./sight";
import type { Stand, Trace } from "./trace";
import { type Place, START, baseMatrix } from "./wheels";
import { type Positions, type Robot, type Shape, forwardKinematics, poseMatrix } from "./robot";

const DEFAULT_COLOR: NonNullable<Shape["color"]> = [0.8, 0.8, 0.83, 1];
/** How long a new robot takes to be drawn and coloured in, and what it will do after that, in ms. */
const LINES = 620, COLOURS = 520, PLAN = 320;

/** Where the robot is looked at from, and whether the view still follows it by itself. */
export interface Eye { at: THREE.Vector3; to: THREE.Vector3; follows: boolean }

export class Viewer {
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26);
  private controls: OrbitControls;
  private links = new Map<string, THREE.Group>();
  private body = new THREE.Group();
  private block: Block | null = null;
  private things = new THREE.Group(); // the block, and then the tables it stands on
  private drawn = new THREE.Group().add(this.body, this.things);
  private lookout: Lookout;
  private robot: Robot | null = null;
  private squares = new Squares();
  private shadows = new Shadows();
  private outlines = new Outlines();
  private ink = new THREE.Scene(); // drawn last, over the outlines
  private trail: Trail;
  private marks: Marks;
  private times: number[] = [];
  private place: Place = START;
  private stand: Stand = { height: 0, centre: [0, 0] };
  /** The part of the view that nothing covers, in pixels from its bottom left corner. */
  private open: Area = { x: 0, y: 0, w: 1, h: 1 };
  private size = { w: 1, h: 1 };
  private begun = -Infinity; // when the robot began to be drawn
  /** The colour of the paper the robot is on. */
  paper: string = PAPERS.sky;

  /** `host` is filled with the drawing, and `clear` lies over the part of it that can be seen. */
  constructor(private host: HTMLElement, private clear: HTMLElement) {
    host.append(this.renderer.domElement);
    this.marks = new Marks(host);
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.camera.up.set(0, 0, 1); // ROS convention: z is up
    this.renderer.autoClear = false;
    this.body.matrixAutoUpdate = false;
    this.scene.add(...lights(), this.squares, this.drawn);
    this.lookout = new Lookout(host);
    this.drawn.add(this.lookout.sign);
    this.ink.add(this.trail = new Trail(this.renderer.getPixelRatio()), this.lookout.lines);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => this.draw());
    let held = { far: 0, at: new THREE.Vector3() };
    const far = () => this.camera.position.distanceTo(this.controls.target);
    this.controls.addEventListener("start", () => { held = { far: far(), at: this.controls.target.clone() }; });
    this.controls.addEventListener("end", () => { if (Math.abs(far() / held.far - 1) > 0.01 || held.at.distanceTo(this.controls.target) > held.far * 0.01) this.follows = false; });
    this.tapping();
    this.dragging();
    painting.arrived = () => this.draw();
    const sized = new ResizeObserver(() => this.resize());
    sized.observe(host);
    sized.observe(clear);
  }

  /** Takes on a robot, to be drawn by the next `pose`. 3D models that can't be read are left out. */
  show(robot: Robot, assets: Assets, stand: Stand): void {
    this.robot = robot;
    this.stand = stand;
    this.highlight([]);
    this.marks.show(null); // it may be about a part this one doesn't have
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
  /** Puts out something for it to pick up, to be shown by the next `pose`. */
  stock(block: Block | null): void {
    for (const o of this.meshes(this.things)) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    this.things.clear();
    this.block = block;
    if (!block) return;
    for (const { size, at, yaw } of [block, ...block.tables]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(...size), flat({ color: new THREE.Color(this.things.children.length ? TABLE_COLOUR : BLOCK_COLOUR) }));
      box.position.set(...at);
      box.rotation.z = yaw;
      this.things.add(box);
    }
  }
  /** Shows what its camera sees, and the tag it looks for, from the next `pose` on. With `alone`, only what it sees. Null shows neither. */
  watch(sight: Sight | null, alone = false): void { this.lookout.watch(sight, alone); }
  /** Puts the robot on paper of its own. One that's new here is drawn line by line. */
  present(isNew: boolean): void {
    this.paper = paperFor(this.robot!.name, this.colours());
    if (!isNew) return;
    if (!still()) this.begun = performance.now();
    this.fit(true);
  }
  get eye(): Eye { return { at: this.camera.position.clone(), to: this.controls.target.clone(), follows: this.follows }; }
  /** Looks from where it did before. */
  lookFrom({ at, to, follows }: Eye): void {
    this.camera.position.copy(at);
    this.controls.target.copy(to);
    this.controls.update();
    this.follows = follows;
    this.draw();
  }
  /** What colours the robot has, and how much of each. */
  private colours(): [string, number][] {
    const out: [string, number][] = [];
    this.body.updateMatrixWorld(true);
    for (const o of this.meshes()) {
      const { x, y, z } = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()), all = [o.material].flat() as THREE.MeshToonMaterial[];
      for (const m of all) out.push([`#${m.color.getHexString()}`, (x * y + y * z + z * x) / all.length]);
    }
    return out;
  }
  private meshes(of: THREE.Object3D = this.body): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    of.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
    return out;
  }

  /** Called when a part is tapped, with the place on it in the part's own frame. Dragging only turns the view. */
  tapped: ((link: string, point: [number, number, number]) => void) | null = null;
  /** Called when the tag was dragged to another place. */
  tagged: ((tag: TagSpot) => void) | null = null;
  /** Lets people drag the tag over the floor. It comes before turning the view, which would begin at the same press. */
  private dragging(): void {
    const canvas = this.renderer.domElement, ray = new THREE.Raycaster(), { sign } = this.lookout;
    const aim = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    };
    /** The sheet is thin, so a finger that only just misses it has it too. */
    const on = (e: PointerEvent) => {
      if (!sign.visible || !this.tagged) return false;
      aim(e);
      const at = ray.ray.intersectBox(new THREE.Box3().setFromObject(sign).expandByScalar(0.03), new THREE.Vector3());
      if (!at) return false;
      const robot = ray.intersectObject(this.body, true)[0]; // what's in front goes first
      return !robot || robot.distance > at.distanceTo(ray.ray.origin);
    };
    let held: { pointer: number; plane: THREE.Plane; off: THREE.Vector3; up: number; spot: TagSpot | null } | null = null;
    const point = (plane: THREE.Plane) => ray.ray.intersectPlane(plane, new THREE.Vector3());
    this.host.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas || e.button || !e.isPrimary || !on(e)) return;
      const at = new THREE.Vector3().setFromMatrixPosition(sign.matrixWorld), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -at.z), from = point(plane);
      if (!from) return;
      held = { pointer: e.pointerId, plane, off: at.clone().sub(from), up: at.z, spot: null };
      this.controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
      e.stopPropagation();
    }, true);
    canvas.addEventListener("pointermove", (e) => {
      if (!held) { if (e.pointerType === "mouse" && !e.buttons) canvas.classList.toggle("movable", !!on(e)); return; }
      if (e.pointerId !== held.pointer) return;
      aim(e);
      const p = point(held.plane)?.add(held.off);
      if (!p) return;
      held.spot = { away: Number(Math.min(TAG_RANGE.away.max, Math.max(TAG_RANGE.away.min, Math.hypot(p.x, p.y))).toFixed(2)), left: Math.round((Math.atan2(p.y, p.x) * 180) / Math.PI), up: Number(held.up.toFixed(2)) };
      this.lookout.hold(held.spot);
      this.draw();
    });
    const drop = (e: PointerEvent) => {
      if (e.pointerId !== held?.pointer) return;
      const spot = held?.spot;
      if (held) this.controls.enabled = true;
      held = null;
      if (spot) this.tagged!(spot);
    };
    canvas.addEventListener("pointerup", drop);
    canvas.addEventListener("pointercancel", (e) => {
      if (e.pointerId !== held?.pointer) return;
      held.spot = null;
      this.lookout.hold(null);
      drop(e);
      this.draw();
    });
  }
  /** Called when a mouse comes over another part, or over none. Says whether that part can be tapped. */
  hovered: ((link: string | null) => boolean) | null = null;

  private tapping(): void {
    const canvas = this.renderer.domElement, ray = new THREE.Raycaster();
    const under = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
      const hit = ray.intersectObject(this.body, true)[0];
      for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) for (const [link, group] of this.links) if (o === group) return { link, group, point: hit.point };
      return null;
    };
    let from: [number, number] | null = null, over: string | null = null, looking = false;
    const hover = (link: string | null) => {
      if (link === over || !this.hovered) return;
      over = link;
      canvas.style.cursor = this.hovered(link) ? "pointer" : "";
    };
    canvas.addEventListener("pointerdown", (e) => { from = e.button || !e.isPrimary ? null : [e.clientX, e.clientY]; });
    canvas.addEventListener("pointerup", (e) => {
      const at = from;
      from = null;
      if (!at || !this.tapped || Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 6) return;
      const part = under(e);
      if (part) this.tapped(part.link, part.group.worldToLocal(part.point.clone()).toArray());
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || e.buttons || looking) return;
      looking = true;
      requestAnimationFrame(() => { looking = false; hover(under(e)?.link ?? null); }); // finding the part takes a moment, so once a picture is enough
    });
    canvas.addEventListener("pointerleave", () => hover(null));
  }

  private own = new Map<THREE.Mesh, THREE.Mesh["material"]>(); // what marked parts are painted with otherwise
  /** Makes these links stand out until the next call. */
  highlight(names: string[]): void {
    for (const [mesh, material] of this.own) mesh.material = material;
    this.own.clear();
    for (const name of names) for (const mesh of this.meshes(this.links.get(name))) {
      this.own.set(mesh, mesh.material);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(() => MARKED) : MARKED;
    }
    this.draw();
  }

  /** Writes a size or a joint's range on the drawing until the next call. */
  mark(mark: Mark | null): void {
    this.marks.show(mark);
    this.draw();
  }

  /** Moves the joints, and the robot itself to a place on the floor. The camera goes along. `now` is how far into its program it is, for the line it draws, or null to leave that out. */
  pose(positions: Positions, place: Place, now: number | null): void {
    if (!this.robot) return;
    this.body.matrix.copy(baseMatrix(place, this.stand.centre)).premultiply(new THREE.Matrix4().makeTranslation(0, 0, this.stand.height));
    const moved = new THREE.Vector3(place.x - this.place.x, place.y - this.place.y, 0);
    this.place = place;
    if (moved.lengthSq()) {
      this.camera.position.add(moved);
      this.controls.target.add(moved);
      this.controls.update();
    }
    this.trail.visible = now !== null;
    if (now !== null) this.trail.upTo(Math.max(0, this.times.findLastIndex((t) => t <= now)));
    for (const [name, m] of forwardKinematics(this.robot, positions)) this.links.get(name)!.matrix.copy(m);
    this.body.updateMatrixWorld(true);
    if (this.block) {
      const thing = this.things.children[0], at = blockAt(this.block, now ?? 0, new Map([...this.links].map(([name, g]) => [name, g.matrixWorld])));
      at.decompose(thing.position, thing.quaternion, thing.scale);
    }
    this.lookout.pose(positions, place);
    this.look();
  }

  /** Takes on the lines the robot will draw, to be shown by the next `pose`. */
  plan({ times, limbs, way, size }: Trace): void {
    this.times = times;
    this.trail.show(limbs, way, times, size / 28);
    this.air = way ? [] : this.trail.air;
  }
  /** Moves the lines to where the robot starts its next round. */
  linesFrom(lap: Place): void {
    this.trail.matrix.copy(baseMatrix(lap, this.stand.centre));
    this.trail.updateMatrixWorld(true);
  }

  /** The space the robot takes up, with what it picks up and looks for. */
  private box(): THREE.Box3 {
    const box = new THREE.Box3().setFromObject(this.drawn);
    return box.isEmpty() ? box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)) : box;
  }
  /** The line it draws through the air, which belongs in the picture with it. Not for one that drives, as it leaves that behind. */
  private air: THREE.Vector3[] = [];
  /** Shows the whole robot and its line, from where it's being looked at, or from the front for a new one. */
  fit(fresh = false): void {
    const box = this.box(), robot = corners(box), back = fresh ? FRONT.clone() : this.camera.position.clone().sub(this.controls.target).normalize();
    const centre = box.getCenter(new THREE.Vector3()).lerp(box.setFromPoints([...robot, ...this.air]).getCenter(new THREE.Vector3()), 0.5); // between the robot's middle and that of it all
    const right = new THREE.Vector3().crossVectors(this.camera.up, back).normalize(), up = new THREE.Vector3().crossVectors(back, right);
    // Far enough back for every corner of its box to fit the open part of the view with room to move, and its line with a little less.
    const half = Math.tan((this.camera.fov * Math.PI) / 360) / this.size.h, tall = half * this.open.h, wide = half * this.open.w;
    const far = (points: THREE.Vector3[], room: number) => points.reduce((most, p) => { const c = p.clone().sub(centre); return Math.max(most, c.dot(back) + Math.max(Math.abs(c.dot(up)) / tall, Math.abs(c.dot(right)) / wide) / room); }, 0.05);
    const distance = Math.max(far(robot, 0.7), far(this.air, 0.9));
    this.controls.target.copy(centre);
    this.camera.position.copy(centre).addScaledVector(back, distance);
    this.controls.update();
    this.follows = true;
    this.draw();
  }
  /** Whether the view steps back when the robot outgrows it. Stops once someone zooms or slides the view themselves. */
  private follows = true;
  private look(): void { if (this.follows && this.outgrown()) this.fit(); else this.draw(); }
  /** Whether the robot or its line is about to leave the open part of the view. */
  private outgrown(): boolean {
    const box = new THREE.Box3().setFromObject(this.drawn), { x, y, w, h } = this.open;
    if (box.isEmpty()) return false;
    this.camera.updateMatrixWorld();
    return [...corners(box), ...this.air].some((p) => {
      const c = p.clone().project(this.camera);
      const across = ((c.x + 1) / 2) * this.size.w - x, up = ((c.y + 1) / 2) * this.size.h - y;
      return Math.min(across, w - across) < w * 0.025 || Math.min(up, h - up) < h * 0.025;
    });
  }
  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    const all = this.host.getBoundingClientRect(), seen = this.clear.getBoundingClientRect();
    this.size = { w, h };
    this.open = { x: seen.left - all.left, y: all.bottom - seen.bottom, w: seen.width || w, h: seen.height || h };
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, w / 2 - this.open.x - this.open.w / 2, this.open.y + this.open.h / 2 - h / 2, w, h); // what it looks at is in the middle of the open part
    this.look();
  }

  private waiting = false;
  /** Draws before the screen shows its next picture, however often it's asked to until then. */
  private draw(): void {
    if (this.waiting) return;
    this.waiting = true;
    requestAnimationFrame((now) => { this.waiting = false; this.drawNow(now); });
  }
  private drawNow(now: number): void {
    const { renderer, camera, controls, outlines } = this, since = now - this.begun, far = camera.position.distanceTo(controls.target);
    camera.near = far / 100;
    camera.far = far * 50;
    camera.updateProjectionMatrix();
    const box = this.box(), ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 2;
    const lines = ease(since / LINES), colours = ease((since - LINES * 0.7) / COLOURS);
    outlines.progress(lines, colours, new THREE.Color(getComputedStyle(this.host).backgroundColor));
    this.ink.visible = colours >= 1;
    const plan = ease((since - LINES * 0.7 - COLOURS) / PLAN);
    this.trail.fade(plan);
    this.picture(camera, box, colours);
    renderer.render(this.ink, camera);
    const sees = colours >= 1 && this.lookout.picture(this.host);
    if (sees) this.through(sees);
    this.marks.draw((link, point) => {
      const { x, y, z } = this.links.get(link)!.localToWorld(new THREE.Vector3(...point)).project(camera);
      return { x: ((x + 1) / 2) * this.size.w, y: ((1 - y) / 2) * this.size.h, z };
    });
    if (plan < 1) this.draw();
  }
  /** Draws what the robot's own camera sees in its frame, like the rest of the drawing but on lighter paper. */
  private through({ area, eye }: NonNullable<ReturnType<Lookout["picture"]>>): void {
    const { renderer, scene, squares, outlines } = this, { x, y, w, h } = area;
    eye.updateProjectionMatrix();
    squares.visible = false;
    outlines.find(renderer, scene, eye, area, 0.8);
    renderer.setScissor(x, y, w, h);
    renderer.setScissorTest(true);
    renderer.setClearColor(new THREE.Color(this.paper).lerp(new THREE.Color("#fff"), 0.55), 1);
    renderer.clear();
    renderer.setClearColor("#000", 0);
    squares.visible = true;
    renderer.render(scene, eye);
    renderer.setScissorTest(false);
    outlines.ink(renderer, area);
  }
  /** Draws the robot, which takes up `box`, on the floor. `dark` is how much of its shadow there is, and `weight` how thick its lines are. */
  private picture(camera: THREE.PerspectiveCamera, box: THREE.Box3, dark: number, weight = 1): void {
    const { renderer, scene, squares, outlines } = this, area = this.around(box, camera), size = box.getSize(new THREE.Vector3()).length(), c = box.getCenter(new THREE.Vector3());
    squares.lay(c.x, c.y, Math.max(size * 2, camera.position.distanceTo(c) * 1.1));
    squares.visible = false;
    outlines.find(renderer, scene, camera, area, weight);
    renderer.setClearColor("#000", 0);
    renderer.clear();
    this.shadows.draw(renderer, scene, camera, size / 42, dark);
    squares.visible = this.squared;
    const high = outlines.reached(area);
    if (high < area.y + area.h) {
      this.drawn.visible = false;
      renderer.render(scene, camera);
      this.drawn.visible = true;
      squares.visible = false;
      renderer.setScissor(0, 0, this.size.w, high);
      renderer.setScissorTest(true);
    }
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    outlines.ink(renderer, area);
  }
  private squared = true;
  /** The part of the picture a box lies in, with room for its outline. */
  private around(box: THREE.Box3, camera: THREE.PerspectiveCamera): Area {
    const { x: w, y: h } = this.renderer.getSize(new THREE.Vector2());
    camera.updateMatrixWorld();
    const at = corners(box).map((c) => c.applyMatrix4(camera.matrixWorldInverse));
    if (at.some((c) => c.z > -camera.near)) return { x: 0, y: 0, w, h }; // the camera is in among it
    for (const c of at) c.applyMatrix4(camera.projectionMatrix);
    const clamp = (v: number, most: number) => Math.min(most, Math.max(0, v)), xs = at.map((c) => ((c.x + 1) / 2) * w), ys = at.map((c) => ((c.y + 1) / 2) * h);
    const x = clamp(Math.min(...xs) - 4, w), y = clamp(Math.min(...ys) - 4, h);
    return { x, y, w: clamp(Math.max(...xs) + 4, w) - x, h: clamp(Math.max(...ys) + 4, h) - y };
  }
  /** The part of a picture that the robot and these points take up, from -1 to 1 both ways. Looks at every point of every shape, so it's slow. */
  private seen(camera: THREE.Camera, points: THREE.Vector3[]): THREE.Box2 {
    const all = new THREE.Box2(), at = new THREE.Vector3(), take = (p: THREE.Vector3) => { const { x, y } = p.project(camera); all.expandByPoint(new THREE.Vector2(x, y)); };
    for (const { geometry: { attributes: { position } }, matrixWorld } of this.meshes()) for (let i = 0; i < position.count; i++) take(at.fromBufferAttribute(position, i).applyMatrix4(matrixWorld));
    points.forEach(take);
    return all.isEmpty() ? all.set(new THREE.Vector2(-1, -1), new THREE.Vector2(1, 1)) : all;
  }
  /** A small picture of the robot alone on its paper, for the lists on the robot tab, with lines this thick. With `drawn`, also the lines it has drawn so far. */
  portrait(width: number, height: number, weight: number, drawn = false): string {
    const box = this.box(), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    const eye = new THREE.PerspectiveCamera(20, width / height, r, r * 20);
    eye.up.set(0, 0, 1);
    eye.position.copy(c).addScaledVector(FRONT, r * 6);
    eye.lookAt(c);
    eye.updateMatrixWorld(true);
    // Zoom in until it just fits, with as much room on either side of it, and above as below.
    const seen = this.seen(eye, drawn ? this.trail.drawn : []), across = seen.getSize(new THREE.Vector2()), middle = seen.getCenter(new THREE.Vector2());
    eye.zoom = 1.72 / Math.max(across.x, across.y);
    eye.setViewOffset(width, height, (middle.x * eye.zoom * width) / 2, (-middle.y * eye.zoom * height) / 2, width, height);
    const { renderer, outlines, scene } = this, size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
    outlines.progress(1, 1, new THREE.Color());
    scene.background = new THREE.Color(this.paper);
    this.squared = false;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    this.picture(eye, box, 0, weight);
    this.ink.visible = true;
    this.trail.planned.visible = false;
    this.trail.weight = weight;
    if (drawn) renderer.render(this.ink, eye);
    this.trail.planned.visible = true;
    this.trail.weight = 1;
    const picture = renderer.domElement.toDataURL("image/png");
    scene.background = null;
    this.squared = true;
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y);
    this.draw();
    return picture;
  }
}

const corners = ({ min, max }: THREE.Box3) => [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new THREE.Vector3(x, y, z))));

function paint(color: Shape["color"]): THREE.Material {
  const [r, g, b, a] = color ?? DEFAULT_COLOR;
  return flat({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), opacity: a });
}
/** The same look for a material that came with a 3D model. */
const repaint = (m: THREE.Material) => flat(m as THREE.MeshPhongMaterial);
function solid(shape: Shape): THREE.Mesh {
  const g = shape.geometry;
  const geometry = g.kind === "box" ? new THREE.BoxGeometry(...g.size)
    : g.kind === "cylinder" ? new THREE.CylinderGeometry(g.radius, g.radius, g.length, 48).rotateX(Math.PI / 2) // URDF cylinders stand along z
    : g.kind === "sphere" ? new THREE.SphereGeometry(g.radius, 32, 20) : new THREE.BufferGeometry();
  return new THREE.Mesh(geometry, paint(shape.color));
}

/** A copy of a 3D model with materials of its own, so parts can be coloured separately. */
function painted(model: THREE.Object3D, shape: Shape): THREE.Object3D {
  const copy = model.clone();
  copy.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (shape.color || !model.userData.coloured) o.material = paint(shape.color);
    else o.material = Array.isArray(o.material) ? o.material.map(repaint) : repaint(o.material);
  });
  return copy;
}
