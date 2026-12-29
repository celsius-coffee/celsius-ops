import { describe, expect, it } from "vitest";
import { backHref, isTabPage } from "./phone-tabs";
import type { UserProfile } from "./nav";

const owner: UserProfile = { id: "o", name: "Owner", role: "OWNER", outletId: null, moduleAccess: [] };

describe("the phone's tabs", () => {
  it("only the four tabs' own pages show the bar", () => {
    expect(["/dashboard", "/chats", "/workspaces", "/you"].every(isTabPage)).toBe(true);
    expect(["/inbox", "/chats/roster", "/hr/roster", "/settings"].some(isTabPage)).toBe(false);
  });
  it("Back goes to the tab a page belongs under", () => {
    expect(backHref("/chats/roster", owner)).toBe("/chats");
    expect(backHref("/inbox", owner)).toBe("/chats");
    expect(backHref("/hr/roster", owner)).toBe("/workspaces");
    expect(backHref("/settings", owner)).toBe("/you");
    expect(backHref("/settings/outlets", owner)).toBe("/settings");
  });
});
