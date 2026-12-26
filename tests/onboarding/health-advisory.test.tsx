import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));
import { StepReveal } from "@/components/onboarding/StepReveal";
(globalThis as any).React = React;
import { revealSafety, sendAdvisoryAcknowledgement, HEALTH_ADVISORY, NO_PLAN_NOTE } from "@/lib/onboarding/advisory";

const values = (over: object = {}) => ({ includeWorkouts: true, availableTrainingTimeMinutes: "30-45", ...over }) as any;
const result = (sensitive: boolean, over: object = {}) => ({
  systemRhythm: { nutritionStatus: sensitive ? "withheld_health_sensitive" : "calculated", targetCalories: sensitive ? null : 2100, proteinGrams: 120, healthSensitivityMode: sensitive },
  starterRoutine: sensitive ? null : { name: "Full Body", templateIds: [] }, ...over,
});
const render = (r: any, v = values(), update = false) => renderToStaticMarkup(<StepReveal formValues={v} completedResult={r} isUpdateMode={update} />);
/** React writes ' as &#x27; in markup. */
const html = (s: string) => s.replace(/'/g, "&#x27;");

describe("reveal: what a health-sensitive user is shown", () => {
  it.each([
    [true, null, true, { advisory: true, noPlan: true }],
    [true, null, false, { advisory: true, noPlan: false }],
    [false, null, true, { advisory: false, noPlan: false }],
    [undefined, null, true, { advisory: false, noPlan: false }],
  ])("sensitive=%s routine=%s wantsWorkouts=%s", (healthSensitive, routine, includeWorkouts, expected) => {
    expect(revealSafety({ healthSensitive, hasRoutine: Boolean(routine), includeWorkouts })).toEqual(expected);
  });

  it("shows the advisory and the no-plan note, without a made-up weekly plan", () => {
    const out = render(result(true));
    expect(out).toContain(html(HEALTH_ADVISORY));
    expect(out).toContain("I understand");
    expect(out).toContain(html(NO_PLAN_NOTE));
    expect(out).not.toMatch(/Upper Body A|Wed Rest|eccentric|workout split/);
  });
  it("Go to dashboard waits for the tap", () => {
    expect(render(result(true))).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Go to dashboard/);
    expect(render(result(false))).not.toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Go to dashboard/);
  });
  it("Update my setup waits for the tap too", () => {
    expect(render(result(true), values(), true)).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Update my setup/);
  });
  it("does not blame the health answer when no workouts were wanted", () => {
    const out = render(result(true), values({ includeWorkouts: false }));
    expect(out).toContain(html(HEALTH_ADVISORY));
    expect(out).not.toContain(html(NO_PLAN_NOTE));
  });
  it("other users see the same reveal as before", () => {
    const out = render(result(false));
    expect(out).not.toContain("I understand");
    expect(out).toMatch(/Upper Body A/);
    expect(out).toMatch(/Wed Rest/);
  });
});

describe("saving the acknowledgement from the browser", () => {
  const fetchMock = vi.fn();
  beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
  it("reports success and failure, and never throws", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true });
    expect(await sendAdvisoryAcknowledgement()).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/onboarding/acknowledge-advisory");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ acknowledged: true });
    fetchMock.mockResolvedValueOnce({ ok: false });
    expect(await sendAdvisoryAcknowledgement()).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await sendAdvisoryAcknowledgement()).toBe(false);
  });
});
