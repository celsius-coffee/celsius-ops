"use client";

import { useState, useEffect, useCallback } from "react";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { CameraCaptureModal } from "@/components/camera-capture-modal";
import { compressImage } from "@/lib/compress-image";
import { DeliveryStatus } from "./_components/delivery-status";
import {
  Package,
  Camera,
  Check,
  AlertTriangle,
  Clock,
  FileText,
  X,
  Loader2,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface ReceivingRecord {
  id: string;
  orderNumber: string;
  supplier: string | null;
  /** reading = the photo is being read; unread = it couldn't be, so staff take it again or the Office does it. */
  paper: "reading" | "unread" | null;
  linesForOffice: number;
  /** The system found its order and nobody has counted it yet. */
  toCount: boolean;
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

interface UserSession {
  id: string;
  name: string;
  outletId: string;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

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
  const [recentReceivings, setRecentReceivings] = useState<ReceivingRecord[]>([]);
  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);

  /* Form state */
  const [invoicePhotos, setInvoicePhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // A saved delivery: its photo is being read, or it's waiting for a count.
  const [openId, setOpenId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The photo of this delivery couldn't be read, so the next one replaces it.
  const [retakeId, setRetakeId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  /* ---- Fetch data ------------------------------------------------ */

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [receivingsRes, userRes] = await Promise.all([
        fetch("/api/receivings?limit=10"),
        fetch("/api/auth/me"),
      ]);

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

  const startAgain = () => {
    setSubmitError(null);
    setInvoicePhotos([]);
    setRetakeId(null);
  };

  const retake = (id: string) => {
    setOpenId(null);
    setSubmitError(null);
    setInvoicePhotos([]);
    setRetakeId(id);
    setCameraOpen(true);
  };

  const closeDelivery = () => {
    setOpenId(null);
    fetchData();
  };

  const [compressing, setCompressing] = useState(false);

  // Compress + accumulate a freshly-captured photo blob from the camera modal
  const handleCameraCapture = async (blob: Blob) => {
    setCompressing(true);
    try {
      const file = new File([blob], `invoice-${Date.now()}.jpg`, { type: "image/jpeg" });
      const compressed = await compressImage(file, { maxWidth: 1800, maxHeight: 1800, quality: 0.75 });
      setInvoicePhotos((prev) => [...prev, compressed]);
    } catch (err) {
      console.error("Failed to compress image:", err);
      setSubmitError("That photo didn't save. Take it again.");
    } finally {
      setCompressing(false);
    }
  };

  const removePhoto = (index: number) => {
    setInvoicePhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const submitReceiving = async () => {
    if (!user) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch(retakeId ? `/api/receivings/${retakeId}` : "/api/receivings", {
        method: retakeId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outletId: user.outletId, invoicePhotos }),
      });

      if (res.ok) {
        setOpenId((await res.json()).id);
        startAgain();
      } else {
        // Say so: a silent failure leaves staff believing stock was recorded.
        const body = await res.json().catch(() => null);
        setSubmitError(
          body?.error ??
            (res.status === 413
              ? "The photos made this too large to upload. Remove a photo or two and try again."
              : `Couldn't record this delivery (${res.status}). Nothing was saved, try again.`),
        );
      }
    } catch {
      setSubmitError("No connection. The delivery isn't saved yet, try again.");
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

  if (openId) {
    return (
      <>
        <TopBar title="Receive a delivery" />
        <DeliveryStatus id={openId} onClose={closeDelivery} onRetake={() => retake(openId)} />
      </>
    );
  }

  return (
    <>
      <TopBar title="Receive a delivery" />

      {invoicePhotos.length === 0 && !compressing ? (
        <div className="px-4 py-3">
          <div className="mx-auto max-w-lg space-y-6">
            {/* The first step, every time: the paper that came with it */}
            <div>
              <button
                onClick={() => { startAgain(); setCameraOpen(true); }}
                className="flex w-full flex-col items-center gap-2 rounded-card bg-ink px-4 py-8 text-on-ink active:bg-ink-hover"
              >
                <Camera className="h-8 w-8" />
                <span className="text-lg font-semibold">Photo the DO or invoice</span>
              </button>
              <p className="mt-2 text-center text-sm text-text-2">
                The system reads it and finds the order.
              </p>
              {submitError && <p className="mt-2 text-center text-sm text-danger-text">{submitError}</p>}
            </div>

            {/* Recent */}
            <div>
              <h2 className="mb-2 text-sm font-semibold text-text">
                Recently received
              </h2>
              {recentReceivings.length === 0 ? (
                <div className="py-6 text-center">
                  <Package className="mx-auto h-6 w-6 text-line-ctl" />
                  <p className="mt-1.5 text-xs text-text-3">
                    Nothing received yet
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {recentReceivings.map((r) => (
                    <div
                      key={r.id}
                      className={`flex items-center justify-between gap-3 rounded-lg border bg-surface px-3 py-2.5 ${r.toCount ? "border-ink" : "border-line"}`}
                    >
                      <div>
                        <p className="text-sm text-text">{r.supplier ?? "Delivery photo"}</p>
                        <p className="text-xs text-text-3">
                          {r.orderNumber} &middot;{" "}
                          {formatRelativeDate(r.receivedAt)}
                        </p>
                      </div>
                      {r.paper === "unread" ? (
                        <Button size="sm" variant="outline" className="h-11 shrink-0 px-4" onClick={() => retake(r.id)}>Take it again</Button>
                      ) : r.toCount ? (
                        <Button size="sm" className="h-11 shrink-0 px-4" onClick={() => setOpenId(r.id)}>Count it</Button>
                      ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-right text-xs text-text-3">
                          {r.paper === "reading"
                            ? "Reading the photo"
                            : `${r.items.length} ${r.items.length === 1 ? "item" : "items"}`}
                          {r.linesForOffice > 0 && <span className="block">Office checks {r.linesForOffice} more</span>}
                        </span>
                        {r.paper ? (
                          <Clock className="h-4 w-4 text-text-3" />
                        ) : r.status === "COMPLETE" ? (
                          <Check className="h-4 w-4 text-ok" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-warn" />
                        )}
                      </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* The pages, then save */
        <div className="px-4 py-3">
          <div className="mx-auto max-w-lg space-y-3">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-medium text-text">The DO or invoice</h3>
                <button onClick={startAgain} className="-my-2 min-h-11 px-2 text-sm text-text-2">Cancel</button>
              </div>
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
                      aria-label={`Remove page ${i + 1}`}
                      className="absolute right-0 top-0 flex h-9 w-9 items-start justify-end p-1"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white"><X className="h-3.5 w-3.5" /></span>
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
                    <span className="text-xs">Add page</span>
                  </button>
                )}
              </div>
            </div>

            <p className="rounded-lg bg-sunken px-3 py-2.5 text-sm text-text-2">
              Make sure the whole page is clear to read, then save. If there is an order, you count the items next.
            </p>

            {/* Submit */}
            <div className="pb-16">
              {submitError && (
                <div className="mb-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text">
                  {submitError}
                </div>
              )}
              <Button
                className="h-12 w-full bg-ink text-base hover:bg-ink-hover"
                disabled={invoicePhotos.length === 0 || submitting || compressing}
                onClick={submitReceiving}
              >
                {submitting ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="mr-1.5 h-4 w-4" />
                )}
                {submitting ? "Saving..." : "Save delivery"}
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
