import { describe, it, expect } from "vitest";
import { NAV_SECTIONS, locate, railPages, type UserProfile } from "./nav";

// Pins the section/page model described above NAV_SECTIONS: the rail lists one
// entry per section, the open section's pages nest under it, and on a phone
// those pages scroll as one row under the bar (components/office-shell.tsx),
// so a section must stay small enough for that.

const MAX_TABS = 7;

describe("backoffice nav structure", () => {
  it("every section fits in one row of tabs", () => {
    const tooWide = NAV_SECTIONS
      .map((s) => ({ label: s.label, tabs: s.subgroups ? s.subgroups.length : (s.items ?? []).filter((i) => !i.hidden).length }))
      .filter((s) => s.tabs > MAX_TABS);
    expect(tooWide, `sections with more than ${MAX_TABS} tabs`).toEqual([]);
  });

  it("no page is listed twice", () => {
    const seen = new Map<string, number>();
    for (const s of NAV_SECTIONS) {
      const items = [...(s.items ?? []), ...(s.subgroups?.flatMap((g) => g.items) ?? [])];
      for (const i of items) seen.set(i.href, (seen.get(i.href) ?? 0) + 1);
    }
    expect([...seen].filter(([, n]) => n > 1).map(([h]) => h)).toEqual([]);
  });

  it("section and tab names are unique, so no two pages read the same", () => {
    const sections = NAV_SECTIONS.map((s) => s.label);
    expect(new Set(sections).size).toBe(sections.length);
    for (const s of NAV_SECTIONS) {
      const tabs = s.subgroups?.map((g) => g.label) ?? [];
      expect(new Set(tabs).size, `duplicate tab in ${s.label}`).toBe(tabs.length);
    }
  });

  it("only Settings sits last, on its own", () => {
    expect(NAV_SECTIONS.filter((s) => s.placement === "footer").map((s) => s.label)).toEqual(["Settings"]);
  });
});

// The shell (components/office-shell.tsx) nests the open section's pages in the
// rail and shows the current page's views as tabs. These pin where a URL lands.
const owner: UserProfile = { id: "o", name: "Owner", role: "OWNER", outletId: null, moduleAccess: [] };
const section = (label: string) => NAV_SECTIONS.find((s) => s.label === label)!;
const pagesOf = (label: string) => railPages(section(label), owner).map((p) => p.label);

describe("shell placement", () => {
  it("the menu is the approved one (owner, 30 Dec 2026; docs/design/backoffice-structure.md §2g)", () => {
    // Adding a page means taking one away, or a reason here.
    const rail = NAV_SECTIONS.filter((s) => s.placement !== "footer");
    expect(rail.map((s) => s.label)).toEqual(["Agents", "Sales", "Customers", "Menu", "Stock", "Orders", "Team", "Money", "Standards"]);
    expect(rail.reduce((n, s) => n + railPages(s, owner).length, 0)).toBeLessThanOrEqual(36);
    expect(pagesOf("Customers")).toEqual(["Customers", "Rewards", "Reviews", "Messages and ads", "Cart enquiries"]);
    expect(pagesOf("Menu")).toEqual(["Menu items", "Recipes"]);
    expect(pagesOf("Stock")).toEqual(["Stock now", "Sunday count", "Stock history", "Waste and transfers"]);
    expect(pagesOf("Orders")).toEqual(["Orders", "Deliveries", "Bills", "Payments", "Usage", "Suppliers", "Supplier chats"]);
    expect(pagesOf("Team")).toEqual(["Roster", "Hours", "Leave", "Payroll", "People"]);
    expect(pagesOf("Money")).toEqual(["Overview", "Bank feed", "Reports"]);
    expect(pagesOf("Standards")).toEqual(["Checklists", "Audits", "SOPs"]);
  });

  it("a view's URL lights up its page and section", () => {
    const p = locate("/inventory/reconciliation", owner);
    expect(p?.section.label).toBe("Orders");
    expect(p?.page?.label).toBe("Bills");
    expect(p?.page?.tabs.map((t) => t.label)).toEqual(["Bills", "Pay suppliers", "Bill match"]);
  });

  it("a deep URL under a page still lands on that page", () => {
    expect(locate("/inventory/orders/abc-123", owner)?.page?.label).toBe("Orders");
    expect(locate("/hr/employees/abc", owner)?.page?.label).toBe("People");
  });

  it("pages and tabs follow the user's grants", () => {
    const manager: UserProfile = { id: "m", name: "Mgr", role: "MANAGER", outletId: "x", moduleAccess: ["inventory:invoices"] };
    const pages = railPages(section("Orders"), manager);
    expect(pages.map((p) => p.label)).toEqual(["Bills"]);
    expect(pages[0].href).toBe("/inventory/invoices");
    expect(railPages(section("Money"), manager)).toEqual([]); // finance:* is owner/admin only
  });

  it("set-up pages live in Settings, not in the menu", () => {
    for (const href of ["/loyalty/missions", "/loyalty/mystery", "/loyalty/admin-claimables", "/pickup/splash-posters", "/inventory/groups", "/finance/coa"]) {
      expect(locate(href, owner)?.section.label, href).toBe("Settings");
    }
  });

  it("related views share one page", () => {
    const page = (href: string) => locate(href, owner)?.page?.label;
    expect(page("/reviews/geogrid")).toBe("Reviews");
    expect(page("/ads/grab")).toBe("Messages and ads"); // owner: "ads: keep"
    expect(page("/inventory/transfers")).toBe("Waste and transfers");
    expect(page("/inventory/packaging")).toBe("Recipes");
    expect(page("/inventory/perishables")).toBe("Stock now");
    expect(page("/finance/today")).toBe("Overview");
    expect(page("/finance/stripe-settlements")).toBe("Bank feed");
    expect(page("/finance/transactions")).toBe("Reports");
  });

  it("the home page belongs to no section", () => {
    expect(locate("/dashboard", owner)).toBeUndefined();
  });
});
