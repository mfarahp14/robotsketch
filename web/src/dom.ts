// The building blocks of the panel: elements, buttons, number boxes and the message line.

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let noticeTimer = 0;
export function notify(text: string): void {
  $("notice").textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { $("notice").textContent = ""; }, 7000);
}
/** Runs an action and shows its error, if any, in words. */
export async function attempt(action: () => unknown): Promise<void> {
  try { await action(); } catch (e) { notify(e instanceof Error ? e.message : String(e)); }
}

type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "className" || k === "value" || k === "checked" || k === "disabled" || k === "multiple") (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}
export const button = (id: string, text: string, onclick: () => unknown, props: Record<string, unknown> = {}) =>
  h("button", { type: "button", id, onclick: () => attempt(onclick), ...props }, text);

const ICONS = { up: "M8 13V3M3.5 7.5 8 3l4.5 4.5", down: "M8 3v10M3.5 8.5 8 13l4.5-4.5", close: "m4 4 8 8M12 4l-8 8", plus: "M8 3v10M3 8h10" };
export function icon(name: keyof typeof ICONS): Node {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  return t.content.firstElementChild!;
}
export const iconButton = (id: string, name: keyof typeof ICONS, label: string, onclick: () => unknown, props: Record<string, unknown> = {}) => {
  const el = button(id, "", onclick, { "aria-label": label, title: label, ...props });
  el.append(icon(name));
  return el;
};
export const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const showNumber = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

export function numberBox(id: string, value: unknown, range: { min: number; max: number; step: number }, set: (v: number) => void) {
  return h("input", {
    id, type: "number", step: "any", min: range.min, max: range.max, value: showNumber(value), inputmode: "text",
    onchange: (e: Event) => { const t = (e.target as HTMLInputElement).value; attempt(() => set(t.trim() === "" ? NaN : Number(t))); },
  });
}
export function picker(id: string, options: string[], value: string, set: (v: string) => void) {
  const el = h("select", { id, onchange: (e: Event) => attempt(() => set((e.target as HTMLSelectElement).value)) },
    ...(options.includes(value) ? [] : [h("option", { value }, value ? `${value} (missing)` : "Choose…")]), ...options.map((o) => h("option", { value: o }, o)));
  el.value = value;
  return el;
}
