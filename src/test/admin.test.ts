import { describe, it, expect } from "vitest";
import { suspensionUntil, suspensionActive, requireAdminRole } from "@/lib/admin";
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

describe("admin role enforcement", () => {
  it("refuses a non-admin or failed role lookup", async () => {
    await expect(requireAdminRole({rpc: async () => ({data:false})},"caller")).rejects.toThrow("Admins only");
    await expect(requireAdminRole({rpc: async () => ({data:true,error:new Error("failed")})},"caller")).rejects.toThrow("Admins only");
  });
  it("asks the database for the authenticated caller's admin role", async () => {
    const calls: unknown[] = [];
    await requireAdminRole({rpc: async (name,args) => {calls.push([name,args]);return {data:true};}},"verified-caller");
    expect(calls).toEqual([["has_role",{_user_id:"verified-caller",_role:"admin"}]]);
  });
});
