# Stripe Connect — per-outlet Direct Charges

Celsius Coffee operates three Malaysian Sdn. Bhd. entities. Shah Alam is the
Stripe **platform** account. Tamarind and Conezion onboard as **connected
accounts** so pickup / QR Stripe payments settle to each company's Maybank
operating account.

| Outlet | Store id | Legal entity | Maybank |
| --- | --- | --- | --- |
| Shah Alam (HQ) | `shah-alam` | CELSIUS COFFEE SDN. BHD. | 5622 6357 4384 |
| Tamarind | `tamarind` | CELSIUS COFFEE TAMARIND SDN. BHD. | 5622 6365 9345 |
| Conezion / Putrajaya | `conezion` | CELSIUS COFFEE CONEZION SDN. BHD. | 5622 6366 2644 |

Schema already lives on `"Outlet"."stripeAccountId"` / `"stripeOnboarded"` and is
exposed through the `outlet_settings` view as `stripe_account_id` /
`stripe_onboarded`. No new migration is required.

## Charge pattern and fees

- Direct Charges on the connected account (`Stripe-Account` / `{ stripeAccount }`).
- Connected accounts use the full Stripe Dashboard.
- Stripe bills each connected account directly (`fees_collector=stripe` /
  `controller.fees.payer=account`). The platform does **not** take an
  `application_fee_amount`.
- Shah Alam, or any outlet with `stripe_onboarded=false` or a null
  `stripe_account_id`, continues to charge the platform account.

## Backoffice onboarding

OWNER / ADMIN: **Settings → Integrations → Stripe Connect**.

1. **Connect Stripe Account** creates a Malaysia company connected account if
   needed, stores `stripeAccountId`, and opens Stripe-hosted onboarding.
2. Return / refresh URLs re-check `charges_enabled && payouts_enabled` and
   update `stripeOnboarded`.
3. **Refresh Status** repeats that check. **Resume onboarding** issues a new
   Account Link when KYC is incomplete.

During KYC, link the entity Maybank account (`9345` for Tamarind, `2644` for
Conezion).

## Order routing

These routes look up the order outlet and, when onboarded, create the
PaymentIntent on the connected account and return `stripeAccountId` to the
client:

- `POST /api/checkout/initiate`
- `POST /api/payments/stripe/create-intent`
- `POST /api/checkout/create-payment-intent`

All three write `storeId` into PaymentIntent metadata. Web Stripe.js and native
PaymentSheet / Apple Pay initialise with `{ stripeAccount }` when that id is
present.

`POST /api/orders/[orderId]/confirm-stripe` and the reconcile crons retrieve or
search PaymentIntents on the same connected account.

Cart-booking Checkout stays on the platform account.

## Stripe Dashboard setup (required before going live)

1. Enable **Connect** on the Celsius Coffee platform Stripe account.
2. Enable **Accounts v2** if the Dashboard prompts for it (account creation uses
   `/v2/core/accounts`).
3. Keep the existing platform webhook:
   `https://order.celsiuscoffee.com/api/payments/stripe/webhook`
   with `STRIPE_WEBHOOK_SECRET`.
4. Add a **Connect** webhook to the same URL, events from **Connected accounts**:
   - `account.updated`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `payment_intent.canceled`
   - `checkout.session.completed`
5. Optional Accounts v2 destination (Your account scope):
   - `v2.core.account[configuration.merchant].capability_status_updated`
   - `v2.core.account[requirements].updated`
6. Set env vars:
   - Order (Vercel `celsius-pickup-app`): `STRIPE_CONNECT_WEBHOOK_SECRET`
     (falls back to `STRIPE_WEBHOOK_SECRET` if unset)
   - Backoffice: `STRIPE_SECRET_KEY` (same platform secret key the order app
     already uses)
7. After Tamarind / Conezion complete KYC, confirm Integrations shows
   **Connected & Payouts Enabled**, then place a small live Stripe order at
   that outlet and confirm the PaymentIntent exists on the connected account.

Until those Dashboard steps are done, live orders keep using the platform
account.
