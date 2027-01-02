// Getting files in and out of the browser.
import { strToU8, unzipSync, zipSync } from "fflate";
import type { Assets } from "./assets";

/** Reads picked files. Zips are opened, so a downloaded robot can be used as it is. */
export async function readFiles(files: { path: string; file: File }[]): Promise<Assets> {
  const out: Assets = new Map();
  for (const { path, file } of files) {
    const data = new Uint8Array(await file.arrayBuffer());
    if (/\.zip$/i.test(path)) {
      for (const [name, bytes] of Object.entries(unzipSync(data))) if (!name.endsWith("/")) out.set(name, bytes);
    } else out.set(path, data);
  }
  return out;
}
export const picked = (list: FileList) => [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

/** Dropped files, including everything inside dropped folders. */
export async function dropped(data: DataTransfer): Promise<{ path: string; file: File }[]> {
  const out: { path: string; file: File }[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no));
      out.push({ path: entry.fullPath.replace(/^\//, ""), file });
    } else {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) { // hands out at most 100 entries at a time
        const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  // Entries must all be taken before the first await, while the drop is still live.
  const entries = [...data.items].map((i) => i.webkitGetAsEntry()).filter((e): e is FileSystemEntry => !!e);
  for (const e of entries) await walk(e);
  return out;
}

export function zip(files: Map<string, string | Uint8Array>): Uint8Array {
  return zipSync(Object.fromEntries([...files].map(([path, data]) =>
    [path, [typeof data === "string" ? strToU8(data) : data, { os: 3, attrs: (path.endsWith(".sh") ? 0o100755 : 0o100644) << 16 }]])));
}

interface Downloads { save(file: { filename: string; data: Blob }): Promise<unknown> }
/** Saves a file, through claude.ai's own save dialog when the page is published there. */
export async function save(filename: string, data: string | Uint8Array): Promise<void> {
  const blob = new Blob([typeof data === "string" ? data : data.slice()], { type: filename.endsWith(".zip") ? "application/zip" : filename.endsWith(".pdf") ? "application/pdf" : "application/xml" });
  const host = (window as { claude?: { use?(name: string): Promise<Downloads | null> } }).claude;
  if (host?.use) {
    const downloads = await host.use("downloads");
    if (!downloads) throw new Error("Saving files isn't available in this view.");
    await downloads.save({ filename, data: blob });
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
