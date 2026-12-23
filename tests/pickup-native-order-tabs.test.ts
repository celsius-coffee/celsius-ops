import { describe, it, expect } from "vitest";
import { orderTab } from "../apps/pickup-native/lib/order-tabs";

describe("orderTab", () => {
  it("keeps a pending order in progress even after the old 10-minute client timeout", () => {
    // C-4937 was created at 21:55 MYT and confirmed 19 minutes later.
    // The Orders tab must still list it while the bank debit is confirming.
    expect(orderTab("pending")).toBe("active");
    expect(orderTab("paid")).toBe("active");
    expect(orderTab("preparing")).toBe("active");
    expect(orderTab("ready")).toBe("active");
  });

  it("puts completed, cancelled, and failed orders in past", () => {
    expect(orderTab("completed")).toBe("past");
    expect(orderTab("cancelled")).toBe("past");
    expect(orderTab("failed")).toBe("past");
  });
});
