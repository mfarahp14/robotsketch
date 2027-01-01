// Files that came with an imported robot, keyed by their path in the chosen folder.
export type Assets = Map<string, Uint8Array>;

/** Finds the file a URDF mesh path means. URDFs use package://, file:// or relative paths,
 *  none of which match the folder the user picked, so the longest matching ending wins. */
export function findAsset(assets: Assets, filename: string): string | null {
  const parts = filename.replace(/^[a-z]+:\/\//i, "").replaceAll("\\", "/").split("/").filter((p) => p && p !== "." && p !== "..");
  let best: { path: string; score: number } | null = null;
  for (const path of assets.keys()) {
    const have = path.split("/");
    let score = 0;
    while (score < parts.length && score < have.length && parts.at(-1 - score) === have.at(-1 - score)) score++;
    if (score && (!best || score > best.score)) best = { path, score };
  }
  return best?.path ?? null;
}
