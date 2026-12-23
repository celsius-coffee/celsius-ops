/**
 * Static WhatsApp Flow helpers for coffee-cart bookings.
 * The publishable JSON lives in docs/whatsapp-flows/cart-booking-flow.json.
 * Pricing is never taken from the Flow payload.
 */
import {
  CART_FLOW_ADJUST_INTRO,
  CART_FLOW_DETAILS_INTRO,
  stripCartWhatsAppCopy,
} from "./cart-booking-copy";
import {
  CART_MIN_PACKAGE_CUPS,
  CART_MIN_PACKAGE_NOTE,
  cartPackageDuration,
  parseCartBrandingFlag,
  parseCartEventDate,
  planCartPayment,
  resolveCartQuoteCups,
  withCartBrandingNotes,
  withCartMenuNotes,
  cartOatMilkLine,
  type CartBookingDetails,
  type CartCupSize,
  type CartPaymentPlan,
} from "./cart-booking-pricing";

export const CART_BOOKING_FLOW_CTA = "Get quotation";
export const CART_BOOKING_FLOW_SCREEN = "DETAILS";
export const CART_BOOKING_FLOW_VERSION = "7.3";
export const CART_FLOW_CUP_QUANTITIES = [50, 80, 100, 150, 200, 250, 300, 400, 500] as const;

export const CART_BOOKING_FLOW_MESSAGE_BODY = "Hi! Thank you for your interest in Celsius Coffee Cart.";

export const CART_LOCATION_REQUEST_BODY =
  "Please share the event venue. Tap Send location to drop a pin, or type the full venue address here.";

export const CART_VENUE_PENDING = "Venue to be confirmed";

export function cartVenueIsPending(location: string | null | undefined): boolean {
  const text = (location ?? "").trim();
  return !text || text.toLowerCase() === CART_VENUE_PENDING.toLowerCase();
}

export function cartVenueForCheckout(location: string | null | undefined): string {
  return cartVenueIsPending(location) ? CART_VENUE_PENDING : String(location).trim();
}

export interface CartFlowPrefillData {
  intro: string;
  customer_name: string;
  event_date: string;
  start_time: string;
  venue_address: string;
  event_types: string;
  cup_size: string;
  estimated_cups: string;
}

export const CART_BOOKING_FLOW_JSON = {
  version: "7.3",
  routing_model: {
    DETAILS: [
      "CUPS"
    ],
    CUPS: [
      "MENU"
    ],
    MENU: []
  },
  screens: [
    {
      id: "DETAILS",
      title: "Basic details",
      data: {
        intro: {
          type: "string",
          __example__: "Name, event date, start time, and venue."
        },
        customer_name: {
          type: "string",
          __example__: ""
        },
        event_date: {
          type: "string",
          __example__: "2027-01-16"
        },
        start_time: {
          type: "string",
          __example__: "10:00"
        },
        venue_address: {
          type: "string",
          __example__: ""
        }
      },
      layout: {
        type: "SingleColumnLayout",
        children: [
          {
            type: "TextHeading",
            text: "Your details"
          },
          {
            type: "TextBody",
            text: "${data.intro}"
          },
          {
            type: "TextInput",
            name: "customer_name",
            label: "Customer name",
            required: true,
            "input-type": "text",
            "init-value": "${data.customer_name}"
          },
          {
            type: "DatePicker",
            name: "event_date",
            label: "Event date",
            required: true,
            "helper-text": "Malaysia date of the event",
            "init-value": "${data.event_date}"
          },
          {
            type: "Dropdown",
            name: "start_time",
            label: "Start time",
            required: true,
            "init-value": "${data.start_time}",
            "data-source": [
              {
                id: "08:00",
                title: "8:00 AM"
              },
              {
                id: "08:30",
                title: "8:30 AM"
              },
              {
                id: "09:00",
                title: "9:00 AM"
              },
              {
                id: "09:30",
                title: "9:30 AM"
              },
              {
                id: "10:00",
                title: "10:00 AM"
              },
              {
                id: "10:30",
                title: "10:30 AM"
              },
              {
                id: "11:00",
                title: "11:00 AM"
              },
              {
                id: "11:30",
                title: "11:30 AM"
              },
              {
                id: "12:00",
                title: "12:00 PM"
              },
              {
                id: "12:30",
                title: "12:30 PM"
              },
              {
                id: "13:00",
                title: "1:00 PM"
              },
              {
                id: "13:30",
                title: "1:30 PM"
              },
              {
                id: "14:00",
                title: "2:00 PM"
              },
              {
                id: "14:30",
                title: "2:30 PM"
              },
              {
                id: "15:00",
                title: "3:00 PM"
              },
              {
                id: "15:30",
                title: "3:30 PM"
              },
              {
                id: "16:00",
                title: "4:00 PM"
              },
              {
                id: "16:30",
                title: "4:30 PM"
              },
              {
                id: "17:00",
                title: "5:00 PM"
              },
              {
                id: "17:30",
                title: "5:30 PM"
              },
              {
                id: "18:00",
                title: "6:00 PM"
              },
              {
                id: "18:30",
                title: "6:30 PM"
              },
              {
                id: "19:00",
                title: "7:00 PM"
              },
              {
                id: "19:30",
                title: "7:30 PM"
              },
              {
                id: "20:00",
                title: "8:00 PM"
              }
            ]
          },
          {
            type: "TextInput",
            name: "venue_address",
            label: "Venue",
            required: true,
            "input-type": "text",
            "helper-text": "Venue name and full address",
            "min-chars": 8,
            "max-chars": 80,
            "init-value": "${data.venue_address}"
          },
          {
            type: "Footer",
            label: "Continue",
            "on-click-action": {
              name: "navigate",
              next: {
                type: "screen",
                name: "CUPS"
              },
              payload: {}
            }
          }
        ]
      }
    },
    {
      id: "CUPS",
      title: "Cups and event",
      data: {},
      layout: {
        type: "SingleColumnLayout",
        children: [
          {
            type: "TextHeading",
            text: "Cups and event"
          },
          {
            type: "TextBody",
            text: "Pick the event type, cup size, then how many cups."
          },
          {
            type: "Dropdown",
            name: "event_types",
            label: "Event type",
            required: true,
            "data-source": [
              {
                id: "corporate",
                title: "Corporate"
              },
              {
                id: "wedding",
                title: "Wedding"
              },
              {
                id: "nikah",
                title: "Nikah"
              },
              {
                id: "private_party",
                title: "Private party"
              },
              {
                id: "product_launch",
                title: "Product launch"
              },
              {
                id: "other",
                title: "Other"
              }
            ]
          },
          {
            type: "RadioButtonsGroup",
            name: "cup_size",
            label: "Cup size",
            required: true,
            "data-source": [
              {
                id: "7oz",
                title: "7 oz"
              },
              {
                id: "13oz",
                title: "13 oz"
              }
            ]
          },
          {
            type: "Dropdown",
            name: "estimated_cups",
            label: "How many cups",
            required: true,
            "data-source": [
              {
                id: "50",
                title: "50 cups"
              },
              {
                id: "80",
                title: "80 cups"
              },
              {
                id: "100",
                title: "100 cups"
              },
              {
                id: "150",
                title: "150 cups"
              },
              {
                id: "200",
                title: "200 cups"
              },
              {
                id: "250",
                title: "250 cups"
              },
              {
                id: "300",
                title: "300 cups"
              },
              {
                id: "400",
                title: "400 cups"
              },
              {
                id: "500",
                title: "500 cups"
              }
            ]
          },
          {
            type: "Footer",
            label: "Continue",
            "on-click-action": {
              name: "navigate",
              next: {
                type: "screen",
                name: "MENU"
              },
              payload: {}
            }
          }
        ]
      }
    },
    {
      id: "MENU",
      title: "Drinks menu",
      terminal: true,
      success: true,
      data: {},
      layout: {
        type: "SingleColumnLayout",
        children: [
          {
            type: "TextHeading",
            text: "Drinks menu"
          },
          {
            type: "TextBody",
            text: "Pick your drinks now, or leave this blank and tell us later in the chat. We will send the quotation next."
          },
          {
            type: "CheckboxGroup",
            name: "drinks",
            label: "Drinks",
            required: false,
            "data-source": [
              {
                id: "black",
                title: "Black"
              },
              {
                id: "latte",
                title: "Latte"
              },
              {
                id: "caramel_latte",
                title: "Caramel Latte"
              },
              {
                id: "hazelnut_latte",
                title: "Hazelnut Latte"
              },
              {
                id: "matcha",
                title: "Matcha"
              },
              {
                id: "chocolate",
                title: "Chocolate"
              }
            ]
          },
          {
            type: "Dropdown",
            name: "oat_milk_cups",
            label: "Oat milk cups",
            required: false,
            "helper-text": "How many of your cups need oat milk",
            "data-source": [
              {
                id: "0",
                title: "No oat milk"
              },
              {
                id: "10",
                title: "10 cups"
              },
              {
                id: "20",
                title: "20 cups"
              },
              {
                id: "30",
                title: "30 cups"
              },
              {
                id: "50",
                title: "50 cups"
              },
              {
                id: "80",
                title: "80 cups"
              },
              {
                id: "100",
                title: "100 cups"
              },
              {
                id: "150",
                title: "150 cups"
              },
              {
                id: "200",
                title: "200 cups"
              },
              {
                id: "all",
                title: "All cups"
              }
            ]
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
                venue_address: "${screen.DETAILS.form.venue_address}",
                event_types: "${screen.CUPS.form.event_types}",
                cup_size: "${screen.CUPS.form.cup_size}",
                estimated_cups: "${screen.CUPS.form.estimated_cups}",
                drinks: "${form.drinks}",
                oat_milk_cups: "${form.oat_milk_cups}"
              }
            }
          }
        ]
      }
    }
  ]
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
  if (Array.isArray(raw)) return parseCartFlowEventType(raw[0]);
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

/** Oat milk cups from the form: a number, "all", or 0. Null when left blank or not asked. */
export function parseCartFlowOatMilkCups(raw: unknown, billedCups: number): number | null {
  const text = asTrimmedString(raw).toLowerCase();
  if (!text) return null;
  const n = text === "all" ? billedCups : Math.round(Number(text));
  return Number.isFinite(n) && n > 0 ? Math.min(n, billedCups) : 0;
}

export function parseRequestedCartCups(raw: unknown): number | null {
  const text = asTrimmedString(raw).toLowerCase().replace(/cups?|guests?/g, "").trim();
  const n = Number(text);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.max(1, Math.round(n));
}

/** Billed cup count from a Flow answer. Does not clamp 150, 250, 400, or 500. */
export function parseCartFlowCups(raw: unknown): number | null {
  const requested = parseRequestedCartCups(raw);
  if (requested == null) return null;
  return resolveCartQuoteCups(requested);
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

export function cartStartTimeIdFromEventTime(eventTime: string | null | undefined): string {
  const raw = (eventTime ?? "").trim();
  const twentyFour = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFour) {
    return `${twentyFour[1].padStart(2, "0")}:${twentyFour[2]}`;
  }
  const twelve = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!twelve) return "";
  let hour = Number(twelve[1]);
  const minute = twelve[2];
  const suffix = twelve[3].toUpperCase();
  if (suffix === "PM" && hour < 12) hour += 12;
  if (suffix === "AM" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

export function cartFlowEventTypeId(titleOrId: string | null | undefined): string {
  const parsed = parseCartFlowEventType(titleOrId);
  if (!parsed) return "";
  return CART_FLOW_EVENT_TYPES.find((item) => item.title === parsed)?.id ?? "";
}

export function cartFlowCupsId(cups: number | null | undefined): string {
  if (cups == null || !Number.isFinite(Number(cups))) return "";
  const qty = Math.round(Number(cups));
  if ((CART_FLOW_CUP_QUANTITIES as readonly number[]).includes(qty)) return String(qty);
  return "";
}

const FLOW_TOKEN_RE = /^[A-Za-z0-9._:-]{1,128}$/;

type FlowScreen = {
  id: string;
  data?: Record<string, { type?: string }>;
  layout?: { children?: Array<Record<string, unknown>> };
};

function flowScreens(): FlowScreen[] {
  return CART_BOOKING_FLOW_JSON.screens as unknown as FlowScreen[];
}

function screenById(screenId: string): FlowScreen | undefined {
  return flowScreens().find((screen) => screen.id === screenId);
}

function componentOptionIds(screen: FlowScreen, name: string): string[] | null {
  const component = screen.layout?.children?.find((child) => child.name === name);
  const source = component?.["data-source"];
  if (!Array.isArray(source)) return null;
  return source
    .map((item) => (item && typeof item === "object" ? String((item as { id?: string }).id ?? "") : ""))
    .filter(Boolean);
}

/**
 * Data object for flow_action_payload. Only TextInput may be empty.
 * Dropdown, radio, and date init-values reject "" and Meta returns
 * (#131009) Parameter value is not valid. Keys that are not declared on
 * the target screen are omitted for the same reason.
 */
export function cartFlowNavigateData(
  prefill: CartFlowPrefillData,
  screenId: string = CART_BOOKING_FLOW_SCREEN,
): Record<string, string> | undefined {
  const screen = screenById(screenId);
  const declared = new Set(Object.keys(screen?.data ?? {}));
  if (!screen || declared.size === 0) return undefined;
  const data: Record<string, string> = {};
  const candidates: Record<string, string> = { ...prefill };
  for (const key of declared) {
    const value = (candidates[key] ?? "").trim();
    const options = componentOptionIds(screen, key);
    if (options) {
      if (options.includes(value)) data[key] = value;
      continue;
    }
    if (key === "event_date") {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) data[key] = value;
      continue;
    }
    if (key === "intro") {
      data[key] = value || CART_FLOW_DETAILS_INTRO;
      continue;
    }
    data[key] = value;
  }
  return Object.keys(data).length ? data : undefined;
}

export function validateCartFlowCloudPayload(payload: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (payload.messaging_product !== "whatsapp") errors.push("messaging_product must be whatsapp");
  if (payload.type !== "interactive") errors.push("type must be interactive");
  const to = String(payload.to ?? "");
  if (!/^[1-9][0-9]{7,14}$/.test(to)) errors.push("to must be digits without a leading zero");
  const interactive = payload.interactive as Record<string, unknown> | undefined;
  if (!interactive || interactive.type !== "flow") errors.push("interactive.type must be flow");
  const body = (interactive?.body as { text?: string } | undefined)?.text ?? "";
  if (!body.trim() || body.length > 1024) errors.push("flow body must be 1-1024 characters");
  if (body.includes("\u2014") || body.includes("\u2013")) errors.push("flow body must not contain dashes");
  const action = interactive?.action as Record<string, unknown> | undefined;
  if (action?.name !== "flow") errors.push("action.name must be flow");
  const parameters = action?.parameters as Record<string, unknown> | undefined;
  if (!parameters) {
    errors.push("flow parameters are missing");
    return errors;
  }
  if (parameters.flow_message_version !== "3") errors.push("flow_message_version must be 3");
  if (parameters.flow_action !== "navigate") errors.push("flow_action must be navigate");
  if (parameters.mode !== "published") errors.push("mode must be published");
  const flowId = String(parameters.flow_id ?? "");
  if (!/^\d{5,}$/.test(flowId) && flowId !== "flow-123") {
    if (!flowId.trim()) errors.push("flow_id is required");
  }
  const cta = String(parameters.flow_cta ?? "");
  if (!cta.trim() || cta.length > 30 || /\p{Extended_Pictographic}/u.test(cta)) {
    errors.push("flow_cta must be 1-30 characters and emoji-free");
  }
  const token = String(parameters.flow_token ?? "");
  if (!FLOW_TOKEN_RE.test(token)) errors.push("flow_token must be 1-128 chars of letters, digits, . _ : -");
  const actionPayload = parameters.flow_action_payload as Record<string, unknown> | undefined;
  const screenId = String(actionPayload?.screen ?? "");
  const screen = screenById(screenId);
  if (!screen) errors.push(`flow_action_payload.screen ${screenId || "(missing)"} is not in the Flow JSON`);
  if (actionPayload && "data" in actionPayload) {
    const data = actionPayload.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      errors.push("flow_action_payload.data must be an object");
    } else {
      const declared = new Set(Object.keys(screen?.data ?? {}));
      for (const [key, raw] of Object.entries(data as Record<string, unknown>)) {
        if (!declared.has(key)) errors.push(`data.${key} is not declared on screen ${screenId}`);
        if (typeof raw !== "string") {
          errors.push(`data.${key} must be a string`);
          continue;
        }
        const options = screen ? componentOptionIds(screen, key) : null;
        if (options && !options.includes(raw)) {
          errors.push(`data.${key} is not a valid option id`);
        }
        if (key === "event_date" && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
          errors.push("data.event_date must be YYYY-MM-DD");
        }
      }
    }
  }
  return errors;
}

export function buildCartFlowPrefillData(collected: {
  customerName?: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  startTime?: string | null;
  location?: string | null;
  eventTypeId?: string | null;
  packageNotes?: string | null;
  cupSize?: string | null;
  cups?: number | null;
  intro?: string | null;
}): CartFlowPrefillData {
  const eventTypeFromNotes = collected.packageNotes?.match(/Event:\s*([^.]+)/i)?.[1] ?? "";
  const venueLine = cartVenueIsPending(collected.location)
    ? ""
    : String(collected.location ?? "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line && !/^Pin:/i.test(line) && !/^https?:\/\//i.test(line)) || "";
  return {
    intro: collected.intro?.trim() || CART_FLOW_DETAILS_INTRO,
    customer_name: collected.customerName?.trim() || "",
    event_date: collected.eventDate?.trim() || "",
    start_time: collected.startTime?.trim() || cartStartTimeIdFromEventTime(collected.eventTime),
    venue_address: venueLine.slice(0, 80),
    event_types: collected.eventTypeId?.trim() || cartFlowEventTypeId(eventTypeFromNotes),
    cup_size: collected.cupSize === "13oz" || collected.cupSize === "7oz" ? collected.cupSize : "",
    estimated_cups: cartFlowCupsId(collected.cups),
  };
}

export interface ParsedCartBookingFlow {
  details: CartBookingDetails;
  plan: CartPaymentPlan | null;
  venueKnown: boolean;
  startTime: string;
  eventTypeId: string;
  /** Empty when the customer will choose later, or an older form did not ask. */
  drinks: string[];
  /** Null when left blank. */
  oatMilkCups: number | null;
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
  const cupRaw = raw.estimated_cups ?? raw.estimatedCups ?? raw.cups ?? raw.cup_quantity ?? raw.quantity;
  const requestedCups = parseRequestedCartCups(cupRaw);
  const cups = requestedCups == null ? null : resolveCartQuoteCups(requestedCups);
  const duration = asTrimmedString(raw.duration) || (cups ? cartPackageDuration(cups) : "");
  const eventTime = [formatStartTimeLabel(startTime), duration].filter(Boolean).join(", ");
  const venue = formatCartVenueText(asTrimmedString(raw.venue_address ?? raw.venueAddress ?? raw.location));
  const drinks = parseCartFlowDrinks(raw.drinks ?? raw.drink_choices ?? raw.menu);
  const eventTypeRaw = raw.event_types ?? raw.event_type ?? raw.eventType;
  const eventType = parseCartFlowEventType(eventTypeRaw);
  const eventTypeId = cartFlowEventTypeId(
    Array.isArray(eventTypeRaw) ? String(eventTypeRaw[0] ?? "") : asTrimmedString(eventTypeRaw),
  );
  const notesRaw = asTrimmedString(raw.notes ?? raw.package_notes ?? raw.packageNotes);
  const branding = parseCartBrandingFlag(raw.branding ?? raw.custom_branding ?? raw.brandingAddon);
  const typedNotes = [eventType ? `Event: ${eventType}.` : "", notesRaw].filter(Boolean).join(" ");
  const oatMilkCups = cups == null ? null : parseCartFlowOatMilkCups(raw.oat_milk_cups, cups);
  const menuAsked = "drinks" in raw || "oat_milk_cups" in raw;
  const brandedNotes = withCartBrandingNotes(typedNotes, branding);
  const packageNotes = menuAsked
    ? withCartMenuNotes(brandedNotes, { drinks, oatMilkCups: oatMilkCups ?? 0 })
    : brandedNotes;

  if (!customerName) throw new Error("Flow is missing the customer name.");
  if (!eventDate) throw new Error("Flow event date must be a real calendar date.");
  if (!eventTime) throw new Error("Flow is missing the start time.");
  if (!cupSize) throw new Error("Flow cup size must be 7 oz or 13 oz.");
  if (requestedCups == null || cups == null) throw new Error("Flow needs a rough cup or guest count.");

  const details: CartBookingDetails = {
    customerName,
    eventDate,
    eventTime,
    location: venue,
    cupSize,
    cups,
    requestedCups,
    packageNotes,
    branding,
  };

  let plan: CartPaymentPlan | null = null;
  try {
    plan = planCartPayment(cupSize, requestedCups, eventDate, now, 0, branding, oatMilkCups ?? 0);
    details.cups = plan.quote.cups;
  } catch {
    plan = null;
  }

  return {
    details,
    plan,
    venueKnown: !!venue,
    startTime: /^\d{1,2}:\d{2}$/.test(startTime) ? startTime.padStart(5, "0") : cartStartTimeIdFromEventTime(startTime),
    eventTypeId,
    drinks,
    oatMilkCups,
    ignoredClientTotals,
  };
}

export interface CartQuoteEdit {
  cups?: number;
  requestedCups?: number;
  cupSize?: CartCupSize;
}

export function parseCartQuoteEdit(text: string): CartQuoteEdit | null {
  const body = text.trim().toLowerCase();
  if (!body) return null;
  const edit: CartQuoteEdit = {};
  const cupsMatch =
    body.match(/(?:change(?:\s+to)?|make it|jadi|tukar(?:\s+ke)?)\s*(\d{2,3})\s*(?:cups?|pax|guests?)/i) ||
    body.match(/(\d{2,3})\s*(?:cups?|pax|guests?)/i);
  if (cupsMatch) {
    const n = Number(cupsMatch[1]);
    if (Number.isFinite(n) && n >= 1) {
      edit.requestedCups = Math.max(1, Math.round(n));
      edit.cups = resolveCartQuoteCups(n);
    }
  }
  if (/\b13\s*oz\b/.test(body)) edit.cupSize = "13oz";
  if (/\b7\s*oz\b/.test(body)) edit.cupSize = "7oz";
  return edit.cups || edit.cupSize ? edit : null;
}

function cartQuotationEventType(details: CartBookingDetails & { eventTypeId?: string | null }): string | null {
  const fromId = details.eventTypeId ? parseCartFlowEventType(details.eventTypeId) : null;
  if (fromId) return fromId;
  const fromNotes = details.packageNotes?.match(/Event:\s*([^.]+)/i)?.[1]?.trim();
  return fromNotes || null;
}

function cartQuotationVenueLine(location: string | null | undefined): string | null {
  if (cartVenueIsPending(location)) return null;
  const lines = String(location)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^Pin:/i.test(line) && !/^https?:\/\//i.test(line));
  return lines[0] || null;
}

export function cartVenueConfirmationLabel(opts: {
  name?: string | null;
  address?: string | null;
  location?: string | null;
}): string {
  const name = opts.name?.trim() || "";
  const address = opts.address?.trim() || "";
  if (name && address && name !== address) return `${name}, ${address}`;
  if (name) return name;
  if (address) return address;
  return cartQuotationVenueLine(opts.location) || String(opts.location ?? "").trim();
}

export function cartFlowSummary(
  details: CartBookingDetails & { eventTypeId?: string | null },
  plan: CartPaymentPlan | null,
): string {
  const size = details.cupSize === "13oz" ? "13 oz" : "7 oz";
  const eventType = cartQuotationEventType(details);
  const venue = cartQuotationVenueLine(details.location);
  const detailBits = [`${details.cups} cups`, size, eventType].filter(Boolean);
  const lines = [
    details.customerName ? `Thanks ${details.customerName}.` : "Thanks.",
    `${details.eventDate}, ${details.eventTime}`,
    detailBits.join(", "),
  ];
  if (venue) lines.push(venue);
  const minimumApplied =
    plan?.quote.minimumPackageApplied === true ||
    (details.requestedCups != null &&
      Number(details.requestedCups) < CART_MIN_PACKAGE_CUPS &&
      Number(details.cups) >= CART_MIN_PACKAGE_CUPS);
  if (minimumApplied) lines.push(CART_MIN_PACKAGE_NOTE);
  if (plan) {
    lines.push(`RM ${plan.quote.perCupRm.toFixed(2)}/cup + RM ${plan.quote.eventChargeRm.toFixed(2)} setup`);
    if (plan.quote.brandingRm > 0) {
      lines.push(`Branding RM ${plan.quote.brandingRm.toFixed(2)}`);
    }
    if (plan.quote.oatMilkRm > 0) lines.push(cartOatMilkLine(plan.quote));
    lines.push(`Total RM ${plan.totalRm.toFixed(2)}`);
    if (plan.mode === "deposit") {
      lines.push("RM 100 deposit locks the date.");
    } else {
      lines.push("Full payment is due now.");
    }
  }
  return stripCartWhatsAppCopy(lines.join("\n"));
}
