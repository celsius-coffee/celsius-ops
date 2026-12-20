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
export const CART_BOOKING_FLOW_SCREEN = "DETAILS";
export const CART_BOOKING_FLOW_VERSION = "7.3";
export const CART_FLOW_CUP_QUANTITIES = [50, 80, 100, 150, 200, 250, 300, 400, 500] as const;

export const CART_BOOKING_FLOW_MESSAGE_BODY =
  "Tap Book Coffee Cart to share the date and cup count.";

export const CART_LOCATION_REQUEST_BODY =
  "Please share the event venue. Tap Send location to drop a pin, or type the full venue address here.";

export const CART_BOOKING_FLOW_JSON = {
  version: "7.3",
  routing_model: {
    DETAILS: [
      "CUPS",
    ],
    CUPS: [],
  },
  screens: [
    {
      id: "DETAILS",
      title: "Basic details",
      data: {},
      layout: {
        type: "SingleColumnLayout",
        children: [
          {
            type: "TextHeading",
            text: "Your details",
          },
          {
            type: "TextBody",
            text: "Name, event date, and start time.",
          },
          {
            type: "TextInput",
            name: "customer_name",
            label: "Customer name",
            required: true,
            "input-type": "text",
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
              {
                id: "08:00",
                title: "8:00 AM",
              },
              {
                id: "08:30",
                title: "8:30 AM",
              },
              {
                id: "09:00",
                title: "9:00 AM",
              },
              {
                id: "09:30",
                title: "9:30 AM",
              },
              {
                id: "10:00",
                title: "10:00 AM",
              },
              {
                id: "10:30",
                title: "10:30 AM",
              },
              {
                id: "11:00",
                title: "11:00 AM",
              },
              {
                id: "11:30",
                title: "11:30 AM",
              },
              {
                id: "12:00",
                title: "12:00 PM",
              },
              {
                id: "12:30",
                title: "12:30 PM",
              },
              {
                id: "13:00",
                title: "1:00 PM",
              },
              {
                id: "13:30",
                title: "1:30 PM",
              },
              {
                id: "14:00",
                title: "2:00 PM",
              },
              {
                id: "14:30",
                title: "2:30 PM",
              },
              {
                id: "15:00",
                title: "3:00 PM",
              },
              {
                id: "15:30",
                title: "3:30 PM",
              },
              {
                id: "16:00",
                title: "4:00 PM",
              },
              {
                id: "16:30",
                title: "4:30 PM",
              },
              {
                id: "17:00",
                title: "5:00 PM",
              },
              {
                id: "17:30",
                title: "5:30 PM",
              },
              {
                id: "18:00",
                title: "6:00 PM",
              },
              {
                id: "18:30",
                title: "6:30 PM",
              },
              {
                id: "19:00",
                title: "7:00 PM",
              },
              {
                id: "19:30",
                title: "7:30 PM",
              },
              {
                id: "20:00",
                title: "8:00 PM",
              },
            ],
          },
          {
            type: "Footer",
            label: "Continue",
            "on-click-action": {
              name: "navigate",
              next: {
                type: "screen",
                name: "CUPS",
              },
              payload: {},
            },
          },
        ],
      },
    },
    {
      id: "CUPS",
      title: "Cups and event",
      terminal: true,
      success: true,
      data: {},
      layout: {
        type: "SingleColumnLayout",
        children: [
          {
            type: "TextHeading",
            text: "Cups and event",
          },
          {
            type: "TextBody",
            text: "Pick the event type, cup size, then how many cups. We will send the quotation next.",
          },
          {
            type: "Dropdown",
            name: "event_types",
            label: "Event type",
            required: true,
            "data-source": [
              {
                id: "corporate",
                title: "Corporate",
              },
              {
                id: "wedding",
                title: "Wedding",
              },
              {
                id: "nikah",
                title: "Nikah",
              },
              {
                id: "private_party",
                title: "Private party",
              },
              {
                id: "product_launch",
                title: "Product launch",
              },
              {
                id: "other",
                title: "Other",
              },
            ],
          },
          {
            type: "RadioButtonsGroup",
            name: "cup_size",
            label: "Cup size",
            required: true,
            "data-source": [
              {
                id: "7oz",
                title: "7 oz",
                description: "RM 7.90 / 6.90 / 5.90 per cup",
              },
              {
                id: "13oz",
                title: "13 oz",
                description: "RM 11.80 per cup",
              },
            ],
          },
          {
            type: "Dropdown",
            name: "estimated_cups",
            label: "How many cups",
            required: true,
            "data-source": [
              {
                id: "50",
                title: "50 cups",
              },
              {
                id: "80",
                title: "80 cups",
              },
              {
                id: "100",
                title: "100 cups",
              },
              {
                id: "150",
                title: "150 cups",
              },
              {
                id: "200",
                title: "200 cups",
              },
              {
                id: "250",
                title: "250 cups",
              },
              {
                id: "300",
                title: "300 cups",
              },
              {
                id: "400",
                title: "400 cups",
              },
              {
                id: "500",
                title: "500 cups",
              },
            ],
          },
          {
            type: "Footer",
            label: "Get quotation",
            "on-click-action": {
              name: "complete",
              payload: {
                customer_name: "${screen.DETAILS.form.customer_name}",
                event_date: "${screen.DETAILS.form.event_date}",
                start_time: "${screen.DETAILS.form.start_time}",
                event_types: "${form.event_types}",
                cup_size: "${form.cup_size}",
                estimated_cups: "${form.estimated_cups}",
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

export const CART_FLOW_EVENT_TYPES = [
  { id: "corporate", title: "Corporate" },
  { id: "wedding", title: "Wedding" },
  { id: "nikah", title: "Nikah" },
  { id: "private_party", title: "Private party" },
  { id: "product_launch", title: "Product launch" },
  { id: "other", title: "Other" },
] as const;

export function parseCartFlowEventType(raw: unknown): string | null {
  const text = asTrimmedString(raw).toLowerCase().replace(/\s+/g, "_");
  if (!text) return null;
  const hit = CART_FLOW_EVENT_TYPES.find(
    (item) => item.id === text || item.title.toLowerCase().replace(/\s+/g, "_") === text,
  );
  return hit?.title ?? null;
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
  const eventType = parseCartFlowEventType(raw.event_types ?? raw.event_type ?? raw.eventType);
  const notesRaw = asTrimmedString(raw.notes ?? raw.package_notes ?? raw.packageNotes);
  const branding = parseCartBrandingFlag(raw.branding ?? raw.custom_branding ?? raw.brandingAddon);
  const drinkNotes = formatCartDrinkNotes(drinks, notesRaw);
  const typedNotes = eventType
    ? drinkNotes && drinkNotes.toLowerCase() !== "none"
      ? `Event: ${eventType}. ${drinkNotes}`
      : `Event: ${eventType}.`
    : drinkNotes;
  const packageNotes = withCartBrandingNotes(typedNotes, branding);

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
    details.customerName ? `Thanks ${details.customerName}.` : "Thanks.",
    "",
    "Quotation",
    "",
    `${details.eventDate}, ${details.eventTime}.`,
    `${details.cups} cups, ${size}.`,
  ];
  if (plan) {
    lines.push(
      "",
      `RM ${plan.quote.perCupRm.toFixed(2)} / cup`,
      `Drinks RM ${plan.quote.drinksRm.toFixed(2)}`,
      `Event setup RM ${plan.quote.eventChargeRm.toFixed(2)}`,
    );
    if (plan.quote.brandingRm > 0) {
      lines.push(`Custom branding RM ${plan.quote.brandingRm.toFixed(2)}`);
    }
    lines.push(`Total RM ${plan.totalRm.toFixed(2)}`);
    lines.push("");
    if (plan.mode === "deposit") {
      lines.push("RM 100 deposit locks the date today.");
    } else {
      lines.push("Full payment is required because the event is within 7 days.");
    }
  }
  return stripCartWhatsAppCopy(lines.join("\n"));
}
