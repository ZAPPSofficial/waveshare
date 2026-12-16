import { describe, it, expect } from "vitest";
import { suspensionUntil, suspensionActive } from "@/lib/admin";
describe("admin suspension duration", () => {
  const now = Date.parse("2026-12-15T06:34:00Z");
  it("lasts exactly the admin-chosen number of days", () => {
    expect(suspensionUntil(1, now)).toBe("2026-12-16T06:34:00.000Z");
    expect(suspensionUntil(30, now)).toBe("2027-01-14T06:34:00.000Z");
  });
  it("rejects invalid durations", () => { for (const days of [0,-1,1.5,NaN,36501]) expect(() => suspensionUntil(days,now)).toThrow(); });
  it("automatically ends at the expiry time", () => {
    expect(suspensionActive("2026-12-15T06:34:01Z",now)).toBe(true);
    expect(suspensionActive("2026-12-15T06:34:00Z",now)).toBe(false);
    expect(suspensionActive(null,now)).toBe(false);
  });
});
