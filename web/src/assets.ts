// Files that came with an imported robot, keyed by their path in the chosen folder.
export type Assets = Map<string, Uint8Array>;

/** Finds the file a URDF mesh path means. URDFs use package://, file:// or relative paths, none of which
 *  match the folder the user picked, so the longest matching ending wins, then the one closest to `near`.
 *  Capitals don't count: robots made on Windows often get them wrong. */
export function findAsset(assets: Assets, filename: string, near = ""): string | null {
  const split = (path: string) => path.toLowerCase().split("/");
  const parts = split(filename.replace(/^[a-z]+:\/\//i, "").replaceAll("\\", "/")).filter((p) => p && p !== "." && p !== ".."), home = split(near);
  const same = (n: number, a: (i: number) => string | undefined, b: (i: number) => string | undefined) => { let i = 0; while (i < n && a(i) === b(i)) i++; return i; };
  let best: { path: string; score: number } | null = null;
  for (const path of assets.keys()) {
    const have = split(path);
    const ending = same(Math.min(parts.length, have.length), (i) => parts.at(-1 - i), (i) => have.at(-1 - i));
    const score = ending + same(Math.min(home.length, have.length), (i) => home[i], (i) => have[i]) / 100;
    if (ending && (!best || score > best.score)) best = { path, score };
  }
  return best?.path ?? null;
}
