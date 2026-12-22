// Orders-tab bucketing. Pending stays "in progress" until the server
// marks the order failed or cancelled. A client-side 10-minute timeout
// used to relabel an unpaid bank debit as failed and drop it out of
// "In progress" while payment was still confirming — C-4937 on
// 21 Dec 2026 took 19 minutes from create to confirmed, and the
// customer placed a second order in that window.

export const ACTIVE_ORDER_STATUSES = new Set(["pending", "paid", "preparing", "ready"]);

export function orderTab(status: string | null | undefined): "active" | "past" {
  const raw = (status ?? "pending").toLowerCase();
  return ACTIVE_ORDER_STATUSES.has(raw) ? "active" : "past";
}
