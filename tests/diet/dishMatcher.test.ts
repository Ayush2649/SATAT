import { describe, it, expect } from "vitest";
import { formatMealTimeAndCategory } from "@/lib/diet/dishMatcher";

describe("dishMatcher", () => {
  it("formats meal time and category correctly", () => {
    const morningDate = new Date("2026-10-27T08:30:00");
    const morning = formatMealTimeAndCategory(morningDate.getTime());
    expect(morning.timeLabel).toBe("08:30 AM");
    expect(morning.categoryLabel).toBe("BREAKFAST");

    const lunchDate = new Date("2026-10-27T13:15:00");
    const lunch = formatMealTimeAndCategory(lunchDate.getTime());
    expect(lunch.timeLabel).toBe("01:15 PM");
    expect(lunch.categoryLabel).toBe("LUNCH");

    const eveningDate = new Date("2026-10-27T17:45:00");
    const evening = formatMealTimeAndCategory(eveningDate.getTime());
    expect(evening.timeLabel).toBe("05:45 PM");
    expect(evening.categoryLabel).toBe("EVENING FUEL");

    const dinnerDate = new Date("2026-10-27T20:30:00");
    const dinner = formatMealTimeAndCategory(dinnerDate.getTime());
    expect(dinner.timeLabel).toBe("08:30 PM");
    expect(dinner.categoryLabel).toBe("DINNER");
  });
});
