import { describe, expect, it } from "vitest";
import { cartReminderDue } from "./reminders";

describe("cart closing reminders", () => {
  it("waits two hours, and gives up before the WhatsApp window closes", () => {
    const sentAt = "2026-12-23T09:22:00.000Z"; // 5:22 PM MYT
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-23T10:00:00.000Z") })).toBe(false);
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-23T12:15:00.000Z") })).toBe(true);
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-24T08:30:00.000Z") })).toBe(false);
  });

  it("holds a late-night reminder until 9 AM Malaysia time", () => {
    const sentAt = "2026-12-28T15:27:39.000Z"; // 11:27 PM MYT
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-28T17:30:00.000Z") })).toBe(false);
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-29T00:59:00.000Z") })).toBe(false);
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-29T01:00:00.000Z") })).toBe(true);
    // 8:30 PM quote: two hours later is 10:30 PM, so it also waits.
    expect(cartReminderDue({ sentAt: "2026-12-28T12:30:00.000Z", now: new Date("2026-12-28T14:30:00.000Z") })).toBe(false);
  });

  it("sends only once", () => {
    expect(
      cartReminderDue({
        sentAt: "2026-12-23T09:22:00.000Z",
        alreadySent: true,
        now: new Date("2026-12-23T12:15:00.000Z"),
      }),
    ).toBe(false);
  });
});
