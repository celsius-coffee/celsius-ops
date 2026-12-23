import { describe, expect, it } from "vitest";
import { logSafe, rmPaymentStartedAt, rmTimesLogPart, settleLogLine } from "./settle-log";

describe("rmPaymentStartedAt", () => {
  it("reads the UTC start time out of an RM transaction id", () => {
    // C-4937: payment started 21:56:47 MYT on 21 Dec 2026.
    expect(rmPaymentStartedAt("261221135647300413502449")?.toISOString()).toBe("2026-12-21T13:56:47.000Z");
  });

  it("ignores Stripe ids, missing ids and impossible dates", () => {
    expect(rmPaymentStartedAt("pi_3UphiHJnfN45IBjS1l8ZJHTv")).toBeNull();
    expect(rmPaymentStartedAt(null)).toBeNull();
    expect(rmPaymentStartedAt("261341135647300413502449")).toBeNull();
  });
});

describe("settleLogLine", () => {
  it("says what confirmed the order and how long it took", () => {
    expect(settleLogLine({
      orderNumber: "C-4937", storeId: "conezion", via: "cron_expire",
      transactionId: "261221135647300413502449",
      createdAt: "2026-12-21T13:55:48Z", settledAt: new Date("2026-12-21T14:15:38Z"),
    })).toBe(
      "[settle] order=C-4937 store=conezion via=cron_expire since_order_s=1190 since_payment_start_s=1131 tx=261221135647300413502449",
    );
  });

  it("leaves the payment start blank when there is no RM transaction", () => {
    expect(settleLogLine({
      orderNumber: "C-1", storeId: "tamarind", via: "ipay88", transactionId: null,
      createdAt: "2026-12-21T13:55:48Z", settledAt: new Date("2026-12-21T13:55:58Z"),
    })).toContain("since_order_s=10 since_payment_start_s=- tx=-");
  });
});

describe("values from outside", () => {
  it("cannot forge extra log lines or run long", () => {
    expect(logSafe("C-1\n[settle] order=C-2")).toBe("C-1__settle__order_C-2");
    expect(logSafe("x".repeat(500))).toHaveLength(60);
    expect(logSafe(undefined)).toBe("-");
  });

  it("logs only RM's time fields, whichever exist", () => {
    expect(rmTimesLogPart({ item: { createdAt: "2026-12-21T13:56:47Z", transactionAt: "2026-12-21T13:57:20Z", payee: { name: "x" }, status: "SUCCESS" } }))
      .toBe("rm_createdAt=2026-12-21T13:56:47Z rm_transactionAt=2026-12-21T13:57:20Z");
    expect(rmTimesLogPart({ item: {} })).toBe("rm_times=none");
    expect(rmTimesLogPart(null)).toBe("rm_times=none");
  });
});
