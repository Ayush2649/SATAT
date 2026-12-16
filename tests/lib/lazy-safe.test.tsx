import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("next/dynamic", () => ({ default: (loader: any) => loader }));
vi.mock("@/components/ui/Sheet", () => ({
  default: ({ title, children, footer }: any) => <div role="dialog"><h2>{title}</h2>{children}{footer}</div>,
}));

import { safeLoader, LoadFailedSheet } from "@/lib/lazySafe";

describe("safeLoader", () => {
  const Real = () => <p>real</p>;
  const Fallback = () => <p>fallback</p>;
  it("gives the real screen when its download works", async () => {
    const mod = await safeLoader(async () => ({ default: Real }), Fallback)();
    expect(mod.default).toBe(Real);
  });
  it("gives the fallback instead of throwing when the download fails", async () => {
    const mod = await safeLoader<object>(() => Promise.reject(new Error("ChunkLoadError")), Fallback)();
    expect(mod.default).toBe(Fallback);
  });
});

describe("LoadFailedSheet", () => {
  it("explains the problem and offers Close and Reload at 44px", () => {
    const html = renderToStaticMarkup(<LoadFailedSheet onClose={() => {}} />);
    expect(html).toContain("Couldn&#x27;t open this");
    expect(html).toContain("Check your connection");
    expect(html).toContain("Close");
    expect(html).toContain("Reload");
    expect(html.match(/min-h-11/g)?.length).toBe(2);
  });
});

describe("every on-demand screen has a fallback", () => {
  const read = (p: string) => fs.readFileSync(p, "utf8");
  it("the modals fall back to the load-failed sheet and the tour to nothing", () => {
    expect(read("components/diet/DietPage.tsx")).toContain('const MealScannerModal = lazySafe(() => import("@/components/diet/MealScannerModal"), LoadFailedSheet);');
    expect(read("components/diet/DietPage.tsx")).toContain('const VoiceMealModal = lazySafe(() => import("@/components/diet/VoiceMealModal"), LoadFailedSheet);');
    expect(read("components/workout/WorkoutPage.tsx")).toContain('const VoiceLogModal = lazySafe(() => import("@/components/workout/VoiceLogModal"), LoadFailedSheet);');
    expect(read("components/ui/LazyProductTour.tsx")).toContain('const ProductTour = lazySafe(() => import("@/components/ui/ProductTour"));');
  });
  it("no page uses a bare dynamic import for them", () => {
    for (const p of ["components/diet/DietPage.tsx", "components/workout/WorkoutPage.tsx", "components/ui/LazyProductTour.tsx"]) {
      expect(read(p)).not.toContain("dynamic(");
    }
  });
});
