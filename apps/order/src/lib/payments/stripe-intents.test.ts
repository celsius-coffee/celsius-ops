import { describe, expect, it, vi } from "vitest";
import { decidingIntent, retireIntent, type IntentApi } from "./stripe-intents";

const intent = (status: string, orderId = "o1") => ({ id: "pi_1", status, metadata: { orderId } });
const opts = { intentId: "pi_1", orderId: "o1", options: { stripeAccount: "acct_outlet" } };

function api(...statuses: string[]) {
  const retrieve = vi.fn<IntentApi["retrieve"]>();
  for (const s of statuses) retrieve.mockResolvedValueOnce(intent(s));
  return { retrieve, cancel: vi.fn<IntentApi["cancel"]>(async () => intent("canceled")) };
}

describe("retireIntent", () => {
  it("cancels the unpaid Apple Pay payment before the customer pays another way", async () => {
    const a = api("requires_payment_method");
    expect(await retireIntent(a, opts)).toBe("retired");
    expect(a.cancel).toHaveBeenCalledWith("pi_1", { cancellation_reason: "abandoned" }, opts.options);
  });

  it.each(["succeeded", "processing"])("blocks a second payment when the first is %s", async (status) => {
    const a = api(status);
    expect(await retireIntent(a, opts)).toBe("already_paid");
    expect(a.cancel).not.toHaveBeenCalled();
  });

  it("blocks a second payment when the first lands during the switch", async () => {
    const a = api("requires_action", "succeeded");
    a.cancel.mockRejectedValueOnce(new Error("cannot cancel"));
    expect(await retireIntent(a, opts)).toBe("already_paid");
  });

  it("throws, so nothing new is charged, when the payment can't be closed", async () => {
    const a = api("requires_action", "requires_action");
    a.cancel.mockRejectedValueOnce(new Error("Stripe down"));
    await expect(retireIntent(a, opts)).rejects.toThrow("Stripe down");
  });

  it("can be retried, and refuses another order's payment", async () => {
    expect(await retireIntent(api("canceled"), opts)).toBe("retired");
    const other = api();
    other.retrieve.mockResolvedValueOnce(intent("requires_payment_method", "o2"));
    await expect(retireIntent(other, opts)).rejects.toThrow("does not belong");
    expect(other.cancel).not.toHaveBeenCalled();
  });
});

describe("decidingIntent", () => {
  it("prefers a paid intent, then the newest open one, over a closed one", () => {
    const closed = { status: "canceled", created: 3 };
    const open = { status: "requires_payment_method", created: 2 };
    const paid = { status: "succeeded", created: 1 };
    expect(decidingIntent([closed, open, paid])).toBe(paid);
    expect(decidingIntent([closed, open])).toBe(open);
    expect(decidingIntent([closed])).toBe(closed);
    expect(decidingIntent([])).toBeUndefined();
  });
});
