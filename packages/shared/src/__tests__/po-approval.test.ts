import { describe, expect, it } from "vitest";
import { canApprovePo, poApprovalCounts, poApprovalError, poApproverWords, readPoApprovalRule } from "../po-approval";

const rule = { ...readPoApprovalRule({ approvers: ["tito"], owners: true, since: "2026-12-31T16:00:00Z" }), names: ["Tito"] };
const tito = { id: "tito", role: "MANAGER" };
const ariff = { id: "ariff", role: "MANAGER" };
const none = { approvedById: null, approvedByRole: null, approvedAt: null };
const by = (id: string, role: string, at = "2027-01-02T00:00:00Z") => ({ approvedById: id, approvedByRole: role, approvedAt: at });

describe("who approves a PO", () => {
  it("is the named approver, or an owner when owners are allowed", () => {
    expect(canApprovePo(rule, tito)).toBe(true);
    expect(canApprovePo(rule, { id: "x", role: "OWNER" })).toBe(true);
    expect(canApprovePo(rule, ariff)).toBe(false);
    expect(canApprovePo(rule, { id: "x", role: "ADMIN" })).toBe(false);
    expect(canApprovePo({ ...rule, owners: false }, { id: "x", role: "OWNER" })).toBe(false);
  });
  it("falls back to owners only when the setting is missing or broken", () => {
    for (const v of [undefined, null, "x", {}, { approvers: [] }, { approvers: "tito", owners: false }]) {
      const r = readPoApprovalRule(v);
      expect(canApprovePo(r, tito)).toBe(false);
      expect(canApprovePo(r, { id: "x", role: "OWNER" })).toBe(true);
      expect(poApproverWords(r)).toBe("an owner");
    }
  });
});

describe("sending a PO", () => {
  const send = (from: string, approval = none as Parameters<typeof poApprovalError>[1]["approval"], who = ariff) =>
    poApprovalError(rule, { from, to: "AWAITING_DELIVERY", by: who, approval });
  it("never happens from a draft, not even by the approver", () => {
    expect(send("DRAFT")).toMatch(/Tito/);
    expect(send("PENDING_APPROVAL", none, tito)).toMatch(/Tito/);
  });
  it("needs an approval that counts", () => {
    expect(send("APPROVED", by("tito", "MANAGER"))).toBeNull();
    expect(send("APPROVED", by("boss", "OWNER"))).toBeNull();
    expect(send("APPROVED", by("ariff", "MANAGER"))).toMatch(/Tito/);
    expect(send("APPROVED")).toMatch(/Tito/);
  });
  it("leaves orders approved before the rule as they were", () => {
    expect(poApprovalCounts(rule, by("ariff", "MANAGER", "2026-12-30T22:45:30Z"))).toBe(true);
    expect(poApprovalCounts({ ...rule, since: null }, by("ariff", "MANAGER", "2026-12-30T22:45:30Z"))).toBe(false);
  });
  it("does not get in the way once the supplier has it", () => {
    expect(send("SENT")).toBeNull();
    expect(poApprovalError(rule, { from: "AWAITING_DELIVERY", to: "COMPLETED", by: ariff, approval: none })).toBeNull();
    expect(poApprovalError(rule, { from: "DRAFT", to: "CANCELLED", by: ariff, approval: none })).toBeNull();
  });
});
