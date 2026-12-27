import { expect, it } from "vitest";
import { localDayBounds } from "./date-filters";

it("uses independently calculated local midnights across daylight saving time", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    expect(localDayBounds("2026-03-08", "2026-03-08")).toEqual({
      createdFrom: "2026-03-08T05:00:00.000Z",
      createdBefore: "2026-03-09T04:00:00.000Z",
    });
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
it("accepts leap days and rejects impossible or reversed dates", () => {
  expect(() => localDayBounds("2024-02-29", "2024-02-29")).not.toThrow();
  expect(() => localDayBounds("2026-02-29", "")).toThrow();
  expect(() => localDayBounds("2026-12-28", "2026-12-27")).toThrow();
});
