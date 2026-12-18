import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}));

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { dragOffset, releaseVelocity, shouldDismiss } from "@/lib/ui/sheetDrag";
import { haptic } from "@/lib/ui/haptics";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("Button", () => {
  it("is a real button with a 44px touch target, press feedback and type=button", () => {
    const out = html(<Button>Save</Button>);
    expect(out).toMatch(/^<button/);
    expect(out).toContain('type="button"');
    expect(out).toContain("min-h-11");
    expect(out).toContain("press");
    expect(out).toContain("rounded-full");
  });
  it("renders a link when given href", () => {
    const out = html(<Button href="/dashboard/diet" variant="quiet">Fuel</Button>);
    expect(out).toMatch(/^<a /);
    expect(out).toContain('href="/dashboard/diet"');
  });
  it("shows a spinner, sets aria-busy and blocks clicks while loading", () => {
    const out = html(<Button loading>Save</Button>);
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("disabled");
    expect(out).toContain("animate-spin");
  });
  it("each variant has its own look and unknown classes can be added", () => {
    const looks = (["primary", "accent", "ink", "soft", "quiet", "ghost", "danger"] as const).map((v) => html(<Button variant={v}>x</Button>));
    expect(new Set(looks).size).toBe(7);
    expect(html(<Button className="w-full">x</Button>)).toContain("w-full");
  });
  it("ink buttons stay readable in dark mode: light text on a green fill", () => {
    const out = html(<Button variant="ink">Load</Button>);
    expect(out).toContain("dark:bg-[#2D6A4F]");
    expect(out).toContain("text-[#FCFBF9]");
    expect(out).not.toContain("dark:text-[#191D1A]");
  });
  it("submit buttons keep their type", () => {
    expect(html(<Button type="submit">Go</Button>)).toContain('type="submit"');
  });
});

describe("Card", () => {
  it("uses only the three corner sizes", () => {
    expect(html(<Card size="sm">a</Card>)).toContain("rounded-[20px]");
    expect(html(<Card>a</Card>)).toContain("rounded-[24px]");
    expect(html(<Card size="lg">a</Card>)).toContain("rounded-[28px]");
  });
  it("renders as the element asked for and passes attributes through", () => {
    const out = html(<Card as="section" aria-label="Water">a</Card>);
    expect(out).toMatch(/^<section/);
    expect(out).toContain('aria-label="Water"');
  });
  it("interactive cards get press feedback; plain cards do not", () => {
    expect(html(<Card interactive>a</Card>)).toContain("press");
    expect(html(<Card>a</Card>)).not.toContain("press");
  });
  it("supports ink, muted and dashed tones in light and dark", () => {
    expect(html(<Card tone="ink">a</Card>)).toContain("bg-[#191D1A]");
    expect(html(<Card tone="dashed">a</Card>)).toContain("border-dashed");
    expect(html(<Card>a</Card>)).toContain("dark:bg-[#141916]");
  });
});

describe("SegmentedControl", () => {
  const opts = ["All", "Meals", "Workouts", "Tasks"] as const;
  const out = html(<SegmentedControl label="Show" options={opts} value="Meals" onChange={() => {}} />);
  it("is a labelled group of toggle buttons with the current one pressed", () => {
    expect(out).toContain('role="group"');
    expect(out).toContain('aria-label="Show"');
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(out.match(/aria-pressed="false"/g)).toHaveLength(3);
  });
  it("positions the sliding thumb under the selected segment", () => {
    expect(out).toContain("width:25%");
    expect(out).toContain("translateX(100%)");
  });
  it("keeps the thumb on the first segment when the value is unknown", () => {
    const o = html(<SegmentedControl label="Show" options={opts} value={"Nope" as any} onChange={() => {}} />);
    expect(o).toContain("translateX(0%)");
  });
});

describe("sheet drag", () => {
  it("follows the finger downward and resists upward pulls", () => {
    expect(dragOffset(120)).toBe(120);
    expect(dragOffset(0)).toBe(0);
    expect(dragOffset(-100)).toBeLessThan(0);
    expect(dragOffset(-100)).toBeGreaterThan(-30);
    expect(dragOffset(NaN)).toBe(0);
  });
  it("dismisses after a long drag or a fast flick, otherwise snaps back", () => {
    expect(shouldDismiss({ distance: 300, velocity: 0, height: 600 })).toBe(true);
    expect(shouldDismiss({ distance: 60, velocity: 1.2, height: 600 })).toBe(true);
    expect(shouldDismiss({ distance: 60, velocity: 0.1, height: 600 })).toBe(false);
    expect(shouldDismiss({ distance: 10, velocity: 3, height: 600 })).toBe(false);
    expect(shouldDismiss({ distance: -50, velocity: 2, height: 600 })).toBe(false);
    expect(shouldDismiss({ distance: 100, velocity: 0, height: 0 })).toBe(false);
  });
});

describe("sheet release", () => {
  it("ignores an old flick speed when the finger paused before lifting", () => {
    expect(releaseVelocity(1.2, 16)).toBe(1.2);
    expect(releaseVelocity(1.2, 300)).toBe(0);
    expect(releaseVelocity(NaN, 10)).toBe(0);
    expect(releaseVelocity(1.2, NaN)).toBe(0);
  });
});

describe("haptics", () => {
  it("vibrates briefly where supported and never throws where not", () => {
    const vibrate = vi.fn(() => true);
    expect(haptic("tap", { vibrate } as any)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(8);
    haptic("success", { vibrate } as any);
    expect(vibrate).toHaveBeenLastCalledWith([10, 40, 14]);
    expect(haptic("tap", {} as any)).toBe(false);
    expect(haptic("tap", { vibrate: () => { throw new Error("blocked"); } } as any)).toBe(false);
    expect(haptic("tap", undefined)).toBe(false);
  });
});

describe("motion rules", () => {
  const css = fs.readFileSync("styles/motion.css", "utf8");
  it("defines the three springs with a fallback for older browsers", () => {
    for (const name of ["--spring-soft", "--spring-snappy", "--spring-bouncy"]) expect(css).toContain(name);
    expect(css).toContain("@supports (transition-timing-function: linear(0, 1))");
  });
  it("turns motion off for people who ask for reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.press[\s\S]*transform: none/);
  });
  it("is loaded by the app", () => {
    expect(fs.readFileSync("app/globals.css", "utf8")).toContain("../styles/motion.css");
  });
});

describe("Sheet", () => {
  const src = fs.readFileSync("components/ui/Sheet.tsx", "utf8");
  it("has a grabber and drag-to-dismiss wired to the tested rules", () => {
    expect(src).toContain("sheet-grabber");
    expect(src).toContain("shouldDismiss");
    expect(src).toContain("sheet-panel");
  });
});

describe("Button confirm pulse", () => {
  it("shows no pulse until an action is confirmed", () => {
    expect(renderToStaticMarkup(<Button>Save</Button>)).not.toContain("confirm-pulse");
    expect(renderToStaticMarkup(<Button pulse={0}>Save</Button>)).not.toContain("confirm-pulse");
  });
  it("pulses once the action is confirmed, hidden from screen readers", () => {
    const html = renderToStaticMarkup(<Button pulse={1}>Save</Button>);
    expect(html).toContain(`<span aria-hidden="true" class="confirm-pulse"></span>`);
  });
  it("never lets its label wrap", () => {
    expect(renderToStaticMarkup(<Button>Save</Button>)).toContain("whitespace-nowrap");
  });
});
