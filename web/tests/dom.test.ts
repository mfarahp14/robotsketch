// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { stepper } from "../src/dom";

const hold = (el: HTMLElement, ms: number) => {
  el.setPointerCapture = () => {};
  el.dispatchEvent(new MouseEvent("pointerdown", { button: 0 }));
  vi.advanceTimersByTime(ms);
  el.dispatchEvent(new MouseEvent("pointerup"));
};
beforeEach(() => { vi.useFakeTimers({ toFake: ["requestAnimationFrame", "performance", "setTimeout", "clearTimeout"] }); document.body.replaceChildren(); });

/** A stepper whose box shows its value more roughly than it is, as the joints' do. */
function rough(range: { min: number; max: number; step: number }, tap: number, shows: number) {
  const set = vi.fn(), box = () => el.querySelector("input")!;
  const el = stepper("x", "x", 0, range, tap, { live: (v) => { box().value = String(Math.round(v / shows) * shows); }, set });
  document.body.append(el);
  return { set, more: el.querySelector<HTMLElement>("#x-more")! };
}
it("keeps moving something whose whole range is small", () => {
  const { set, more } = rough({ min: 0, max: 0.04, step: 0.0001 }, 0.005, 0.001);
  hold(more, 3000);
  expect(set).toHaveBeenCalledOnce();
  expect(set.mock.calls[0][0]).toBeGreaterThan(0.02);
});
it("ends inside the range even if the box rounds past it", () => {
  const { set, more } = rough({ min: 0, max: 12.38, step: 0.01 }, 1, 0.1);
  hold(more, 9000);
  expect(set).toHaveBeenCalledWith(12.38);
});
it("stops when its button is taken off the page", () => {
  const { set, more } = rough({ min: 0, max: 100, step: 1 }, 1, 1);
  more.setPointerCapture = () => {};
  more.dispatchEvent(new MouseEvent("pointerdown", { button: 0 }));
  document.body.replaceChildren();
  vi.advanceTimersByTime(2000);
  expect(set).toHaveBeenCalledOnce();
});
