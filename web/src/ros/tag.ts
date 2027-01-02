// The printed tag as files: a sheet to print, and the same thing standing in Gazebo.
import { zlibSync } from "fflate";
import { PATTERN, SHEET, type TagSpot } from "../sight";
import { n } from "../urdf-edit";

const N = PATTERN.length, MM = 72 / 25.4; // PDF counts in points
const POST = 0.016, THIN = 0.006;

/** An A4 page with the tag at its real size, and what it's for. */
export function tagPdf(): string {
  const side = SHEET * 1000 * MM, cell = side / N, left = (210 * MM - side) / 2, low = (297 * MM - side) / 2;
  const black = PATTERN.flatMap((row, y) => [...row].flatMap((c, x) => (c === "0" ? [`${n(left + x * cell)} ${n(low + (N - 1 - y) * cell)} ${n(cell)} ${n(cell)} re`] : [])));
  const words = (size: number, y: number, text: string) => `BT /F ${size} Tf ${n(left)} ${n(y)} Td (${text}) Tj ET`;
  const page = [`0.85 G 0.5 w ${n(left)} ${n(low)} ${n(side)} ${n(side)} re S`, `0 g ${black.join("\n")} f`, // one shape, so that no hairlines show between squares
    words(11, low - 24, "Print this at 100%, not \\\"fit to page\\\". The black square has to be 16 cm wide."), words(11, low - 40, "Stick it to something flat, and keep the white rim.")].join("\n");
  const parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(210 * MM)} ${n(297 * MM)}] /Contents 4 0 R /Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`,
    `<< /Length ${page.length} >>\nstream\n${page}\nendstream`];
  let out = "%PDF-1.4\n";
  const at = parts.map((p, i) => { const from = out.length; out += `${i + 1} 0 obj\n${p}\nendobj\n`; return from; }), table = out.length;
  return `${out}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
}

/** The tag as a picture, with this many pixels to each of its squares. */
export function tagPng(each = 32): Uint8Array {
  const wide = N * each, rows = new Uint8Array((wide * 3 + 1) * wide);
  for (let y = 0; y < wide; y++) rows.fill(255, y * (wide * 3 + 1) + 1, (y + 1) * (wide * 3 + 1));
  for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) if (PATTERN[Math.floor(y / each)][Math.floor(x / each)] === "0") rows.fill(0, y * (wide * 3 + 1) + 1 + x * 3, y * (wide * 3 + 1) + 4 + x * 3);
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, wide);
  view.setUint32(4, wide);
  head.set([8, 2], 8); // 8 bits each of red, green and blue
  const chunks = [["IHDR", head], ["IDAT", zlibSync(rows)], ["IEND", new Uint8Array()]] as const;
  const out = new Uint8Array(8 + chunks.reduce((s, [, d]) => s + d.length + 12, 0)), at = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let i = 8;
  for (const [name, data] of chunks) {
    at.setUint32(i, data.length);
    out.set([...name].map((c) => c.charCodeAt(0)), i + 4);
    out.set(data, i + 8);
    at.setUint32(i + 8 + data.length, crc(out.subarray(i + 4, i + 8 + data.length)));
    i += data.length + 12;
  }
  return out;
}
function crc(data: Uint8Array): number {
  let c = ~0;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}

/** The sheet on a post, as in the 3D view: each box with its size and middle, seen from the middle of the sheet, which faces along x. The first has the pattern on it. */
export const tagStand = ({ up }: TagSpot): { size: [number, number, number]; at: [number, number, number] }[] => [
  { size: [0.001, SHEET, SHEET], at: [0, 0, 0] }, { size: [THIN, SHEET, SHEET], at: [-THIN / 2 - 0.001, 0, 0] },
  { size: [POST, POST, up], at: [-THIN - POST / 2 - 0.001, 0, -up / 2] },
];
export function tagSdf(spot: TagSpot, pkg: string, colour: string): string {
  const a = (spot.left * Math.PI) / 180, pose = [spot.away * Math.cos(a), spot.away * Math.sin(a), spot.up, 0, 0, a + Math.PI].map((v) => n(v)).join(" ");
  const looks = [`<ambient>1 1 1 1</ambient><diffuse>1 1 1 1</diffuse><pbr><metal><albedo_map>model://${pkg}/things/tag.png</albedo_map><metalness>0</metalness><roughness>1</roughness></metal></pbr>`, ...Array(2).fill(`<ambient>${colour}</ambient><diffuse>${colour}</diffuse>`)];
  return `<?xml version="1.0"?>
<sdf version="1.9">
  <model name="tag">
    <static>true</static>
    <link name="tag">
      <pose>${pose}</pose>${tagStand(spot).map(({ size, at }, i) => `
      <visual name="part_${i}"><pose>${at.map((v) => n(v)).join(" ")} 0 0 0</pose><geometry><box><size>${size.map((v) => n(v)).join(" ")}</size></box></geometry><material>${looks[i]}</material></visual>`).join("")}
    </link>
  </model>
</sdf>
`;
}

/** Gazebo's empty world, with the system that draws pictures for cameras. Named as the one it ships with, which other tools expect. */
export const WORLD = `<?xml version="1.0"?>
<sdf version="1.9">
  <world name="empty">
    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>
    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>
    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>
    <plugin filename="gz-sim-contact-system" name="gz::sim::systems::Contact"/>
    <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors"><render_engine>ogre2</render_engine></plugin>
    <light type="directional" name="sun">
      <pose>0 0 10 0 0 0</pose>
      <diffuse>0.8 0.8 0.8 1</diffuse>
      <specular>0.2 0.2 0.2 1</specular>
      <direction>-0.5 0.1 -0.9</direction>
    </light>
    <scene><ambient>0.7 0.7 0.7 1</ambient><background>0.8 0.8 0.8 1</background><shadows>true</shadows></scene>
    <model name="ground_plane">
      <static>true</static>
      <link name="link">
        <collision name="collision"><geometry><plane><normal>0 0 1</normal><size>100 100</size></plane></geometry></collision>
        <visual name="visual">
          <geometry><plane><normal>0 0 1</normal><size>100 100</size></plane></geometry>
          <material><ambient>0.8 0.8 0.8 1</ambient><diffuse>0.8 0.8 0.8 1</diffuse></material>
        </visual>
      </link>
    </model>
  </world>
</sdf>
`;
