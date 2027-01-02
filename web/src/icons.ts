// The small pictures on buttons, each drawn with one line (a snippet brings its own): 2 wide on a sheet of 24 by 24, with round ends.

const PATHS = {
  play: "M7 4.5v15l12-7.5z", pause: "M6.5 5.5h3v13h-3zM14.5 5.5h3v13h-3z", undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3", redo: "m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
  fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", plus: "M12 5v14M5 12h14", minus: "M5 12h14", close: "m6 6 12 12M18 6 6 18", check: "m5 12.5 4.5 4.5L19 7",
  up: "M12 20V4M5.5 10.5 12 4l6.5 6.5", down: "M12 4v16M5.5 13.5 12 20l6.5-6.5", left: "M20 12H4M10.5 5.5 4 12l6.5 6.5", right: "M4 12h16M13.5 5.5 20 12l-6.5 6.5",
  file: "M13 3H6v18h12V8zM13 3v5h5", folder: "M3 6h6l2 2.5h10V19H3z", copy: "M9 9h11v11H9zM5 15H4V4h11v1", out: "M12 3v12M6.5 9.5 12 15l5.5-5.5M4 20h16", web: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  warn: "M12 3.5 22 20H2zM12 10v4.5M12 17.2v.1", eye: "M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z", find: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 21 21",
} as const;
export type IconName = keyof typeof PATHS;

/** A drawing of something the robot does: the line, and where on it the blue pen is, as in the app's own mark. */
export interface Drawn { line: string; pen: [x: number, y: number] }

/** A drawing made of shapes, as an element. */
export function svg(className: string, box: string, inside: string): SVGElement {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="${className}" viewBox="${box}" aria-hidden="true">${inside}</svg>`;
  return t.content.firstElementChild as SVGElement;
}
/** An icon, by name or as drawn. Always next to words, or on a button that has a name of its own. */
export function icon(of: IconName | Drawn): SVGElement {
  const { line, pen = null } = typeof of === "string" ? { line: PATHS[of] } : of;
  return svg("icon", "0 0 24 24", `<path d="${line}"/>${pen ? `<circle class="pen" cx="${pen[0]}" cy="${pen[1]}" r="2.9"/>` : ""}`);
}
