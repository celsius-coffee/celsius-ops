import { redirect } from "next/navigation";

// Claim batches were never used (0 batches, April to December 2026). Removed
// 29 Dec 2026; claims are paid from the list itself.
export default function InventoryPayAndClaimBatchesPage() {
  redirect("/inventory/pay-and-claim");
}
