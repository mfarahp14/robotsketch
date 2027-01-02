// How the 3D view looks: a drawing. Flat colours with a shaded side, ink lines round every part and along its edges,
// and hatched shadows on squared paper. The paper's own colour comes from the page, which shows through. Knows nothing about robots.
import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

/** The colours of the drawing's lines. The page uses the same ones (style.css). */
export const INK = "#1a1d42", PEN = "#2032ee";

/** Three tones with a short blend between them: lit, turned away, and in shade. */
const tones = (() => {
  const at = [[0, 0.5], [0.3, 0.5], [0.36, 0.78], [0.62, 0.78], [0.68, 1], [1, 1]], n = 64;
  const data = Uint8Array.from({ length: n * 4 }, (_, i) => {
    const x = Math.floor(i / 4) / (n - 1), k = at.findIndex(([to]) => x <= to), [x1, y1] = at[Math.max(1, k)], [x0, y0] = at[Math.max(1, k) - 1];
    return i % 4 === 3 ? 255 : 255 * (y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
  });
  const t = new THREE.DataTexture(data, n, 1);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
})();
/** Dark parts are lifted towards this, so that the ink lines on them can still be seen. */
const DARKEST = new THREE.Color("#474c84");
const LIFT = `
  float light = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(vec3(${DARKEST.toArray().map((v) => v.toFixed(4)).join(", ")}) + diffuseColor.rgb * 0.7, diffuseColor.rgb, smoothstep(0.0, 0.16, light));`;

/** Flat paint in this colour, or with the picture and colour that a 3D model brings. */
export function flat(from: { color: THREE.Color; map?: THREE.Texture | null; opacity?: number }): THREE.MeshToonMaterial {
  const opacity = from.opacity ?? 1;
  const paint = new THREE.MeshToonMaterial({ color: from.color, map: from.map ?? null, gradientMap: tones, opacity, transparent: opacity < 1, side: THREE.DoubleSide });
  paint.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>${LIFT}`); };
  return paint;
}
/** What parts are painted with while they're being pointed out. */
export const MARKED = flat({ color: new THREE.Color("#4a63ff") });

/** Where the light comes from. */
const SUN = new THREE.Vector3(-0.5, -0.62, 1.15).normalize();
/** Light for the above: mostly even, with a sun that gives the shaded side. */
export function lights(): THREE.Object3D[] {
  const sun = new THREE.DirectionalLight("#fff", 2.1);
  sun.position.copy(SUN);
  return [new THREE.HemisphereLight("#fff", "#c9cdf0", 1.15), sun];
}

/** The sheet everything stands on: squares of 10 cm with a stronger line every metre, fading out into plain paper. */
export class Squares extends THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  constructor() {
    super(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { ink: { value: new THREE.Color(INK) }, centre: { value: new THREE.Vector2() }, reach: { value: 1 } },
      vertexShader: "varying vec2 at; void main() { vec4 p = modelMatrix * vec4(position, 1.0); at = p.xy; gl_Position = projectionMatrix * viewMatrix * p; }",
      fragmentShader: `
        varying vec2 at; uniform vec3 ink; uniform vec2 centre; uniform float reach;
        float lines(vec2 p, float width) {
          vec2 w = fwidth(p), d = abs(fract(p - 0.5) - 0.5) / w; // distance to the nearest line, in pixels
          vec2 on = (1.0 - smoothstep(width - 0.5, width + 0.5, d)) * (1.0 - smoothstep(0.15, 0.45, w)); // gone before they'd blur into grey
          return max(on.x, on.y);
        }
        void main() {
          float fade = 1.0 - smoothstep(0.25, 1.0, length(at - centre) / reach);
          gl_FragColor = vec4(ink, fade * max(0.1 * lines(at * 10.0, 0.5), 0.24 * lines(at, 0.75)));
          #include <colorspace_fragment>
        }`,
    }));
  }
  /** Lays the sheet out round this spot, as far as it can be seen. */
  lay(x: number, y: number, reach: number): void {
    this.material.uniforms.centre.value.set(x, y);
    this.material.uniforms.reach.value = reach;
    this.position.set(x, y, 0);
    this.scale.setScalar(reach);
    this.updateMatrixWorld();
  }
}

/** Shadows on the floor: everything in the scene again, flattened along the light and hatched. */
export class Shadows {
  private hatching = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp, // where parts overlap, it's no darker
    uniforms: { ink: { value: new THREE.Color(INK) }, sun: { value: SUN }, gap: { value: 1 }, dark: { value: 1 } },
    vertexShader: `
      varying vec2 at; uniform vec3 sun;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        at = p.xy - sun.xy * max(0.0, p.z) / sun.z;
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 0.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 at; uniform vec3 ink; uniform float gap, dark;
      void main() {
        float x = dot(at, vec2(0.94, 0.34)) / gap, w = fwidth(x);
        float line = mix(1.0 - smoothstep(0.2, 1.2, abs(fract(x) - 0.5) / w), 0.3, smoothstep(0.14, 0.34, w)); // an even tone where lines would be too close to tell apart
        gl_FragColor = vec4(ink, dark * (0.10 + 0.5 * line));
        #include <colorspace_fragment>
      }`,
  });
  /** `gap` is the distance between lines on the floor, in metres, and `dark` goes from no shadow (0) to a whole one (1). */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, gap: number, dark: number): void {
    const { uniforms: u } = this.hatching, background = scene.background;
    u.gap.value = gap;
    u.dark.value = dark;
    scene.overrideMaterial = this.hatching;
    scene.background = null;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    scene.background = background;
  }
}

type Point = [number, number, number];
/** The stretches of a line that don't go over ground it has been on before, give or take `near`. Dashes on top of dashes would be a mess. */
function fresh(line: Point[], near: number): Point[][] {
  const been = new Map<string, number>(), out: Point[][] = [], cell = (p: Point, by: Point) => p.map((v, i) => Math.round(v / near) + by[i]).join();
  const about = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Point => [x, y, z])));
  let far = 0, going = false;
  line.forEach((p, i) => {
    const last = line[i - 1] ?? p, step = Math.hypot(...p.map((v, k) => v - last[k]));
    const again = about.some((by) => { const when = been.get(cell(p, by)); return when !== undefined && far + step - when > near * 4; });
    if (!again) {
      if (!going) out.push(i ? [last] : []);
      out.at(-1)!.push(p);
      const pieces = Math.max(1, Math.ceil(step / near)); // points can be further apart than `near`, and the ground between them counts too
      for (let n = 1; n <= pieces; n++) {
        const key = cell(last.map((v, k) => v + ((p[k] - v) * n) / pieces) as Point, [0, 0, 0]);
        if (!been.has(key)) been.set(key, far + (step * n) / pieces);
      }
    }
    far += step;
    going = !again;
  });
  return out.filter((s) => s.length > 1);
}
/** How thick the ink is at each point, as a share of the usual: a pen leaves more of it where it slows down. */
function swell(line: Point[], times: number[]): number[] {
  const speed = line.map((p, i) => (i ? Math.hypot(...p.map((v, k) => v - line[i - 1][k])) / (times[i] - times[i - 1] || 1) : 0)), most = Math.max(...speed) || 1;
  return speed.map((v) => 1.5 - 0.8 * (v / most));
}
/** The line a robot draws: dashes where it will go, and blue ink as it gets there, with the pen's tip at the end. */
export class Trail extends THREE.Group {
  private ahead = new LineMaterial({ color: INK, linewidth: 1.25, transparent: true, depthWrite: false, dashed: true, dashSize: 1, gapSize: 0.75 });
  private inked = new LineMaterial({ color: PEN, linewidth: 4, transparent: true }); // so that it's drawn after the dashes, and covers them
  private tip = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { pen: { value: new THREE.Color(PEN) }, size: { value: 1 } },
    vertexShader: "uniform float size; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size; }",
    fragmentShader: `
      uniform vec3 pen; uniform float size;
      void main() {
        float d = length(gl_PointCoord - 0.5) * size, r = size * 0.5;
        gl_FragColor = vec4(mix(vec3(1.0), pen, smoothstep(r * 0.5 - 0.5, r * 0.5 + 0.5, d)), 1.0 - smoothstep(r - 1.0, r, d));
        #include <colorspace_fragment>
      }`,
  });
  /** The lines it has yet to draw. */
  readonly planned = new THREE.Group();
  /** How thick the lines are, as a share of the usual. */
  set weight(w: number) { this.inked.linewidth = 4 * w; }
  private done: Line2[] = [];
  private limbs: Point[][] = [];
  private tips = new THREE.Points(new THREE.BufferGeometry(), this.tip);

  constructor(pixels: number) {
    super();
    this.inked.vertexShader = this.inked.vertexShader.replace("uniform float linewidth;", "uniform float linewidth; attribute vec2 thick;").replace("offset *= linewidth;", "offset *= linewidth * ( position.y < 0.5 ? thick.x : thick.y );");
    this.tip.uniforms.size.value = 15 * pixels;
    this.matrixAutoUpdate = false;
    this.tips.frustumCulled = false;
    this.tips.renderOrder = 2;
  }
  /** Takes on new lines: one through the air for each limb, and the way the robot drives, if it does, with when it's at each point of them. `dash` is how long a dash is, in metres. */
  show(limbs: Point[][], way: Point[] | null, times: number[], dash: number): void {
    for (const l of [...this.done, ...this.planned.children as Line2[]]) l.geometry.dispose();
    this.clear();
    this.planned.clear();
    this.limbs = limbs;
    this.tips.geometry.dispose();
    this.tips.geometry = new THREE.BufferGeometry();
    const line = (at: Point[], look: LineMaterial) => {
      const l = new Line2(new LineGeometry().setPositions(at.flat()), look);
      l.frustumCulled = false;
      return l;
    };
    const all = way ? [way, ...limbs] : limbs;
    this.ahead.dashScale = 1 / dash;
    this.done = all.map((at) => {
      const l = line(at, this.inked), thick = swell(at, times);
      l.geometry.setAttribute("thick", new THREE.InstancedBufferAttribute(Float32Array.from(thick.slice(1).flatMap((t, i) => [thick[i], t])), 2)); // at both ends of each piece
      return l;
    });
    this.done.forEach((l) => { l.renderOrder = 1; });
    for (const at of all) for (const stretch of fresh(at, dash / 2)) this.planned.add(line(stretch, this.ahead).computeLineDistances());
    this.add(this.planned, ...this.done, this.tips);
    this.upTo(0);
  }
  /** How clearly the lines it has yet to draw can be seen, from 0 to 1. */
  fade(much: number): void { this.ahead.opacity = much; }
  private point = 0;
  /** What the limbs have drawn so far. */
  get drawn(): THREE.Vector3[] { return this.limbs.flatMap((l) => l.slice(0, this.point + 1).map((p) => new THREE.Vector3(...p))); }
  /** Inks every line up to this point. */
  upTo(point: number): void {
    this.point = point;
    for (const l of this.done) { l.geometry.instanceCount = point; l.visible = point > 0; }
    this.tips.visible = point > 0 && this.limbs.length > 0;
    if (this.tips.visible) this.tips.geometry.setFromPoints(this.limbs.map((l) => new THREE.Vector3(...l[Math.min(point, l.length - 1)])));
  }
}

/** Part of the picture, in pixels from its bottom left corner. */
export interface Area { x: number; y: number; w: number; h: number }

/** Draws ink lines over whatever was drawn last: bold where one thing ends in front of another, finer along its edges.
 *  It looks at the scene twice as sharply as the screen shows it, but only at the part of the picture that has lines in it. */
export class Outlines {
  private target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
  private facing = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  private eye = new THREE.PerspectiveCamera();
  private pen = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      facing: { value: this.target.texture }, depth: { value: this.target.depthTexture }, texel: { value: new THREE.Vector2() }, size: { value: new THREE.Vector2() }, reach: { value: new THREE.Vector2() },
      ink: { value: new THREE.Color(INK) }, paper: { value: new THREE.Color() }, fine: { value: 2 }, bold: { value: 2 }, thin: { value: 1 }, stage: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
      varying vec2 at; uniform sampler2D facing, depth; uniform vec2 texel, size, reach, stage; uniform vec3 ink, paper; uniform float fine, bold, thin;
      // One over the distance. Along anything flat it changes evenly across the picture, so a bend in it is an edge.
      float near(vec2 p) { return reach.x - texture2D(depth, p * texel).r * (reach.x - reach.y); }
      vec4 side(vec2 p) { vec4 n = texture2D(facing, p * texel); return vec4(n.xyz * 2.0 - 1.0, n.a); }
      float bend(vec4 a, vec4 b) { return a.a * b.a * smoothstep(0.1, 0.4, 1.0 - dot(normalize(a.xyz), normalize(b.xyz))); }
      float line(vec2 p) {
        vec2 x = vec2(bold, 0.0), y = vec2(0.0, bold);
        float c = near(p), e = near(p + x), w = near(p - x), n = near(p + y), s = near(p - y);
        float outer = smoothstep(0.008, 0.02, abs(e + w + n + s - 4.0 * c) / max(c, max(max(e, w), max(n, s))));
        vec2 d = vec2(thin), u = vec2(thin, -thin);
        float crease = max(bend(side(p - d), side(p + d)), bend(side(p - u), side(p + u)));
        return max(outer, 0.8 * crease);
      }
      void main() {
        vec2 p = at * size;
        float sum = 0.0;
        for (float i = 0.5; i < fine; i++) for (float k = 0.5; k < fine; k++) sum += line(p + vec2(i, k) - fine * 0.5);
        float a = sum / (fine * fine);
        if (stage.y >= 1.0) gl_FragColor = vec4(ink, a);
        else {
          // A new robot is drawn first and coloured in after, both from the floor up, the colour in strokes like a marker's.
          float stroke = fract(sin(floor((p.x - p.y * 0.5) / (22.0 * fine)) * 12.9898) * 43758.5453);
          a *= 1.0 - smoothstep(-0.04, 0.0, at.y - stage.x);
          float bare = side(p).a * step(at.y, stage.x) * smoothstep(-0.01, 0.01, at.y - stage.y * 1.5 + stroke * 0.4);
          float both = a + bare * (1.0 - a); // ink over paper over the robot
          gl_FragColor = vec4((ink * a + paper * bare * (1.0 - a)) / max(both, 0.001), both);
        }
        #include <colorspace_fragment>
      }`,
  });
  private page = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.pen);
  private square = new THREE.OrthographicCamera();

  constructor() { this.page.frustumCulled = false; }

  /** Takes in everything in the scene within this part of the picture, to find its edges. Hide what shouldn't get any first. `weight` is how thick to draw them, as a share of the usual. */
  find(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, area: Area, weight: number): void {
    const all = renderer.getSize(new THREE.Vector2()), from = camera.view?.enabled ? camera.view : { offsetX: 0, offsetY: 0 }, ratio = renderer.getPixelRatio();
    const fine = area.w * area.h * ratio * ratio * 4 < 9e6 ? 2 : 1, k = ratio * fine, w = Math.max(1, Math.ceil(area.w * k)), h = Math.max(1, Math.ceil(area.h * k));
    if (this.target.width < w || this.target.height < h) this.target.setSize(Math.max(this.target.width, Math.ceil(w / 256) * 256), Math.max(this.target.height, Math.ceil(h / 256) * 256));
    this.target.viewport.set(0, 0, w, h);
    this.eye.copy(camera);
    this.eye.setViewOffset(all.x, all.y, from.offsetX + area.x, from.offsetY + all.y - area.y - area.h, area.w, area.h);
    const background = scene.background;
    scene.overrideMaterial = this.facing;
    scene.background = null;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor("#000", 0);
    renderer.clear();
    renderer.render(scene, this.eye);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = null;
    scene.background = background;
    const u = this.pen.uniforms;
    u.fine.value = fine;
    u.bold.value = 1.15 * k * weight;
    u.thin.value = 0.42 * k * weight;
    u.size.value.set(w, h);
    u.texel.value.set(1 / this.target.width, 1 / this.target.height);
    u.reach.value.set(1 / camera.near, 1 / camera.far);
  }
  /** How far along a new drawing is: its lines, then its colours, each from 0 to 1. */
  progress(lines: number, colours: number, paper: THREE.Color): void {
    this.pen.uniforms.stage.value.set(lines * 1.05, colours);
    this.pen.uniforms.paper.value.copy(paper);
  }
  /** How high in this part of the picture there are lines by now. Above that, a new robot isn't there yet. */
  reached({ y, h }: Area): number { return y + h * this.pen.uniforms.stage.value.x; }
  /** Draws the edges on top of the picture, where they were found. */
  ink(renderer: THREE.WebGLRenderer, { x, y, w, h }: Area): void {
    const all = renderer.getSize(new THREE.Vector2());
    renderer.setViewport(x, y, w, h);
    renderer.render(this.page, this.square);
    renderer.setViewport(0, 0, all.x, all.y);
  }
}
