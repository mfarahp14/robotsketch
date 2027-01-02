// Draws marks over the 3D view: a line with ticks, and words on a patch of paper beside it.
import type { Mark } from "./marks";
import type { Vec3 } from "./robot";

/** A point on the page, and how far into the picture it is. */
interface Seen { x: number; y: number; z?: number }
const TICK = 7, CLEAR = 26, LETTER = 9.6, TALL = 24; // pixels: half a tick, how far a line beside a part keeps from it, and the size of words

const way = (from: Seen, to: Seen): Seen => { const d = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: (to.x - from.x) / d, y: (to.y - from.y) / d }; };
const path = (points: Seen[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
/** A short stroke across a line that ends here, going this way. */
const tick = ({ x, y }: Seen, to: Seen) => path([{ x: x - to.y * TICK, y: y + to.x * TICK }, { x: x + to.y * TICK, y: y - to.x * TICK }]);
/** Words on a patch of plain paper, just off a point in this direction. */
function word(text: string, at: Seen, to: Seen): string {
  const wide = text.length * LETTER + 10, off = 9 + (Math.abs(to.x) * wide + Math.abs(to.y) * TALL) / 2, x = at.x + to.x * off, y = at.y + to.y * off;
  return `<rect x="${x - wide / 2}" y="${y - TALL / 2}" width="${wide}" height="${TALL}" rx="6"/><text x="${x}" y="${y + 1}" text-anchor="middle" dominant-baseline="central">${text}</text>`;
}

/** Draws marks over the 3D view. */
export class Marks {
  private svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  private mark: Mark | null = null;

  constructor(host: HTMLElement) {
    this.svg.id = "marks";
    this.svg.setAttribute("aria-hidden", "true"); // the same numbers are beside the controls
    host.append(this.svg);
  }
  /** Takes on another mark, to be drawn next time, or none. */
  show(mark: Mark | null): void { this.mark = mark; }
  /** Draws it where its parts are now. `see` tells where a point of a part is on the page. */
  draw(see: (link: string, point: Vec3) => Required<Seen>): void {
    if (!this.mark) return this.svg.replaceChildren();
    const { places, words, beside, hand } = this.mark, all = places.map(({ link, points }) => points.map((p) => see(link, p)));
    // Beside a part, the line goes outside it: to the right if it stands up, and below if it lies down.
    const along = way(all[0][0], all[0].at(-1)!);
    let out = { x: along.y, y: -along.x };
    if (Math.abs(out.x) > 0.6 ? out.x < 0 : out.y < 0) out = { x: -out.x, y: -out.y };
    const outside = (at: Seen[]) => at.reduce((s, p) => s + p.x * out.x + p.y * out.y, 0);
    const inFront = (at: Required<Seen>[]) => at.at(-1)!.x - at.at(-1)!.y - at[0].z * 1e7; // on the part that's nearest, up and to the right
    const score = beside ? outside : inFront, edge = all.reduce((best, x) => (score(x) > score(best) ? x : best)), off = beside ? CLEAR : 0;
    const line = edge.map((p) => ({ x: p.x + out.x * off, y: p.y + out.y * off })), first = line[0], last = line.at(-1)!, before = way(line[1], first), after = way(line.at(-2)!, last);
    const pointer = hand?.points.map((p) => see(hand.link, p)), main = path(line) + tick(first, before) + tick(last, after);
    /** Words at the end of an arc stand outside it, over the arc itself, so that two ends that nearly meet leave room for both. */
    const clear = (end: Seen, on: Seen) => { if (!pointer || line.length < 3) return on; const from = way(pointer[0], end); return way({ x: 0, y: 0 }, { x: from.x * 1.5 - on.x, y: from.y * 1.5 - on.y }); };
    this.svg.innerHTML = (beside ? `<path class="thin" d="${path([edge[0], first])}${path([edge.at(-1)!, last])}"/>` : "")
      + `<path class="bare" d="${main}"/><path d="${main}"/>`
      + (pointer ? `<path class="bare" d="${path(pointer)}"/><path class="hand" d="${path(pointer)}"/><circle cx="${pointer[1].x}" cy="${pointer[1].y}" r="6"/>` : "")
      + (words.length === 2 ? word(words[0], first, clear(first, before)) + word(words[1], last, clear(last, after))
        : beside ? word(words[0], { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }, out) : word(words[0], last, after));
  }
}
