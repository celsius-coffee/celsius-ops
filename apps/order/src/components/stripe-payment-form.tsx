"use client";

import { useState, useCallback, useEffect } from "react";
import {
  Elements,
  ExpressCheckoutElement,
  PaymentElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { Loader2 } from "lucide-react";
import { isStripeWalletMethod } from "@/lib/payments/web-checkout";

// Cache one Stripe.js instance per connected account (or the platform).
const stripePromises = new Map<string, ReturnType<typeof loadStripe>>();
function getStripePromise(stripeAccountId?: string | null) {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!key) return null;
  const cacheKey = stripeAccountId?.trim() || "platform";
  const existing = stripePromises.get(cacheKey);
  if (existing) return existing;
  const promise = stripeAccountId
    ? loadStripe(key, { stripeAccount: stripeAccountId })
    : loadStripe(key);
  stripePromises.set(cacheKey, promise);
  return promise;
}

async function confirmStripePayment(opts: {
  stripe: NonNullable<ReturnType<typeof useStripe>>;
  elements: NonNullable<ReturnType<typeof useElements>>;
  orderId: string;
}): Promise<{ error?: { message?: string }; paymentIntentId?: string }> {
  const result = await opts.stripe.confirmPayment({
    elements: opts.elements,
    confirmParams: {
      return_url: `${window.location.origin}/order/${opts.orderId}?payment=done`,
    },
    // "if_required": wallets + cards complete inline (no redirect).
    // FPX always redirects to the bank regardless of this setting.
    redirect: "if_required",
  });

  // For inline payments (Apple Pay, Google Pay, card) confirmPayment resolves
  // here with a paymentIntent on success — no redirect, so redirect_status never
  // appears in the URL and the order-page fallback can't fire.
  // Confirm server-side immediately so the order advances to "preparing" before
  // the user navigates to the order page.
  if (!result.error && result.paymentIntent?.id) {
    try {
      await fetch(`/api/orders/${opts.orderId}/confirm-stripe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentIntentId: result.paymentIntent.id }),
      });
    } catch {
      /* non-fatal — webhook is the backstop */
    }
  }

  return {
    error: result.error ? { message: result.error.message } : undefined,
    paymentIntentId: result.paymentIntent?.id,
  };
}

// ─── Inner form (must be inside <Elements>) ──────────────────────────────────

interface InnerFormProps {
  paymentMethod: string;
  orderId: string;
  onConfirmReady: (confirmFn: () => Promise<{ error?: { message?: string } }>) => void;
  onElementReady: () => void;
  onWalletPaid?: () => void;
  onWalletUnavailable?: (message: string) => void;
}

function InnerForm({
  paymentMethod,
  orderId,
  onConfirmReady,
  onElementReady,
  onWalletPaid,
  onWalletUnavailable,
}: InnerFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const isWallet = isStripeWalletMethod(paymentMethod);

  useEffect(() => {
    if (!stripe || !elements) return;
    onConfirmReady(async () => {
      const result = await confirmStripePayment({ stripe, elements, orderId });
      return { error: result.error };
    });
  }, [stripe, elements, onConfirmReady, orderId, paymentMethod]);

  if (isWallet) {
    const walletLabel = paymentMethod === "google_pay" ? "Google Pay" : "Apple Pay";
    return (
      <ExpressCheckoutElement
        options={{
          paymentMethods: {
            applePay: paymentMethod === "apple_pay" ? "auto" : "never",
            googlePay: paymentMethod === "google_pay" ? "auto" : "never",
            link: "never",
            paypal: "never",
            amazonPay: "never",
            klarna: "never",
          },
          buttonType: {
            applePay: "check-out",
            googlePay: "checkout",
          },
        }}
        onReady={(event) => {
          onElementReady();
          const available = event.availablePaymentMethods;
          const walletReady =
            paymentMethod === "apple_pay" ? !!available?.applePay : !!available?.googlePay;
          if (!walletReady) {
            onWalletUnavailable?.(
              `${walletLabel} isn't available on this device or browser. Choose another payment method.`,
            );
          }
        }}
        onConfirm={async (event) => {
          if (!stripe || !elements) {
            event.paymentFailed({ reason: "fail", message: "Payment is not ready yet." });
            return;
          }
          const result = await confirmStripePayment({ stripe, elements, orderId });
          if (result.error) {
            event.paymentFailed({
              reason: "fail",
              message: result.error.message ?? `${walletLabel} payment failed.`,
            });
            return;
          }
          onWalletPaid?.();
        }}
      />
    );
  }

  // card / fpx / grabpay when those methods are Stripe-routed.
  return (
    <PaymentElement
      options={{
        layout: "tabs",
        defaultValues: { billingDetails: { address: { country: "MY" } } },
        wallets: { applePay: "never", googlePay: "never" },
      }}
      onReady={onElementReady}
    />
  );
}

// ─── Public wrapper ───────────────────────────────────────────────────────────

interface StripePaymentFormProps {
  clientSecret: string;
  paymentMethod: string;
  orderId: string;
  stripeAccountId?: string | null;
  onReady: (confirmFn: () => Promise<{ error?: { message?: string } }>) => void;
  onWalletPaid?: () => void;
  onWalletUnavailable?: (message: string) => void;
}

export function StripePaymentForm({
  clientSecret,
  paymentMethod,
  orderId,
  stripeAccountId,
  onReady,
  onWalletPaid,
  onWalletUnavailable,
}: StripePaymentFormProps) {
  const stripe = getStripePromise(stripeAccountId);

  const [confirmFn, setConfirmFn] = useState<(() => Promise<{ error?: { message?: string } }>) | null>(null);
  const [elementReady, setElementReady] = useState(false);

  const handleConfirmReady = useCallback(
    (fn: () => Promise<{ error?: { message?: string } }>) => {
      setConfirmFn(() => fn);
    },
    [],
  );
  const handleElementReady = useCallback(() => {
    setElementReady(true);
  }, []);

  // Only propagate ready to the parent once both stripe instance + element are ready
  useEffect(() => {
    if (confirmFn && elementReady) onReady(confirmFn);
  }, [confirmFn, elementReady, onReady]);

  if (!stripe) {
    return (
      <p className="text-xs text-red-500 p-3">
        Stripe is not configured. Add NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY to your env.
      </p>
    );
  }

  return (
    <Elements
      key={`${clientSecret}:${paymentMethod}:${stripeAccountId ?? "platform"}`}
      stripe={stripe}
      options={{
        clientSecret,
        appearance: {
          theme: "flat",
          variables: {
            colorPrimary: "#160800",
            colorBackground: "#ffffff",
            colorText: "#160800",
            colorDanger: "#ef4444",
            fontFamily: "var(--font-space-grotesk), system-ui, sans-serif",
            borderRadius: "12px",
            fontSizeBase: "14px",
            spacingUnit: "4px",
          },
          rules: {
            ".Input": {
              border: "1.5px solid #e5e7eb",
              padding: "12px 14px",
              fontSize: "14px",
              boxShadow: "none",
            },
            ".Input:focus": {
              border: "1.5px solid #160800",
              boxShadow: "none",
              outline: "none",
            },
            ".Label": {
              fontSize: "11px",
              fontWeight: "600",
              color: "#6b7280",
              marginBottom: "6px",
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            },
            ".Tab": {
              border: "1.5px solid #e5e7eb",
              borderRadius: "12px",
              padding: "10px 16px",
              boxShadow: "none",
            },
            ".Tab--selected": {
              border: "1.5px solid #160800",
              backgroundColor: "#160800",
              color: "#ffffff",
              boxShadow: "none",
            },
            ".Tab:hover:not(.Tab--selected)": {
              border: "1.5px solid #160800",
              color: "#160800",
              boxShadow: "none",
            },
            ".TabIcon--selected": {
              fill: "#ffffff",
            },
            ".TabLabel--selected": {
              color: "#ffffff",
            },
            ".Block": {
              borderRadius: "12px",
              border: "1.5px solid #e5e7eb",
            },
          },
        },
      }}
    >
      <div className="pt-1 pb-2">
        {!elementReady && (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        <InnerForm
          paymentMethod={paymentMethod}
          orderId={orderId}
          onConfirmReady={handleConfirmReady}
          onElementReady={handleElementReady}
          onWalletPaid={onWalletPaid}
          onWalletUnavailable={onWalletUnavailable}
        />
      </div>
    </Elements>
  );
}
