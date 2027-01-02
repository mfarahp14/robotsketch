// The coloured paper each robot is drawn on. Robots come in every colour, so the sheet is picked to set theirs off.

/** Soft and equally light, so that ink and the blue pen read the same on all of them. The names are only for us. */
export const PAPERS = { sky: "#a7e3f4", mint: "#abf0cd", butter: "#fde68a", apricot: "#ffc99f", lilac: "#d8c9fb", rose: "#fec5ca" } as const;

/** The red, green and blue of a colour like "#a7e3f4", each from 0 to 255. */
export const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A colour in OKLab: how light it is, and then how colourful and in which direction. Greys are at 0, 0 and opposites are far apart. */
function lab(hex: string): [light: number, a: number, b: number] {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** The sheet for a robot with these colours, each with how much of it there is. Bright ones decide, even when there's little
 *  of them, as greys go with anything. Where several sheets do equally well its name decides, so a robot keeps its paper. */
export function paperFor(name: string, colours: [hex: string, much: number][]): string {
  const all = colours.reduce((sum, [, much]) => sum + much, 0) || 1;
  const seen = colours.map(([hex, much]) => { const [light, ...at] = lab(hex); return { at, counts: (much / all) * (light * Math.hypot(...at)) ** 2 }; }), total = seen.reduce((sum, c) => sum + c.counts, 0.0004);
  const sheets = Object.values(PAPERS).map((hex) => {
    const [, a, b] = lab(hex);
    return { hex, apart: seen.reduce((sum, { at: [p, q], counts }) => sum + (counts / total) * Math.hypot(a - p, b - q), 0) };
  });
  const best = Math.max(...sheets.map((s) => s.apart)), good = sheets.filter((s) => s.apart >= best - 0.01);
  let mix = 0;
  for (const c of name) mix = (mix * 31 + c.codePointAt(0)!) >>> 0;
  return good[mix % good.length].hex;
}
