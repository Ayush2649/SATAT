import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ action: null as string | null, calls: [] as string[] }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.action ? { action: nav.action } : {}),
  useRouter: () => ({ replace: (path: string) => nav.calls.push(`replace ${path}`) }),
}));
// Just enough React to run the hook twice: refs persist, effects run at once.
const refs = vi.hoisted(() => ({ list: [] as { current: unknown }[], at: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: (init: unknown) => (refs.list[refs.at] ??= { current: init }, refs.list[refs.at++]),
  useEffect: (fn: () => void) => fn(),
}));
import { useUrlAction } from "@/lib/useUrlAction";

const useLink = (action: string | null) => {
  nav.action = action;
  refs.at = 0;
  useUrlAction("/dashboard/tasks", ["new", "new_project"], (a) => nav.calls.push(`open ${a}`));
};

describe("links that open something (?action=)", () => {
  it("clean the address before opening, open once, and ignore unknown actions", () => {
    useLink("new");
    expect(nav.calls).toEqual(["replace /dashboard/tasks"]);
    useLink(null);
    useLink(null);
    expect(nav.calls).toEqual(["replace /dashboard/tasks", "open new"]);
    useLink("other");
    useLink(null);
    expect(nav.calls).toHaveLength(2);
  });
  it("Plan and Fuel both use it, so Back never lands on a link that reopens a sheet", () => {
    for (const file of ["components/tasks/TaskBoard.tsx", "components/diet/DietPage.tsx"]) {
      const src = fs.readFileSync(file, "utf8");
      expect(src).toContain("useUrlAction(");
      expect(src).not.toContain('get("action")');
    }
  });
  it("signed-out visitors are sent home from onboarding before the page loads; the age page stays open", () => {
    const matcher = fs.readFileSync("middleware.ts", "utf8").match(/matcher: (\[.*\])/)![1];
    expect(JSON.parse(matcher)).toEqual(["/dashboard/:path*", "/onboarding"]);
  });
});
