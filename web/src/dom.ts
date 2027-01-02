// The building blocks of the panel: elements, buttons, number boxes and the message line.
import { type IconName, icon } from "./icons";

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let noticeTimer = 0;
export function notify(text: string): void {
  $("notice").textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { $("notice").textContent = ""; }, Math.max(3500, text.length * 90)); // long enough to read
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
/** Plain text in which words between `backticks` are code. */
export const worded = (text: string): Child[] => text.split("`").map((part, i) => (i % 2 ? h("code", {}, part) : part));
/** Whether someone asked their device for less motion. */
export const still = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
let focused: { control: HTMLElement; on(): void } | null = null;
/** Calls `on` when a control gets the pointer or the focus, and `off` once it has neither. What the pointer is on goes first, and then it's the turn of what has the focus again. */
export function whileUsed(control: HTMLElement, on: () => void, off: () => void): void {
  control.addEventListener("pointerenter", on);
  control.addEventListener("pointerleave", () => { off(); if (focused?.control.isConnected) focused.on(); });
  control.addEventListener("focusin", () => { focused = { control, on }; on(); });
  control.addEventListener("focusout", () => { focused = null; if (!control.matches(":hover")) off(); });
}
/** A button with words on it, after an icon if it's given one. */
export const button = (id: string, text: string, onclick: () => unknown, props: Record<string, unknown> = {}, picture?: IconName) =>
  h("button", { type: "button", id, onclick: () => attempt(onclick), ...props }, picture && icon(picture), text);

export const iconButton = (id: string, name: IconName, label: string, onclick: () => unknown, props: Record<string, unknown> = {}) => {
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
/**
 * A button to hold down: a tap does one `step`, and holding on calls `glide` for every moment that passes, gently at first.
 * `done` follows when it is let go. Keyboards and screen readers tap it.
 */
export function holdButton(id: string, label: string, act: { step(): void; glide(seconds: number): void; done?(): void }, props: Record<string, unknown> = {}, ...children: Child[]) {
  const WAIT = 300, RAMP = 1000; // ms until a press counts as holding, and until it's up to speed
  let from = 0, last = 0, held = false;
  const run = (now: number) => {
    if (!held || !el.isConnected) return stop();
    const since = now - from - WAIT;
    if (since > 0) act.glide((Math.min(50, now - last) / 1000) * Math.min(1, 0.2 + (0.8 * since) / RAMP));
    last = now;
    requestAnimationFrame(run);
  };
  const stop = () => { if (held) { held = false; act.done?.(); } };
  const el = h("button", {
    type: "button", id, "aria-label": label, title: label, ...props,
    onpointerdown: (e: PointerEvent) => {
      if (e.button || held) return;
      el.setPointerCapture(e.pointerId);
      held = true;
      from = last = performance.now();
      act.step();
      requestAnimationFrame(run);
    },
    onpointerup: stop, onpointercancel: stop, onlostpointercapture: stop,
    oncontextmenu: (e: Event) => e.preventDefault(), // a long press on a phone
    onclick: (e: MouseEvent) => { if (!e.detail) { act.step(); act.done?.(); } },
  }, ...children);
  el.classList.add("hold");
  return el;
}
/** A number to type, or to nudge with buttons on either side. `live` follows every change; `set` gets the final one. */
export function stepper(id: string, name: string, value: number, range: { min: number; max: number; step: number }, tap: number, on: { live(v: number): void; set(v: number): void }) {
  const box = numberBox(id, value, range, on.set), places = Math.max(0, Math.ceil(-Math.log10(range.step) - 1e-9));
  let exact = value, shown = box.value;
  const now = () => Number(exact.toFixed(places));
  const by = (amount: number) => {
    if (box.value !== shown) exact = Number(box.value); // typed in, or moved by something else meanwhile
    exact = Math.min(range.max, Math.max(range.min, exact + amount));
    box.value = String(now());
    on.live(now());
    shown = box.value; // `live` may show it more roughly, which mustn't swallow small movements
  };
  const nudge = (way: 1 | -1) => holdButton(`${id}-${way > 0 ? "more" : "less"}`, `${way > 0 ? "More" : "Less"} ${name}`,
    { step: () => by(way * tap), glide: (s) => by((way * s * (range.max - range.min)) / 4), done: () => on.set(now()) }, {}, icon(way > 0 ? "plus" : "minus"));
  box.setAttribute("aria-label", name);
  return h("span", { className: "stepper" }, nudge(-1), box, nudge(1));
}
export function picker(id: string, options: string[], value: string, set: (v: string) => void, label = "") {
  const el = h("select", { id, ...(label && { "aria-label": label }), onchange: (e: Event) => attempt(() => set((e.target as HTMLSelectElement).value)) },
    ...(options.includes(value) ? [] : [h("option", { value }, value ? `${value} (missing)` : "Choose…")]), ...options.map((o) => h("option", { value: o }, o)));
  el.value = value;
  return el;
}
