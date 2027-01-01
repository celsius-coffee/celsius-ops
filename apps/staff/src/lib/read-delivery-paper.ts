// Ask Office to read the photo of a delivery and find its order. Office holds the
// reading, the item matching and the stock rules (its lib/inventory/read-delivery.ts).
// If this call is lost, Office's procurement loop reads the photo later.

import { createServiceToken } from "@celsius/auth";
import { BACKOFFICE_URL } from "@/lib/ai-prefill";

export async function readDeliveryPaper(receivingId: string): Promise<void> {
  try {
    const res = await fetch(`${BACKOFFICE_URL}/api/inventory/receivings/${receivingId}/paper`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await createServiceToken("inventory.read-delivery")}` },
      body: JSON.stringify({ action: "read" }),
      signal: AbortSignal.timeout(55_000),
    });
    if (!res.ok) console.error("[read-delivery-paper] failed:", res.status, await res.text().catch(() => ""));
  } catch (err) {
    console.error("[read-delivery-paper] failed:", err);
  }
}
