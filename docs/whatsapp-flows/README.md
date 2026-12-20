# Celsius coffee cart WhatsApp Flow

Static Meta WhatsApp Flow (JSON v7.3). No encrypted data endpoint is required.
Customers tap native pickers for date, cup size, quantity, and start time.
WhatsApp Flows do not include a map pin widget, so venue location is collected
after submit with Meta's native `location_request_message` ("Send location"),
or by typing the address.

Publishable file: [`cart-booking-flow.json`](./cart-booking-flow.json)

The same JSON is exported from `@celsius/shared` as `CART_BOOKING_FLOW_JSON`.

## What the Flow collects

| Field | Component | Required |
| --- | --- | --- |
| Event date | `DatePicker` | Yes |
| Start time | `Dropdown` | Yes |
| Cup size (`7 oz` / `13 oz`) | `RadioButtonsGroup` | Yes |
| Estimated cups or guests | `TextInput` | Yes |
| Customer name | `TextInput` | Yes |
| Event drinks | `CheckboxGroup` | Yes |
| Custom cart and cup branding (+RM 300) | `OptIn` | Optional |
| Venue address | `TextInput` | Optional |
| Notes | `TextArea` | Optional |

Drink choices are the event cart menu: Black, Latte, Caramel Latte,
Hazelnut Latte, Matcha, Chocolate, plus Oat Milk. Selected drinks are stored
in the booking notes. No database migration.

The server ignores any client-submitted totals. Pricing is recalculated from
the locked table plus the RM 300 event charge. Event date 7 or more days away
in Malaysia time charges the RM 100 deposit. Events fewer than 7 days away
require full payment upfront.

## Publish in Meta WhatsApp Manager

1. Open [Meta WhatsApp Manager](https://business.facebook.com/wa/manage/flows/).
2. Select the Celsius Coffee WhatsApp Business Account that owns
   +60 11-5459 5369.
3. Click **Create flow** (or **Flows** then **Create**).
4. Name it `Celsius coffee cart booking`. Choose a custom / without endpoint
   Flow. Do **not** attach a data-exchange endpoint.
5. Open the Flow JSON editor. Delete the sample JSON. Paste the full contents
   of `docs/whatsapp-flows/cart-booking-flow.json`.
6. Save. Use **Preview** and complete both screens. Confirm DatePicker, cup
   size radios, quantity dropdown, start time, name, drink checkboxes, optional
   venue, and notes.
7. Click **Publish**. Copy the Flow ID Meta shows after publish.
8. In Vercel, project **celsius-backoffice** (production and preview):
   - Set `WHATSAPP_CART_BOOKING_FLOW_ID` to that Flow ID.
   - Redeploy backoffice so the webhook and closing agent pick up the env var.
9. Keep existing WhatsApp Cloud credentials:
   `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`,
   `WHATSAPP_VERIFY_TOKEN`.
10. From an OWNER/ADMIN phone, send `/test` to +60 11-5459 5369, then send a
    short greeting such as `Hi`. The first reply is a short welcome plus the
    **Book Coffee Cart** button. Tap it, submit the Flow, then either tap
    **Send location** or type the venue address.

If `WHATSAPP_CART_BOOKING_FLOW_ID` is unset, the closing agent stays on the
existing consultative chat. The native **Send location** button is still used
when asking for the venue.

## Env var

```
WHATSAPP_CART_BOOKING_FLOW_ID=""   # Meta Flow ID after publish. Empty = conversational fallback.
```

Set this on **celsius-backoffice**, not the order app. The order app still
creates Stripe Checkout sessions and PDF invoices.
