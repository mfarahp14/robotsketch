// Changes a URDF's text in place, for the check-up, the presets and the export.
import type { Inertial, Link, Pose, Shape } from "./robot";

export const n = (v: number, digits = 6) => String(Number(v.toPrecision(digits)) || 0);
export const xyz = (v: number[]) => v.map((a) => n(a)).join(" ");

/** Changes a robot's URDF in place, so everything this tool doesn't know about survives. */
export function edit(xml: string, change: (x: ReturnType<typeof tools>) => void): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  change(tools(doc));
  const text = new XMLSerializer().serializeToString(doc);
  return text.startsWith("<?xml") ? text : `<?xml version="1.0"?>\n${text}`;
}
function tools(doc: Document) {
  const named = (tag: string, name: string) => [...doc.documentElement.children].find((c) => c.tagName === tag && c.getAttribute("name") === name)!;
  const make = (tag: string, attrs: Record<string, string>, ...children: (Node | string)[]) => {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const replace = (l: Link, tag: string, fresh: Element[]) => {
    const el = named("link", l.name);
    for (const old of [...el.children]) if (old.tagName === tag) old.remove();
    for (const f of fresh) el.append("  ", doc.createComment(" worked out by robotsketch "), f, "\n  ");
  };
  const origin = (p: Pose) => make("origin", { xyz: xyz(p.xyz), rpy: xyz(p.rpy) });
  return {
    top: doc.documentElement, make,
    all: (tag: string) => [...doc.getElementsByTagName(tag)],
    joint: (name: string) => named("joint", name),
    child: (el: Element, tag: string) => [...el.children].find((c) => c.tagName === tag),
    weigh(l: Link, i: Inertial | null) {
      if (!i) return;
      const { ixx, ixy, ixz, iyy, iyz, izz } = i;
      const inertia = Object.fromEntries(Object.entries({ ixx, ixy, ixz, iyy, iyz, izz }).map(([k, v]) => [k, n(v, 10)]));
      replace(l, "inertial", [make("inertial", {}, origin(i.pose), make("mass", { value: n(i.mass) }), make("inertia", inertia))]);
    },
    collide(l: Link, shapes: Shape[]) {
      replace(l, "collision", shapes.map(({ pose, geometry: g }) => make("collision", {}, origin(pose), make("geometry", {},
        g.kind === "box" ? make("box", { size: xyz(g.size) })
          : g.kind === "sphere" ? make("sphere", { radius: n(g.radius) })
          : g.kind === "cylinder" ? make("cylinder", { radius: n(g.radius), length: n(g.length) })
          : make("mesh", { filename: g.filename, scale: xyz(g.scale) })))));
    },
  };
}
