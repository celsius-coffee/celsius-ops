# Celsius coffee cart WhatsApp Flow

Static Meta WhatsApp Flow (JSON v7.3). No encrypted data endpoint is required.
Customers tap native pickers for name, date, start time, event type, cup size,
and cup count. On submit, the server recalculates the quotation, creates the
Stripe Checkout Session immediately, and sends a WhatsApp `cta_url` button
labelled **Proceed Booking** that opens Checkout. WhatsApp Flows do not include
a map pin widget, so venue location is collected with **Share Location**, which
sends Meta's native `location_request_message`, or by typing the address. If
the customer pays before sharing a pin, payment confirmation sends the location
request automatically.

Publishable file: [`cart-booking-flow.json`](./cart-booking-flow.json)

The same JSON is exported from `@celsius/shared` as `CART_BOOKING_FLOW_JSON`.
The first Flow screen ID is `DETAILS`. The Cloud API send uses that screen ID
and can pass `flow_action_payload.data` so Adjust reopens the form pre-filled.

This Flow is static JSON. It does **not** use a data-exchange endpoint.
Meta `open_url` / `EmbeddedLink` can only carry a static URL, or a dynamic URL
returned by a Flow endpoint. A per-customer Stripe Checkout URL cannot be
embedded in this static Flow without adding an endpoint. The tappable Stripe
link is the WhatsApp `cta_url` **Proceed Booking** button sent with the
quotation. The live booking page `https://celsiuscoffee.com/events` is a
tappable URL in the first WhatsApp reply.

## What the Flow collects

Screen 1 (`DETAILS`):

| Field | Component | Required |
| --- | --- | --- |
| Customer name | `TextInput` | Yes |
| Event date | `DatePicker` | Yes |
| Start time | `Dropdown` (30-minute slots) | Yes |

Screen 2 (`CUPS`):

| Field | Component | Required |
| --- | --- | --- |
| Event type | `Dropdown` | Yes |
| Cup size (`7 oz` / `13 oz`) | `RadioButtonsGroup` | Yes |
| How many cups | `Dropdown` | Yes |

Native Back works between `CUPS` and `DETAILS`. Venue is collected after the
quotation. No database migration.

The server ignores any client-submitted totals. Pricing is recalculated from
the locked table plus the RM 300 event charge. Event date 7 or more days away
in Malaysia time charges the RM 100 deposit. Events fewer than 7 days away
require full payment upfront.

## Publish in Meta WhatsApp Manager

1. Open [Meta WhatsApp Manager](https://business.facebook.com/wa/manage/flows/).
2. Select the Celsius Coffee WhatsApp Business Account that owns
   +60 11-5459 5369.
3. Open the existing coffee cart Flow, or click **Create flow**. Choose a
   custom / without endpoint Flow. Do **not** attach a data-exchange endpoint.
4. Open the Flow JSON editor. Delete the sample JSON. Paste the full contents
   of `docs/whatsapp-flows/cart-booking-flow.json`.
5. Save. Use **Preview** and complete both screens. Confirm name, DatePicker,
   30-minute start times, event type, cup size, cup count, and native Back.
6. Click **Publish**. Copy the Flow ID Meta shows after publish.
7. In Vercel, project **celsius-backoffice** (production and preview):
   - Set `WHATSAPP_CART_BOOKING_FLOW_ID` to that Flow ID.
   - Redeploy backoffice so the webhook and closing agent pick up the env var
     and the new `DETAILS` screen ID.
8. Keep existing WhatsApp Cloud credentials:
   `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`,
   `WHATSAPP_VERIFY_TOKEN`.
9. From an OWNER/ADMIN phone, send `/test` to +60 11-5459 5369, then send a
   short greeting such as `Hi`. The first reply is the hero photo, the welcome,
   the events page link, then the **Book Coffee Cart** button. Submit the Flow
   and confirm the quotation arrives with **Proceed Booking**, **Adjust**, and
   **Share Location**.

If `WHATSAPP_CART_BOOKING_FLOW_ID` is unset, the closing agent stays on the
existing consultative chat. The native **Send location** button is still used
when asking for the venue.

## Env var

```
WHATSAPP_CART_BOOKING_FLOW_ID=""   # Meta Flow ID after publish. Empty = conversational fallback.
```

Set this on **celsius-backoffice**, not the order app. The order app still
creates Stripe Checkout sessions and PDF invoices. Backoffice calls
`POST /api/bookings/checkout` with `CRON_SECRET`. Both projects must share the
same secret.
