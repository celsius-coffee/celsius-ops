// Which agent's chat an Inbox item belongs to: the agent that prepared it, else
// the agent whose area it is (a leave request sits with Roster, a bill that
// doesn't match with Payables). Pure; used by the phone's Chats and an agent's room.
import type { RoleKey } from "@celsius/agents/src/roles";
import type { InboxItem } from "./types";

const BY_SOURCE: Record<string, RoleKey> = {
  leave: "roster", overtime: "roster", attendance: "roster", "shift-swaps": "roster",
  "pt-rates": "talent",
  "po-approval": "buyer",
  "not-invoiced": "payables", "invoice-problems": "payables", claims: "payables",
  transfers: "stock-controller",
  "review-replies": "reputation", "qr-feedback": "reputation",
  "finance-exceptions": "controller",
};

export const chatOf = (i: Pick<InboxItem, "source" | "agent">): string => i.agent ?? BY_SOURCE[i.source] ?? "agents-leader";
