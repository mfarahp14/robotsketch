// Where the tag stands while a step that looks for it is tried out. The program tab and the lesson show the same.
import { attempt, button, h, notify, numberBox } from "../dom";
import { save } from "../files";
import { tagPdf } from "../ros/tag";
import { TAG_RANGE, type TagSpot } from "../sight";

const LABELS: Record<keyof TagSpot, string> = { away: "Away (m)", left: "To the left (°)", up: "Height (m)" };

export function tagForm(id: string, tag: TagSpot, set: (tag: TagSpot) => void): HTMLElement {
  const put = (key: keyof TagSpot, v: number) => {
    const { min, max } = TAG_RANGE[key];
    if (!(v >= min && v <= max)) { notify(`${LABELS[key]}: enter a number from ${min} to ${max}.`); v = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : tag[key]; }
    set({ ...tag, [key]: v });
  };
  return h("div", { className: "tag", role: "group", "aria-label": "Where the tag is" },
    h("h4", {}, "Where the tag is"), h("p", { className: "soft" }, "Drag it in the drawing, or type. Only this try-out knows. The program has to look."),
    h("div", { className: "three" }, ...(Object.keys(LABELS) as (keyof TagSpot)[]).map((key) =>
      h("div", { className: "field" }, h("label", { for: `${id}-${key}` }, LABELS[key]), numberBox(`${id}-${key}`, tag[key], TAG_RANGE[key], (v) => put(key, v))))),
    button(`${id}-print`, "Get the tag to print", () => attempt(async () => { await save("tag.pdf", tagPdf()); notify("Downloading tag.pdf"); }), {}, "file"));
}
