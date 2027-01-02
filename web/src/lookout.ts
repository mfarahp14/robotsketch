// The tag in the 3D view, the lines from the robot's camera to what it has in its picture, and that picture itself. Knows nothing about programs.
import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { h } from "./dom";
import { type Area, INK, PEN, flat } from "./drawing";
import { PICTURE, PATTERN, SHEET, TAG_SIZE, TALL, type Sight, type TagSpot, corners, tagMatrix } from "./sight";
import { tagStand } from "./ros/tag";
import type { Positions } from "./robot";
import type { Place } from "./wheels";

const pattern = (() => {
  const n = PATTERN.length, paper = [255, 255, 255, 255], black = [26, 29, 66, 255], t = new THREE.DataTexture(Uint8Array.from(PATTERN.toReversed().flatMap((row) => [...row].flatMap((c) => (c === "1" ? paper : black)))), n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
})();

export class Lookout {
  /** The tag on its post, to be put among the things that are drawn. */
  readonly sign = new THREE.Group();
  /** The lines from the camera, to be put among the ink. */
  readonly lines: LineSegments2;
  /** The frame round the camera's picture, on the page. */
  readonly frame: HTMLElement;
  private reach = new LineMaterial({ color: INK, linewidth: 1.5, transparent: true });
  private mark = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  private says = h("figcaption");
  private eye = new THREE.PerspectiveCamera();
  private sight: Sight | null = null;
  /** Where the tag is while someone drags it. */
  private held: TagSpot | null = null;
  private last: [Positions, Place] | null = null;

  constructor(host: HTMLElement) {
    this.lines = new LineSegments2(new LineSegmentsGeometry(), this.reach);
    this.lines.frustumCulled = false;
    this.mark.setAttribute("viewBox", `0 0 ${PICTURE.width} ${PICTURE.height}`);
    this.mark.setAttribute("aria-hidden", "true");
    this.frame = h("figure", { id: "sees", hidden: "" }, h("div", {}, this.mark), this.says);
    this.sign.matrixAutoUpdate = false;
    host.append(this.frame);
  }

  /** Takes on a camera and a tag, or none. With `alone` there's no tag, only what the camera sees. */
  watch(sight: Sight | null, alone = false): void {
    this.sight = sight;
    this.held = null;
    this.frame.hidden = !sight;
    this.lines.visible = !!sight;
    this.sign.visible = !!sight && !alone;
    this.sign.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.sign.clear();
    if (this.sign.visible) this.build(sight!.tag);
  }
  get watching(): boolean { return !!this.sight; }
  private build(tag: TagSpot): void {
    for (const [i, { size, at }] of tagStand(tag).entries()) {
      const part = i ? new THREE.Mesh(new THREE.BoxGeometry(...size), flat({ color: new THREE.Color("#f5f5fa") }))
        : new THREE.Mesh(new THREE.PlaneGeometry(SHEET, SHEET).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))), flat({ color: new THREE.Color("#fff"), map: pattern }));
      part.position.set(...at);
      this.sign.add(part);
    }
  }
  private get tag(): TagSpot { return this.held ?? this.sight!.tag; }

  /** Shows the tag somewhere else for now, or with null back where it is. */
  hold(tag: TagSpot | null): void {
    this.held = tag;
    if (this.last) this.pose(...this.last);
  }
  /** Shows what the camera has in sight with the robot like this. */
  pose(positions: Positions, place: Place): void {
    this.last = [positions, place];
    if (!this.sight) return;
    const at = this.sight.eye(positions, place), tag = tagMatrix(this.tag), found = this.sign.visible && this.sight.sees(positions, place, this.tag), from = new THREE.Vector3().setFromMatrixPosition(at);
    this.sign.matrix.copy(tag);
    this.sign.updateMatrixWorld(true);
    // To the corners of the tag once it's found, and until then a short way out to the corners of the picture.
    const half = Math.tan((PICTURE.across * Math.PI) / 360), far = Math.min(0.4, from.distanceTo(new THREE.Vector3().setFromMatrixPosition(tag)) * 0.35);
    const ends = found ? corners(SHEET).map((c) => c.applyMatrix4(tag)) : [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([y, z]) => new THREE.Vector3(1, y * half, z * TALL).multiplyScalar(far).applyMatrix4(at));
    this.lines.geometry.dispose();
    this.lines.geometry = new LineSegmentsGeometry().setPositions(ends.flatMap((e, i) => [from, e, e, ends[(i + 1) % 4]]).flatMap((p) => p.toArray()));
    this.reach.color.set(found ? PEN : INK);
    this.reach.linewidth = found ? 2.5 : 1.25;
    // The same square in the picture.
    const seen = corners(TAG_SIZE).map((c) => { const p = c.applyMatrix4(tag).applyMatrix4(at.clone().invert()), k = PICTURE.width / 2 / half; return `${(PICTURE.width / 2 - (p.y / p.x) * k).toFixed(1)},${(PICTURE.height / 2 - (p.z / p.x) * k).toFixed(1)}`; });
    this.mark.innerHTML = found ? `<polygon points="${seen.join(" ")}"/>` : "";
    this.frame.classList.toggle("found", found);
    const says = found ? "It sees the tag" : this.sign.visible ? "No tag in sight" : "What its camera sees";
    if (this.says.textContent !== says) this.says.textContent = says;
    this.eye.matrixWorld.copy(at).multiply(OUT);
    this.eye.matrixWorld.decompose(this.eye.position, this.eye.quaternion, this.eye.scale);
  }

  /** Where the camera's picture goes on a page this big, in pixels from its bottom left corner, and a camera that draws it there. */
  picture(host: HTMLElement): { area: Area; eye: THREE.PerspectiveCamera } | null {
    if (!this.sight || this.frame.hidden) return null;
    const all = host.getBoundingClientRect(), box = this.frame.firstElementChild!.getBoundingClientRect(), { eye } = this;
    if (!box.width) return null;
    const area = { x: Math.round(box.left - all.left), y: Math.round(all.bottom - box.bottom), w: Math.round(box.width), h: Math.round(box.height) };
    eye.fov = (2 * Math.atan((TALL * all.height) / area.h) * 180) / Math.PI;
    eye.aspect = all.width / all.height;
    eye.near = 0.02;
    eye.far = 60;
    eye.setViewOffset(all.width, all.height, all.width / 2 - area.x - area.w / 2, area.y + area.h / 2 - all.height / 2, all.width, all.height);
    return { area, eye };
  }
}
/** From looking along x with z up, as robots have it, to looking along minus z with y up, as three.js does. */
const OUT = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0));
