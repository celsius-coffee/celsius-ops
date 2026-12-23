import { describe, expect, it } from "vitest";
import { cartReminderDue } from "./reminders";

describe("cart closing same-day reminders", () => {
  it("waits two hours and stays on the same Malaysia day", () => {
    const sentAt = "2026-12-23T09:22:00.000Z"; // 5:22 PM MYT
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-23T10:00:00.000Z") })).toBe(false);
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-23T12:15:00.000Z") })).toBe(true);
    expect(cartReminderDue({ sentAt, now: new Date("2026-12-24T01:00:00.000Z") })).toBe(false);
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
