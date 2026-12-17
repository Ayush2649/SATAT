import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import { alertFocusComplete, focusCompleteMessage } from "@/lib/focus/alert";

describe("focus timer end alert", () => {
  it("names the task and the minutes, and opens the Plan page", () => {
    expect(focusCompleteMessage(50, "DSA")).toEqual({
      title: "Focus session complete",
      body: '50 minutes on "DSA". Time for a short break.',
      url: "/dashboard/tasks",
      tag: "satat-focus",
    });
    expect(focusCompleteMessage(25, "  ").body).toBe("25 minutes done. Time for a short break.");
  });

  it("notifies, vibrates and chimes", async () => {
    const deps = { notify: vi.fn(async () => "service-worker"), vibrate: vi.fn(), chime: vi.fn() };
    await alertFocusComplete(25, "Read", deps);
    expect(deps.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Focus session complete" }));
    expect(deps.vibrate).toHaveBeenCalledWith([200, 100, 200]);
    expect(deps.chime).toHaveBeenCalledTimes(1);
  });

  it("one blocked channel does not stop the others", async () => {
    const deps = {
      notify: vi.fn(async () => "service-worker"),
      vibrate: vi.fn(() => { throw new Error("no vibrate"); }),
      chime: vi.fn(() => { throw new Error("sound blocked"); }),
    };
    await expect(alertFocusComplete(25, null, deps)).resolves.toBeUndefined();
    expect(deps.notify).toHaveBeenCalledTimes(1);
    deps.notify.mockRejectedValueOnce(new Error("denied"));
    await expect(alertFocusComplete(25, null, deps)).resolves.toBeUndefined();
  });

  it("the Plan page calls it when the timer ends", () => {
    const src = fs.readFileSync("components/tasks/TaskBoard.tsx", "utf8");
    expect(src).toContain("alertFocusComplete(");
  });
});
