// The play bar: the whole program as one line along time. It lies flat where the robot holds still and rises where it
// moves, higher the closer a joint gets to its top speed. The pen runs along it, as it does in the 3D view.
import { $, h, notify } from "./dom";
import { icon } from "./icons";
import { type Segment, haste } from "./motion";
import type { Playable } from "./player";
import type { Act } from "./stage";

export interface Controls { play(): void; stop(): void; seek(t: number): void }

interface Hill { segment: Segment; high: number }
/** How high the line gets during a move, from 0 to 1. Slow moves are lifted a little, so that they can be told from standing still. */
const highOf = (h: number) => (h < 1e-4 ? 0 : 0.16 + 0.84 * h ** 0.7);

export function playBar(act: () => Act, { play, stop, seek }: Controls) {
  let hills: Hill[] = [], drawn: Segment[] | null = null, showing = "";

  function line(): string {
    return hills.reduce((d, { segment: s, high }) => `${d}Q${s.start + s.duration / 2} ${1 - 2 * high} ${s.start + s.duration} 1`, "M0 1"); // speed rises and falls as a parabola, which this curve is exactly
  }
  function draw(segments: Segment[], total: number, { ctx }: Playable, steps: number): void {
    const wheels = typeof ctx.wheels === "string" ? null : ctx.wheels;
    drawn = segments;
    hills = segments.map((s) => ({ segment: s, high: highOf(haste(ctx.joints, wheels, s)) }));
    const d = line(), views = document.querySelectorAll<SVGElement>("#line svg");
    for (const v of views) { v.setAttribute("viewBox", `0 0 ${total || 1} 1`); v.innerHTML = total ? `<path class="land" d="${d}"/><path class="edge" d="${d}"/>` : `<path class="edge" d="M0 1H1"/>`; }
    const starts = Array.from({ length: steps }, (_, i) => segments.find((s) => s.step === i)?.start).map((t, i) => [t, i] as const).filter((x) => x[0] !== undefined);
    $("stops").replaceChildren(...starts.map(([t, i]) => h("li", { style: `left:${(t! / total) * 100}%`, "data-step": i }, h("span", {}, String(i + 1)))));
    thin();
  }

  /** Leaves out numbers that would run into the one before. */
  function thin(): void {
    const wide = $("line").clientWidth;
    let last = -Infinity;
    for (const el of $("stops").children) {
      const x = (parseFloat((el as HTMLElement).style.left) / 100) * wide, crowded = wide > 0 && x - last < 20;
      el.classList.toggle("crowded", crowded);
      if (!crowded) last = x;
    }
  }
  if ("ResizeObserver" in globalThis) new ResizeObserver(thin).observe($("line"));

  $("play").onclick = () => {
    const { player, steps } = act();
    if (!player.total) return notify(steps ? "First put right what's marked in red." : "Add a step to the program first.");
    if (player.playing) stop(); else play();
  };
  const time = $<HTMLInputElement>("time");
  time.oninput = () => seek(Number(time.value));

  return {
    /** Shows what time it is, and draws the line again if the program has changed. */
    show(): void {
      const { player: { now, total, playing, step }, program, steps, doing } = act(), { segments } = program;
      if (segments !== drawn) draw(segments, total, program, steps);
      const word = playing ? "Pause" : "Play";
      if (word !== showing) $("play").replaceChildren(icon(playing ? "pause" : "play"), showing = word);
      time.disabled = !total;
      $("play").setAttribute("aria-disabled", String(!total)); // it keeps its place for the keyboard, and says why
      time.max = String(total || 1);
      time.value = String(now);
      time.setAttribute("aria-valuetext", `${now.toFixed(1)} of ${total.toFixed(1)} seconds`);
      $("clock").textContent = `${now.toFixed(1)} / ${total.toFixed(1)} s`;
      $("doing").textContent = doing;
      const at = hills.find(({ segment: s }) => now < s.start + s.duration), u = at ? (now - at.segment.start) / at.segment.duration : 0;
      $("line").style.setProperty("--at", String(total ? now / total : 0));
      $("line").style.setProperty("--up", String(at ? at.high * 4 * u * (1 - u) : 0));
      for (const el of $("stops").children) el.classList.toggle("now", step === Number((el as HTMLElement).dataset.step));
    },
  };
}
