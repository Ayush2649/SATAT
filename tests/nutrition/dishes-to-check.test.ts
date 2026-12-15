import { describe, it, expect } from "vitest";
import { dishesToCheck, checkBannerText, logButtonText, UNKNOWN_MICROS, type ScanComponent } from "@/lib/nutrition/scan-review";

const row = (over: Partial<ScanComponent>): ScanComponent => ({ id: over.name!, name: "x", amount: "100", unit: "g", per100g: { calories: 100, proteinG: 1, carbsG: 1, fatG: 1 }, micros: { ...UNKNOWN_MICROS }, source: "", confirmed: false, portionSource: "photo", ...over });
const idli = row({ name: "Idli", reviewNote: "Check this dish and its amount; the photo was unclear." });
const chutney = row({ name: "Coconut Chutney", per100g: null });
const egg = row({ name: "Boiled Eggs" });

describe("dishes that need the user's confirmation", () => {
  it("are the rows with a review note or missing nutrition", () => {
    expect(dishesToCheck([idli, chutney, egg]).map(r => r.name)).toEqual(["Idli", "Coconut Chutney"]);
    expect(dishesToCheck([egg])).toEqual([]);
  });
  it("banner names them in plain words", () => {
    expect(checkBannerText([idli])).toEqual({ title: "Confirm 1 dish before logging", names: "Idli" });
    expect(checkBannerText([idli, chutney])).toEqual({ title: "Confirm 2 dishes before logging", names: "Idli and Coconut Chutney" });
    expect(checkBannerText([idli, chutney, egg])?.names).toBe("Idli, Coconut Chutney and Boiled Eggs");
    expect(checkBannerText([])).toBeNull();
  });
  it("log button says what is left to do instead of just greying out", () => {
    expect(logButtonText({ toCheck: 2, suggestions: 0, logLabel: "Log meal" })).toBe("Confirm 2 dishes to log");
    expect(logButtonText({ toCheck: 1, suggestions: 3, logLabel: "Log meal" })).toBe("Confirm 1 dish to log");
    expect(logButtonText({ toCheck: 0, suggestions: 1, logLabel: "Log meal" })).toBe("Answer the missing-dish check to log");
    expect(logButtonText({ toCheck: 0, suggestions: 0, logLabel: "Log to Dec 12" })).toBe("Log to Dec 12");
  });
});
