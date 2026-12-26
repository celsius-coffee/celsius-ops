"use client";

import { useState, useEffect, useCallback } from "react";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CameraCaptureModal } from "@/components/camera-capture-modal";
import { compressImage } from "@/lib/compress-image";
import {
  Package,
  Camera,
  Check,
  AlertTriangle,
  Truck,
  FileText,
  X,
  Loader2,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface OrderItem {
  id: string;
  productId: string;
  product: string;
  sku: string;
  uom: string;
  shelfLifeDays: number | null;
  package: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes: string | null;
  // Balance-receiving context (see /api/orders GET): after a partial delivery,
  // `quantity` is overwritten to the cumulative received — these carry the
  // original target and the running total so the form can prefill the balance.
  orderedOriginalQty?: number;
  receivedSoFarQty?: number;
  remainingQty?: number;
}

interface Order {
  id: string;
  orderNumber: string;
  supplier: string;
  supplierId: string;
  status: string;
  totalAmount: number;
  deliveryDate: string | null;
  items: OrderItem[];
}

interface ReceivingRecord {
  id: string;
  orderNumber: string;
  supplier: string;
  receivedBy: string;
  receivedAt: string;
  status: string;
  items: {
    id: string;
    product: string;
    orderedQty: number | null;
    receivedQty: number;
  }[];
}

/** What staff counted, as typed. */
type ReceivedQty = Record<string, string>;

type DeliveryPaper = "DO" | "INVOICE" | "BOTH";

const PAPERS: { value: DeliveryPaper; label: string }[] = [
  { value: "DO", label: "Delivery order" },
  { value: "INVOICE", label: "Invoice" },
  { value: "BOTH", label: "Both" },
];

interface UserSession {
  id: string;
  name: string;
  outletId: string;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

// Receivable PO statuses — anything Sent onwards. DRAFT / PENDING_APPROVAL /
// APPROVED don't appear in the staff picker because procurement hasn't yet
// transmitted the PO to the supplier (so no goods would be in transit).
// Once procurement clicks Send, the PO shows up here for staff to receive
// against — even if the supplier invoice arrives days later (credit terms).
const PENDING_STATUSES = ["SENT", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"];

// Pill label + color for the PO card so staff can see at a glance whether
// the PO is freshly sent, expected, or already partially received.
const STATUS_PILL: Record<string, { label: string; cls: string }> = {
  SENT: { label: "Sent", cls: "border-info text-info-text bg-info-soft" },
  PARTIALLY_RECEIVED: { label: "Partial", cls: "border-warn text-warn-text bg-warn-soft" },
};

// The quantity the CURRENT delivery is expected to bring: the remaining
// balance on a partially-received PO, else the ordered quantity. Never
// prefill `quantity` on a partial PO — it has been overwritten to the
// already-received cumulative, and confirming it would double-receive.
function expectedNow(item: OrderItem): number {
  return item.remainingQty ?? item.quantity;
}

function isPerishable(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes("milk") || lower.includes("cream") || lower.includes("yogurt");
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    const futureDays = Math.abs(diffDays);
    if (futureDays === 1) return "Tomorrow";
    return `In ${futureDays} days`;
  }
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  return date.toLocaleDateString("en-MY", { day: "numeric", month: "short" });
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function ReceivePage() {
  /* Data state */
  const [pendingOrders, setPendingOrders] = useState<Order[]>([]);
  const [recentReceivings, setRecentReceivings] = useState<ReceivingRecord[]>([]);
  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);

  /* Form state */
  const [selectedPO, setSelectedPO] = useState<Order | null>(null);
  const [receivedQtys, setReceivedQtys] = useState<ReceivedQty>({});
  const [invoicePhotos, setInvoicePhotos] = useState<string[]>([]);
  const [expiryDates, setExpiryDates] = useState<Record<string, string>>({});
  const [paper, setPaper] = useState<DeliveryPaper | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  /* ---- Fetch data ------------------------------------------------ */

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [ordersRes, receivingsRes, userRes] = await Promise.all([
        // Filter server-side and sort oldest-first. Fetching every status and
        // filtering below spent most of the 100-row page on COMPLETED and
        // CANCELLED POs, and newest-first buried the overdue ones — together
        // that hid 220 of 358 receivable POs from the people meant to receive
        // them. The client-side filter stays as a belt-and-braces check.
        fetch(
          `/api/orders?limit=100&sort=oldest&status=${PENDING_STATUSES.join(",")}`,
        ),
        fetch("/api/receivings?limit=10"),
        fetch("/api/auth/me"),
      ]);

      if (ordersRes.ok) {
        const data = await ordersRes.json();
        const allOrders: Order[] = data.items ?? data;
        setPendingOrders(
          allOrders.filter((o) => PENDING_STATUSES.includes(o.status)),
        );
      }

      if (receivingsRes.ok) {
        const recJson = await receivingsRes.json();
        const allReceivings: ReceivingRecord[] = recJson.data ?? recJson;
        setRecentReceivings(allReceivings.slice(0, 5));
      }

      if (userRes.ok) {
        const session = await userRes.json();
        setUser(session);
      }
    } catch (err) {
      console.error("Failed to load receiving data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  /* ---- Actions --------------------------------------------------- */

  const openPO = (po: Order) => {
    setSelectedPO(po);
    // Counts start blank and the ordered amount isn't shown, so the count is
    // what is on the floor and not a copy of the order.
    setReceivedQtys({});
    setPaper(null);
    setSubmitError(null);
    setInvoicePhotos([]);
    setExpiryDates({});
    setSubmitSuccess(false);
  };

  const updateReceivedQty = (itemId: string, qty: string) => {
    setReceivedQtys((prev) => ({ ...prev, [itemId]: qty }));
  };

  const [compressing, setCompressing] = useState(false);

  // Compress + accumulate a freshly-captured photo blob from the camera modal
  const handleCameraCapture = async (blob: Blob) => {
    setCompressing(true);
    try {
      const file = new File([blob], `invoice-${Date.now()}.jpg`, { type: "image/jpeg" });
      const compressed = await compressImage(file);
      setInvoicePhotos((prev) => [...prev, compressed]);
    } catch (err) {
      console.error("Failed to compress image:", err);
    } finally {
      setCompressing(false);
    }
  };

  const removePhoto = (index: number) => {
    setInvoicePhotos((prev) => prev.filter((_, i) => i !== index));
  };

  // Every line needs a count, 0 included, so a blank is never read as "none came".
  const allCounted = selectedPO?.items.every((item) => {
    const n = parseFloat(receivedQtys[item.id] ?? "");
    return Number.isFinite(n) && n >= 0;
  });
  const missingStep =
    invoicePhotos.length === 0
      ? "Photo the paper first"
      : !paper
        ? "Choose what the paper is"
        : !allCounted
          ? "Count every item"
          : null;

  const submitReceiving = async () => {
    if (!selectedPO || !user) return;
    setSubmitting(true);
    setSubmitError(null);

    const payload = {
      orderId: selectedPO.id,
      outletId: user.outletId,
      supplierId: selectedPO.supplierId,
      items: selectedPO.items.map((item) => {
        const receivedQty = parseFloat(receivedQtys[item.id] ?? "") || 0;
        return {
          productId: item.productId,
          // Snapshot the ORIGINAL order target (not the overwritten cumulative)
          // so completeness math on later receivings stays anchored correctly.
          orderedQty: item.orderedOriginalQty ?? item.quantity,
          receivedQty,
          expiryDate: expiryDates[item.id] || undefined,
          // Discrepancy is vs what's still EXPECTED on this receiving
          // (expectedNow), not the cumulative `item.quantity` — on a partially
          // received PO the latter is the running total, so a correct balance
          // delivery was being stamped "Quantity mismatch".
          discrepancyReason:
            receivedQty !== expectedNow(item)
              ? "Quantity mismatch"
              : undefined,
        };
      }),
      notes: null,
      paper,
      invoicePhotos,
    };

    try {
      const res = await fetch("/api/receivings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setSubmitSuccess(true);
        // Brief delay to show success state before navigating back
        setTimeout(() => {
          setSelectedPO(null);
          setReceivedQtys({});
          setInvoicePhotos([]);
          setExpiryDates({});
          setSubmitSuccess(false);
          fetchData(); // Refresh lists
        }, 1200);
      } else {
        // Surface the failure — this used to only console.error, so a rejected
        // delivery (bad PO status, ambiguous package, expired session, or a 413
        // when many invoice photos push the body over the platform limit) left
        // the form sitting there and staff believed stock was recorded when it
        // wasn't.
        const body = await res.json().catch(() => null);
        setSubmitError(
          body?.error ??
            (res.status === 413
              ? "The photos made this too large to upload. Remove a photo or two and try again."
              : `Couldn't record this delivery (${res.status}). Nothing was saved — try again.`),
        );
      }
    } catch {
      setSubmitError("Network error — the delivery was not recorded. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  /* ---- Render ---------------------------------------------------- */

  if (loading) {
    return (
      <>
        <TopBar title="Receive a delivery" />
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-text-3" />
        </div>
      </>
    );
  }

  if (submitSuccess) {
    return (
      <>
        <TopBar title="Receive a delivery" />
        <div className="flex flex-col items-center justify-center gap-3 py-20">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ok-soft">
            <Check className="h-7 w-7 text-ok-text" />
          </div>
          <p className="text-sm font-medium text-text">Count saved</p>
          <p className="text-xs text-text-3">The office will check it against the order</p>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar title="Receive a delivery" />

      {!selectedPO ? (
        <div className="px-4 py-3">
          <div className="mx-auto max-w-lg space-y-4">
            {/* Expected today */}
            <div>
              <div className="mb-2 flex items-center gap-2">
                <Truck className="h-4 w-4 text-brand-text" />
                <h2 className="text-sm font-semibold text-text">
                  Expected today
                </h2>
                <Badge className="bg-brand-soft text-[10px] text-brand-text">
                  {pendingOrders.length}
                </Badge>
              </div>

              {pendingOrders.length === 0 ? (
                <div className="py-6 text-center">
                  <Truck className="mx-auto h-6 w-6 text-line-ctl" />
                  <p className="mt-1.5 text-xs text-text-3">
                    No pending deliveries
                  </p>
                  <p className="mt-0.5 text-[10px] text-line-ctl">
                    POs sent by procurement will appear here
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {pendingOrders.map((po) => (
                    <Card
                      key={po.id}
                      className="cursor-pointer transition-colors hover:bg-sunken/60 active:bg-sunken"
                      onClick={() => openPO(po)}
                    >
                      <div className="flex items-center justify-between px-3 py-3">
                        <div>
                          <p className="text-sm font-medium text-text">
                            {po.supplier}
                          </p>
                          <p className="text-xs text-text-3">
                            {po.orderNumber} &middot; {po.items.length}{" "}
                            {po.items.length === 1 ? "item" : "items"}{" "}
                            &middot; RM {po.totalAmount.toFixed(2)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {STATUS_PILL[po.status] && po.status !== "AWAITING_DELIVERY" && (
                            <span className={`rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${STATUS_PILL[po.status].cls}`}>
                              {STATUS_PILL[po.status].label}
                            </span>
                          )}
                          <Badge variant="outline" className="text-[10px]">
                            {po.deliveryDate
                              ? formatRelativeDate(po.deliveryDate)
                              : "Pending"}
                          </Badge>
                          <Package className="h-4 w-4 text-text-3" />
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {/* Removed the "Quick Invoice Capture (no PO)" card: it opened the
                camera and stored the photo in state that only the PO-detail
                view ever submits, so in list view the photo was silently
                discarded and reset on the next PO open. There is no PO-less
                upload endpoint to wire it to — a misleading dead end is worse
                than its absence. Capture stays available inside a PO. */}

            {/* Recent */}
            <div>
              <h2 className="mb-2 text-sm font-semibold text-text">
                Recently received
              </h2>
              {recentReceivings.length === 0 ? (
                <div className="py-6 text-center">
                  <Package className="mx-auto h-6 w-6 text-line-ctl" />
                  <p className="mt-1.5 text-xs text-text-3">
                    No recent receivings
                  </p>
                  <p className="mt-0.5 text-[10px] text-line-ctl">
                    Tap a pending delivery above to start receiving
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {recentReceivings.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2.5"
                    >
                      <div>
                        <p className="text-sm text-text">{r.supplier}</p>
                        <p className="text-xs text-text-3">
                          {r.orderNumber} &middot;{" "}
                          {formatRelativeDate(r.receivedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-text-3">
                          {r.items.length} {r.items.length === 1 ? "item" : "items"}
                        </span>
                        {r.status === "COMPLETE" ? (
                          <Check className="h-4 w-4 text-ok" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-warn" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Receiving detail view */
        <div className="px-4 py-3">
          <div className="mx-auto max-w-lg space-y-3">
            {/* PO header */}
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-text">
                  {selectedPO.supplier}
                </h2>
                <p className="text-xs text-text-3">
                  {selectedPO.orderNumber}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedPO(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* 1. The paper that came with it */}
            <div>
              <h3 className="text-sm font-medium text-text">1. Photo the paper</h3>
              <p className="mb-2 text-xs text-text-2">
                A delivery order is enough. The invoice can come later.
              </p>
              <div className="flex flex-wrap gap-2">
                {invoicePhotos.map((photo, i) => (
                  <div
                    key={i}
                    className="relative h-20 w-20 overflow-hidden rounded-lg border"
                  >
                    <img
                      src={photo}
                      alt={`Paper ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      onClick={() => removePhoto(i)}
                      className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {compressing ? (
                  <div className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-brand/30 text-brand-text">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span className="text-[10px]">Compressing</span>
                  </div>
                ) : (
                  <button
                    onClick={() => setCameraOpen(true)}
                    className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line-2 text-text-3 hover:border-ink hover:text-brand-text"
                  >
                    <Camera className="h-5 w-5" />
                    <span className="text-[10px]">Add photo</span>
                  </button>
                )}
              </div>
              <p className="mb-1.5 mt-3 text-xs font-medium text-text-2">What is it?</p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="What paper came with the delivery">
                {PAPERS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={paper === p.value}
                    onClick={() => setPaper(p.value)}
                    className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-medium ${
                      paper === p.value ? "border-ink bg-ink text-on-ink" : "border-line bg-surface text-text"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium text-text">2. Count what arrived</h3>
              <p className="text-xs text-text-2">Type 0 if an item didn&apos;t come. The office checks any difference.</p>
            </div>

            {/* Items to receive */}
            <div className="space-y-2">
              {selectedPO.items.map((item) => {
                const counted = (receivedQtys[item.id] ?? "") !== "";

                return (
                  <Card key={item.id} className={`overflow-hidden ${counted ? "border-ok/30" : ""}`}>
                    <div className="px-3 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-text">{item.product}</p>
                          <p className="text-xs text-text-3">{item.sku}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            aria-label={`Count of ${item.product}`}
                            value={receivedQtys[item.id] ?? ""}
                            onChange={(e) => updateReceivedQty(item.id, e.target.value)}
                            className="h-10 w-20 text-center"
                          />
                          <span className="max-w-24 text-xs text-text-2">{item.uom}</span>
                        </div>
                      </div>

                      {/* Expiry date for perishables */}
                      {isPerishable(item.product) && (
                        <div className="mt-2 flex items-center gap-2">
                          <label className="text-xs text-text-3">
                            Expiry:
                          </label>
                          <Input
                            type="date"
                            value={expiryDates[item.id] ?? ""}
                            onChange={(e) =>
                              setExpiryDates((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="h-8 w-40 text-xs"
                          />
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* Submit */}
            <div className="pb-16">
              {submitError && (
                <div className="mb-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text">
                  {submitError}
                </div>
              )}
              <Button
                className="w-full bg-ink hover:bg-ink-hover"
                disabled={!!missingStep || submitting}
                onClick={submitReceiving}
              >
                {submitting ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="mr-1.5 h-4 w-4" />
                )}
                {submitting ? "Saving..." : (missingStep ?? "Save count")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen camera modal — getUserMedia-based, 100% camera-
          only with no gallery option. Replaces the legacy <input
          type="file" capture> path which Android browsers handled
          inconsistently. */}
      <CameraCaptureModal
        open={cameraOpen}
        facingMode="environment"
        title="Photo the delivery paper"
        onCapture={handleCameraCapture}
        onClose={() => setCameraOpen(false)}
      />
    </>
  );
}
