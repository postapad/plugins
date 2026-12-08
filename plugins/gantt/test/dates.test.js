import { describe, expect, it } from "vitest";
import { addDays, addMonths, dayOf, diffDays, fromDays, stepValue, toDays, weekday, withDay } from "../src/dates.js";

describe("dates", () => {
  it("round-trips day numbers", () => {
    expect(fromDays(toDays("2026-03-01"))).toBe("2026-03-01");
    expect(fromDays(toDays("2024-02-29") + 1)).toBe("2024-03-01");
  });

  it("uses the calendar day of a date-time as written", () => {
    expect(dayOf("2026-03-04T23:30:00-08:00")).toBe("2026-03-04");
    expect(dayOf(null)).toBe(null);
  });

  it("shifts dates and keeps time and offset", () => {
    expect(addDays("2026-02-27", 3)).toBe("2026-03-02");
    expect(addDays("2026-03-04T09:00:00+09:00", -4)).toBe("2026-02-28T09:00:00+09:00");
    expect(withDay("2026-03-04T09:00:00Z", "2026-03-06")).toBe("2026-03-06T09:00:00Z");
  });

  it("adds months and clamps to the end of the month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -2)).toBe("2025-11-15");
    expect(addMonths("2026-12-10T08:00:00Z", 1)).toBe("2027-01-10T08:00:00Z");
  });

  it("steps by the zoom unit", () => {
    expect(stepValue("2026-03-01", 2, "day")).toBe("2026-03-03");
    expect(stepValue("2026-03-01", 1, "week")).toBe("2026-03-08");
    expect(stepValue("2026-03-31", 1, "month")).toBe("2026-04-30");
  });

  it("measures differences and weekdays (Monday = 0)", () => {
    expect(diffDays("2026-03-10", "2026-03-01")).toBe(9);
    expect(weekday("2026-03-02")).toBe(0); // a Monday
    expect(weekday("2026-03-08")).toBe(6);
  });
});
