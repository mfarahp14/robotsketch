/** A binary STL of a box from the origin corner, sized as given. */
export function box(x: number, y: number, z: number): Uint8Array {
  const c = (i: number) => [i & 1 ? x : 0, i & 2 ? y : 0, i & 4 ? z : 0];
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  const faces = quads.flatMap(([a, b, d, e]) => [[a, b, d], [a, d, e]]);
  const out = new DataView(new ArrayBuffer(84 + faces.length * 50));
  out.setUint32(80, faces.length, true);
  faces.forEach((f, i) => f.forEach((v, k) => c(v).forEach((n, m) => out.setFloat32(84 + i * 50 + 12 + k * 12 + m * 4, n, true))));
  return new Uint8Array(out.buffer);
}
