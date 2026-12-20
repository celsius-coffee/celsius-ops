/**
 * Static WhatsApp Flow helpers for coffee-cart bookings.
 * The publishable JSON lives in docs/whatsapp-flows/cart-booking-flow.json.
 * Pricing is never taken from the Flow payload.
 */
import { stripCartWhatsAppCopy } from "./cart-booking-copy";
import {
  cartPackageDuration,
  parseCartBrandingFlag,
  parseCartEventDate,
  planCartPayment,
  recommendCartPackageCups,
  withCartBrandingNotes,
  type CartBookingDetails,
  type CartCupSize,
  type CartPaymentPlan,
} from "./cart-booking-pricing";

export const CART_BOOKING_FLOW_CTA = "Book Coffee Cart";
export const CART_BOOKING_FLOW_SCREEN = "BOOKING";
export const CART_BOOKING_FLOW_VERSION = "7.3";
export const CART_FLOW_CUP_QUANTITIES = [100, 200, 300] as const;

export const CART_BOOKING_FLOW_MESSAGE_BODY =
  "Tap Book Coffee Cart to share the date and roughly how many cups or guests you expect. After you submit, you can drop a venue pin or type the address.";

export const CART_LOCATION_REQUEST_BODY =
  "Please share the event venue. Tap Send location to drop a pin, or type the full venue address here.";

export const CART_BOOKING_FLOW_JSON = {
  version: "7.3",
  routing_model: {
    BOOKING: ["VENUE"],
    VENUE: [],
  },
  screens: [
    {
      id: "BOOKING",
      title: "Coffee cart booking",
      data: {},
      layout: {
        type: "SingleColumnLayout",
        children: [
          { type: "TextHeading", text: "Book a Celsius coffee cart" },
          {
            type: "TextBody",
            text: "Share the event date and roughly how many cups or guests you expect. We will match the cart setup. The RM 300 event charge is added on the invoice.",
          },
          {
            type: "DatePicker",
            name: "event_date",
            label: "Event date",
            required: true,
            "helper-text": "Malaysia date of the event",
          },
          {
            type: "Dropdown",
            name: "start_time",
            label: "Start time",
            required: true,
            "data-source": [
              { id: "08:00", title: "8:00 AM" },
              { id: "09:00", title: "9:00 AM" },
              { id: "10:00", title: "10:00 AM" },
              { id: "11:00", title: "11:00 AM" },
              { id: "12:00", title: "12:00 PM" },
              { id: "13:00", title: "1:00 PM" },
              { id: "14:00", title: "2:00 PM" },
              { id: "15:00", title: "3:00 PM" },
              { id: "16:00", title: "4:00 PM" },
              { id: "17:00", title: "5:00 PM" },
              { id: "18:00", title: "6:00 PM" },
              { id: "19:00", title: "7:00 PM" },
              { id: "20:00", title: "8:00 PM" },
            ],
          },
          {
            type: "TextInput",
            name: "estimated_cups",
            label: "Cups or guests",
            required: true,
            "input-type": "number",
            "helper-text": "Rough count is fine",
          },
          {
            type: "RadioButtonsGroup",
            name: "cup_size",
            label: "Cup size",
            required: true,
            "data-source": [
              { id: "7oz", title: "7 oz", description: "RM 7.90 / 6.90 / 5.90 per cup" },
              { id: "13oz", title: "13 oz", description: "RM 11.80 per cup" },
            ],
          },
          {
            type: "TextInput",
            name: "customer_name",
            label: "Full name",
            required: true,
            "input-type": "text",
          },
          {
            type: "Footer",
            label: "Continue",
            "on-click-action": {
              name: "navigate",
              next: { type: "screen", name: "VENUE" },
              payload: {},
            },
          },
        ],
      },
    },
    {
      id: "VENUE",
      title: "Venue and notes",
      terminal: true,
      success: true,
      data: {},
      layout: {
        type: "SingleColumnLayout",
        children: [
          { type: "TextHeading", text: "Event venue" },
          {
            type: "TextBody",
            text: "WhatsApp Flows cannot drop a map pin. After you submit, Celsius will send a Send location button. You can also type the venue address here.",
          },
          {
            type: "TextInput",
            name: "venue_address",
            label: "Venue address",
            required: false,
            "input-type": "text",
            "helper-text": "Optional if you will share a pin",
          },
          {
            type: "CheckboxGroup",
            name: "drinks",
            label: "Event drinks",
            required: true,
            "min-selected-items": 1,
            "init-value": [
              "black",
              "latte",
              "caramel_latte",
              "hazelnut_latte",
              "matcha",
              "chocolate",
            ],
            "data-source": [
              { id: "black", title: "Black" },
              { id: "latte", title: "Latte" },
              { id: "caramel_latte", title: "Caramel Latte" },
              { id: "hazelnut_latte", title: "Hazelnut Latte" },
              { id: "matcha", title: "Matcha" },
              { id: "chocolate", title: "Chocolate" },
              { id: "oat_milk", title: "Oat Milk" },
            ],
          },
          {
            type: "OptIn",
            name: "branding",
            label: "Custom cart and cup branding, +RM 300",
            required: false,
            "init-value": false,
          },
          {
            type: "TextArea",
            name: "notes",
            label: "Notes",
            required: false,
            "helper-text": "Setup or access notes",
          },
          {
            type: "Footer",
            label: "Submit booking",
            "on-click-action": {
              name: "complete",
              payload: {
                customer_name: "${screen.BOOKING.form.customer_name}",
                event_date: "${screen.BOOKING.form.event_date}",
                start_time: "${screen.BOOKING.form.start_time}",
                estimated_cups: "${screen.BOOKING.form.estimated_cups}",
                cup_size: "${screen.BOOKING.form.cup_size}",
                drinks: "${form.drinks}",
                branding: "${form.branding}",
                venue_address: "${form.venue_address}",
                notes: "${form.notes}",
              },
            },
          },
        ],
      },
    },
  ],
} as const;

export function cartBookingFlowId(): string | null {
  const id = (process.env.WHATSAPP_CART_BOOKING_FLOW_ID ?? "").trim();
  return id || null;
}

export function isCartBookingFlowConfigured(): boolean {
  return !!cartBookingFlowId();
}

export interface CartVenuePin {
  latitude?: number | string | null;
  longitude?: number | string | null;
  name?: string | null;
  address?: string | null;
}

export interface FormattedCartVenue {
  location: string;
  mapsUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  name: string | null;
  address: string | null;
}

function asFiniteNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function formatCartVenueLocation(pin: CartVenuePin): FormattedCartVenue | null {
  const latitude = asFiniteNumber(pin.latitude);
  const longitude = asFiniteNumber(pin.longitude);
  if (latitude == null || longitude == null) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;

  const name = pin.name?.trim() || null;
  const address = pin.address?.trim() || null;
  const mapsUrl = `https://maps.google.com/?q=${latitude},${longitude}`;
  const lines = [
    name,
    address,
    `Pin: ${latitude}, ${longitude}`,
    mapsUrl,
  ].filter((line): line is string => !!line);

  return {
    location: stripCartWhatsAppCopy(lines.join("\n")),
    mapsUrl,
    latitude,
    longitude,
    name,
    address,
  };
}

export function formatCartVenueText(raw: string | null | undefined): string | null {
  const text = stripCartWhatsAppCopy(raw ?? "");
  if (text.length < 8) return null;
  return text;
}

function asTrimmedString(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return "";
  return value.trim();
}

export function parseCartCupSize(raw: unknown): CartCupSize | null {
  const text = asTrimmedString(raw).toLowerCase().replace(/\s+/g, "");
  if (text === "7oz" || text === "7") return "7oz";
  if (text === "13oz" || text === "13") return "13oz";
  return null;
}

export const CART_FLOW_DRINK_OPTIONS = [
  { id: "black", title: "Black" },
  { id: "latte", title: "Latte" },
  { id: "caramel_latte", title: "Caramel Latte" },
  { id: "hazelnut_latte", title: "Hazelnut Latte" },
  { id: "matcha", title: "Matcha" },
  { id: "chocolate", title: "Chocolate" },
  { id: "oat_milk", title: "Oat Milk" },
] as const;

const DRINK_TITLE_BY_ID = Object.fromEntries(CART_FLOW_DRINK_OPTIONS.map((d) => [d.id, d.title]));

export function parseCartFlowDrinks(raw: unknown): string[] {
  const values = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,|]/)
      : [];
  const titles: string[] = [];
  for (const value of values) {
    const key = asTrimmedString(value).toLowerCase().replace(/\s+/g, "_");
    const title =
      DRINK_TITLE_BY_ID[key] ||
      CART_FLOW_DRINK_OPTIONS.find((d) => d.title.toLowerCase() === asTrimmedString(value).toLowerCase())?.title;
    if (title && !titles.includes(title)) titles.push(title);
  }
  return titles;
}

export function formatCartDrinkNotes(drinks: string[], notes: string): string {
  const drinkLine = drinks.length ? `Drinks: ${drinks.join(", ")}` : "";
  const extra = notes.trim();
  if (drinkLine && extra && extra.toLowerCase() !== "none") return `${drinkLine}. ${extra}`;
  if (drinkLine) return drinkLine;
  return extra || "none";
}

export function parseCartFlowCups(raw: unknown): number | null {
  const text = asTrimmedString(raw).toLowerCase().replace(/cups?|guests?/g, "").trim();
  const n = Number(text);
  if (!Number.isFinite(n) || n < 1) return null;
  return recommendCartPackageCups(n);
}

function formatStartTimeLabel(raw: string): string {
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return raw;
  const hour = Number(match[1]);
  const minute = match[2];
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return raw;
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${minute} ${suffix}`;
}

export interface ParsedCartBookingFlow {
  details: CartBookingDetails;
  plan: CartPaymentPlan | null;
  venueKnown: boolean;
  ignoredClientTotals: Record<string, unknown>;
}

const CLIENT_TOTAL_KEYS = [
  "total",
  "totalRm",
  "total_rm",
  "amount",
  "amountDueNowRm",
  "deposit",
  "depositRm",
  "price",
  "unit_amount",
  "paymentMode",
];

export function parseCartBookingFlowResponse(
  responseJson: string | Record<string, unknown> | null | undefined,
  now: Date = new Date(),
): ParsedCartBookingFlow {
  let raw: Record<string, unknown> = {};
  if (typeof responseJson === "string") {
    const parsed = JSON.parse(responseJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Flow response_json must be a JSON object.");
    }
    raw = parsed as Record<string, unknown>;
  } else if (responseJson && typeof responseJson === "object" && !Array.isArray(responseJson)) {
    raw = responseJson;
  } else {
    throw new Error("Flow response_json is missing.");
  }

  const ignoredClientTotals: Record<string, unknown> = {};
  for (const key of CLIENT_TOTAL_KEYS) {
    if (key in raw) ignoredClientTotals[key] = raw[key];
  }

  const customerName = asTrimmedString(raw.customer_name ?? raw.customerName);
  const eventDate = parseCartEventDate(asTrimmedString(raw.event_date ?? raw.eventDate), now);
  const startTime = asTrimmedString(raw.start_time ?? raw.startTime ?? raw.event_time ?? raw.eventTime);
  const cupSize = parseCartCupSize(raw.cup_size ?? raw.cupSize);
  const cups = parseCartFlowCups(raw.estimated_cups ?? raw.estimatedCups ?? raw.cups ?? raw.cup_quantity ?? raw.quantity);
  const duration = asTrimmedString(raw.duration) || (cups ? cartPackageDuration(cups) : "");
  const eventTime = [formatStartTimeLabel(startTime), duration].filter(Boolean).join(", ");
  const venue = formatCartVenueText(asTrimmedString(raw.venue_address ?? raw.venueAddress ?? raw.location));
  const drinks = parseCartFlowDrinks(raw.drinks ?? raw.drink_choices ?? raw.menu);
  const notesRaw = asTrimmedString(raw.notes ?? raw.package_notes ?? raw.packageNotes);
  const branding = parseCartBrandingFlag(raw.branding ?? raw.custom_branding ?? raw.brandingAddon);
  const packageNotes = withCartBrandingNotes(formatCartDrinkNotes(drinks, notesRaw), branding);

  if (!customerName) throw new Error("Flow is missing the customer name.");
  if (!eventDate) throw new Error("Flow event date must be a real calendar date.");
  if (!eventTime) throw new Error("Flow is missing the start time.");
  if (!cupSize) throw new Error("Flow cup size must be 7 oz or 13 oz.");
  if (cups == null) throw new Error("Flow needs a rough cup or guest count.");

  const details: CartBookingDetails = {
    customerName,
    eventDate,
    eventTime,
    location: venue,
    cupSize,
    cups,
    packageNotes,
    branding,
  };

  let plan: CartPaymentPlan | null = null;
  try {
    plan = planCartPayment(cupSize, cups, eventDate, now, 0, branding);
  } catch {
    plan = null;
  }

  return {
    details,
    plan,
    venueKnown: !!venue,
    ignoredClientTotals,
  };
}

export function cartFlowSummary(details: CartBookingDetails, plan: CartPaymentPlan | null): string {
  const size = details.cupSize === "13oz" ? "13 oz" : "7 oz";
  const lines = [
    `Thanks ${details.customerName}. Booking details received.`,
    `${details.eventDate}, ${details.eventTime}. ${details.cups} cups (${size}).`,
  ];
  if (plan) {
    if (plan.mode === "deposit") {
      lines.push(
        `Total RM ${plan.totalRm.toFixed(2)} including the RM 300 event charge. RM 100 deposit locks the date today.`,
      );
    } else {
      lines.push(
        `Total RM ${plan.totalRm.toFixed(2)} including the RM 300 event charge. Full payment is required because the event is within 7 days.`,
      );
    }
  }
  return stripCartWhatsAppCopy(lines.join("\n"));
}
