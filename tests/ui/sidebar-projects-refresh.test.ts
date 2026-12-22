import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import { announceDataChanged, DATA_CHANGED_EVENT } from "@/lib/readCache";

afterEach(() => { vi.unstubAllGlobals(); });

describe("sidebar workspaces stay current", () => {
  it("announces which collections a write changed", () => {
    const events: Array<{ type: string; detail: unknown }> = [];
    vi.stubGlobal("window", { dispatchEvent: (e: CustomEvent) => { events.push({ type: e.type, detail: e.detail }); return true; } });
    vi.stubGlobal("CustomEvent", class { type: string; detail: unknown; constructor(t: string, i: { detail: unknown }) { this.type = t; this.detail = i.detail; } });
    announceDataChanged(["projects", "tasks"]);
    expect(events).toEqual([{ type: DATA_CHANGED_EVENT, detail: { collections: ["projects", "tasks"] } }]);
  });
  it("every write announces, and the sidebar refetches projects on it", () => {
    const fsrc = fs.readFileSync("lib/firestore.ts", "utf8");
    expect(fsrc).toMatch(/collections\.forEach\(invalidateReads\);\s*\/\/[^\n]*\n\s*announceDataChanged\(collections\);/);
    const nav = fs.readFileSync("components/Navigation.tsx", "utf8");
    expect(nav).toContain('detail?.collections?.includes("projects")) void load();');
    expect(nav).toContain("window.removeEventListener(DATA_CHANGED_EVENT, onChanged);");
  });
});
