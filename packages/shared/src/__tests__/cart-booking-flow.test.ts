import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CART_BOOKING_FLOW_CTA,
  CART_BOOKING_FLOW_JSON,
  CART_BOOKING_FLOW_MESSAGE_BODY,
  CART_BOOKING_FLOW_SCREEN,
  CART_LOCATION_REQUEST_BODY,
  CART_EVENT_DRINK_MENU,
  CART_VENUE_PENDING,
  buildCartFlowPrefillData,
  buildWhatsAppCloudFlowPayload,
  cartFlowNavigateData,
  cartVenueIsPending,
  validateCartFlowCloudPayload,
  containsCartEmoji,
  formatCartVenueLocation,
  cartFlowSummary,
  parseCartBookingFlowResponse,
  parseCartFlowCups,
  parseCartQuoteEdit,
  planCartPayment,
} from "../index";

const NOW = new Date("2026-12-20T02:00:00.000Z");

describe("cart booking WhatsApp Flow JSON", () => {
  it("matches the publishable docs JSON and uses native tap-to-pick inputs", () => {
    const docsPath = path.resolve(__dirname, "../../../../docs/whatsapp-flows/cart-booking-flow.json");
    const docsJson = JSON.parse(readFileSync(docsPath, "utf8"));
    expect(docsJson).toEqual(CART_BOOKING_FLOW_JSON);
    expect(docsJson.version).toBe("7.3");

    const details = docsJson.screens.find((s: { id: string }) => s.id === "DETAILS");
    const cupsScreen = docsJson.screens.find((s: { id: string }) => s.id === "CUPS");
    expect(docsJson.screens.map((s: { id: string }) => s.id)).toEqual(["DETAILS", "CUPS", "MENU"]);
    expect(docsJson.routing_model).toEqual({ DETAILS: ["CUPS"], CUPS: ["MENU"], MENU: [] });
    const menuScreen = docsJson.screens[2];
    expect(details.layout.children.map((c: { name?: string }) => c.name).filter(Boolean)).toEqual([
      "customer_name",
      "event_date",
      "start_time",
      "venue_address",
    ]);
    expect(details.layout.children.map((c: { type: string }) => c.type)).toEqual(
      expect.arrayContaining(["TextInput", "DatePicker", "Dropdown"]),
    );
    expect(details.layout.children.find((c: { name?: string }) => c.name === "customer_name")["init-value"]).toBe(
      "${data.customer_name}",
    );
    expect(details.layout.children.find((c: { name?: string }) => c.name === "event_date")).not.toHaveProperty("init-value");
    expect(details.layout.children.find((c: { name?: string }) => c.name === "start_time")).not.toHaveProperty("init-value");
    // Every declared key must be sent, and a date or dropdown cannot be sent blank.
    expect(Object.keys(details.data)).toEqual(["customer_name", "venue_address"]);
    // WhatsApp Manager rejects helper-text on a Dropdown.
    for (const screen of docsJson.screens) {
      for (const c of screen.layout.children) {
        if (c.type === "Dropdown") expect(c).not.toHaveProperty("helper-text");
      }
    }
    expect(details.data.customer_name.__example__).toBe("");
    expect(details.data.venue_address.__example__).toBe("");
    expect(details.layout.children.find((c: { name?: string }) => c.name === "venue_address")).toMatchObject({
      type: "TextInput",
      required: true,
      "init-value": "${data.venue_address}",
    });
    expect(menuScreen.layout.children.find((c: { type: string }) => c.type === "Footer")["on-click-action"].payload).toEqual({
      customer_name: "${screen.DETAILS.form.customer_name}",
      event_date: "${screen.DETAILS.form.event_date}",
      start_time: "${screen.DETAILS.form.start_time}",
      venue_address: "${screen.DETAILS.form.venue_address}",
      event_types: "${screen.CUPS.form.event_types}",
      cup_size: "${screen.CUPS.form.cup_size}",
      estimated_cups: "${screen.CUPS.form.estimated_cups}",
      drinks: "${form.drinks}",
      oat_milk_cups: "${form.oat_milk_cups}",
    });
    const drinks = menuScreen.layout.children.find((c: { name?: string }) => c.name === "drinks");
    expect(drinks).toMatchObject({ type: "CheckboxGroup", required: false });
    expect(drinks["data-source"].map((o: { title: string }) => o.title)).toEqual([...CART_EVENT_DRINK_MENU]);
    expect(menuScreen.layout.children.find((c: { name?: string }) => c.name === "oat_milk_cups").required).toBe(false);
    expect(JSON.stringify(docsJson)).not.toMatch(/RM \d/);
    expect(details.layout.children.find((c: { name?: string }) => c.name === "start_time")).not.toHaveProperty("init-value");
    expect(details.layout.children.find((c: { type: string }) => c.type === "Footer")["on-click-action"].payload).toEqual({});
    expect(JSON.stringify(docsJson)).not.toMatch(/open_url|EmbeddedLink|data_channel_uri|data_api_version/);
    const cupsFields = cupsScreen.layout.children.map((c: { name?: string }) => c.name).filter(Boolean);
    expect(cupsFields).toEqual(["event_types", "cup_size", "estimated_cups"]);
    expect(cupsScreen.layout.children.find((c: { name?: string }) => c.name === "cup_size").type).toBe(
      "RadioButtonsGroup",
    );
    expect(cupsScreen.layout.children.find((c: { name?: string }) => c.name === "estimated_cups").type).toBe(
      "Dropdown",
    );
    expect(cupsScreen.terminal).toBeUndefined();
    expect(menuScreen.terminal).toBe(true);
    expect(JSON.stringify(docsJson)).not.toMatch(/Vanilla/i);
    expect(JSON.stringify(docsJson)).not.toMatch(/BOOKING|VENUE/);

    const startTime = details.layout.children.find((c: { name?: string }) => c.name === "start_time");
    expect(startTime["data-source"].map((o: { id: string }) => o.id)).toContain("08:30");
    const eventTypes = cupsScreen.layout.children.find((c: { name?: string }) => c.name === "event_types");
    expect(eventTypes["data-source"].map((o: { id: string }) => o.id)).toEqual([
      "corporate",
      "wedding",
      "nikah",
      "private_party",
      "product_launch",
      "other",
    ]);
  });

  it("keeps customer-facing Flow copy emoji-free and without em-dashes", () => {
    const blob = JSON.stringify(CART_BOOKING_FLOW_JSON);
    expect(containsCartEmoji(blob)).toBe(false);
    expect(blob).not.toContain("—");
    expect(containsCartEmoji(CART_BOOKING_FLOW_CTA)).toBe(false);
    expect(CART_BOOKING_FLOW_CTA).toBe("Get quotation");
    expect(containsCartEmoji(CART_BOOKING_FLOW_MESSAGE_BODY)).toBe(false);
    expect(CART_BOOKING_FLOW_MESSAGE_BODY).toBe("Hi! Thank you for your interest in Celsius Coffee Cart.");
    expect(CART_BOOKING_FLOW_JSON.screens[0].id).toBe("DETAILS");
    expect(CART_BOOKING_FLOW_JSON.screens[0].layout.children[1]).toMatchObject({
      type: "TextBody",
      text: "Name, event date, start time, and venue.",
    });
    expect(containsCartEmoji(CART_LOCATION_REQUEST_BODY)).toBe(false);
    expect(CART_LOCATION_REQUEST_BODY).not.toContain("—");
  });
});

describe("nfm_reply parsing and server-side pricing", () => {
  it("parses Flow fields and recalculates the RM 100 deposit for events 7+ days away", () => {
    const parsed = parseCartBookingFlowResponse(
      JSON.stringify({
        customer_name: "Aina Rahman",
        event_date: "2026-12-27",
        start_time: "14:00",
        estimated_cups: "180",
        cup_size: "7oz",
        event_types: "wedding",
        drinks: ["black", "latte", "caramel_latte"],
        oat_milk_cups: "50",
        branding: true,
        notes: "Need extra oat milk",
        totalRm: 1,
        amountDueNowRm: 1,
        paymentMode: "full_payment",
      }),
      NOW,
    );

    expect(parsed.details.customerName).toBe("Aina Rahman");
    expect(parsed.details.eventDate).toBe("2026-12-27");
    expect(parsed.details.eventTime).toBe("2:00 PM, 3 hours");
    expect(parsed.details.cupSize).toBe("7oz");
    expect(parsed.details.cups).toBe(180);
    expect(parsed.details.requestedCups).toBe(180);
    expect(parsed.details.packageNotes).toContain("Event: Wedding");
    expect(parsed.details.packageNotes).toContain("Drinks: Black, Latte, Caramel Latte. Oat milk: 50 cups.");
    expect(parsed.venueKnown).toBe(false);
    expect(parsed.ignoredClientTotals.totalRm).toBe(1);
    expect(parsed.plan?.mode).toBe("deposit");
    expect(parsed.plan?.amountDueNowRm).toBe(100);
    expect(parsed.details.branding).toBe(true);
    expect(parsed.details.packageNotes).toContain("Custom cart and cup branding");
    expect(parsed.plan?.quote.perCupRm).toBe(7.9);
    expect(parsed.plan?.totalRm).toBe(planCartPayment("7oz", 180, "2026-12-27", NOW, 0, true, 50).totalRm);
    expect(parsed.plan?.totalRm).toBe(2072);
    expect(parsed.startTime).toBe("14:00");
    expect(parsed.eventTypeId).toBe("wedding");
  });

  it("parses array event types from an older published Flow payload", () => {
    const parsed = parseCartBookingFlowResponse(
      {
        customer_name: "Ammar",
        event_date: "2027-01-13",
        start_time: "13:00",
        cup_size: "7oz",
        estimated_cups: "300",
        event_types: ["private_party"],
        venue_address: "Setia Eco Glades",
      },
      NOW,
    );
    expect(parsed.details.packageNotes).toContain("Event: Private party");
    expect(parsed.eventTypeId).toBe("private_party");
    expect(parsed.venueKnown).toBe(true);
    expect(parsed.plan?.amountDueNowRm).toBe(100);
  });

  it("requires full payment when the Flow date is within 7 days, ignoring client totals", () => {
    const parsed = parseCartBookingFlowResponse(
      {
        customer_name: "Aina Rahman",
        event_date: "2026-12-22",
        start_time: "10:00",
        duration: "2 hours",
        cup_size: "13 oz",
        cups: "100 cups",
        notes: "",
        total: 50,
      },
      NOW,
    );
    expect(parsed.venueKnown).toBe(false);
    expect(parsed.details.packageNotes).toBe("none");
    expect(parsed.plan?.mode).toBe("full_payment");
    expect(parsed.plan?.quote.perCupRm).toBe(10.9);
    expect(parsed.plan?.amountDueNowRm).toBe(1390);
    expect(parsed.ignoredClientTotals.total).toBe(50);
  });

  it("prices 400 and 500 cups exactly and raises smaller counts to the 100-cup minimum", () => {
    expect(parseCartFlowCups("400")).toBe(400);
    expect(parseCartFlowCups("500 cups")).toBe(500);
    expect(parseCartFlowCups("150")).toBe(150);
    expect(parseCartFlowCups("250")).toBe(250);
    expect(parseCartFlowCups("50")).toBe(100);
    expect(parseCartFlowCups("80")).toBe(100);

    const four = parseCartBookingFlowResponse(
      {
        customer_name: "Aina",
        event_date: "2026-12-27",
        start_time: "10:00",
        cup_size: "7oz",
        estimated_cups: "400",
      },
      NOW,
    );
    expect(four.details.cups).toBe(400);
    expect(four.plan?.quote.perCupRm).toBe(5.9);
    expect(four.plan?.totalRm).toBe(2660);
    expect(cartFlowSummary(four.details, four.plan)).toContain("400 cups");
    expect(cartFlowSummary(four.details, four.plan)).not.toContain("300 cups");

    const five = parseCartBookingFlowResponse(
      {
        customer_name: "Aina",
        event_date: "2026-12-27",
        start_time: "10:00",
        cup_size: "7oz",
        estimated_cups: "500",
      },
      NOW,
    );
    expect(five.details.cups).toBe(500);
    expect(five.plan?.totalRm).toBe(3250);

    const small = parseCartBookingFlowResponse(
      {
        customer_name: "Aina",
        event_date: "2026-12-27",
        start_time: "10:00",
        cup_size: "7oz",
        estimated_cups: "50",
      },
      NOW,
    );
    expect(small.details.requestedCups).toBe(50);
    expect(small.details.cups).toBe(100);
    expect(small.plan?.totalRm).toBe(1090);
    expect(cartFlowSummary(small.details, small.plan)).toContain("Minimum package is 100 cups.");

    const mid = parseCartBookingFlowResponse(
      {
        customer_name: "Aina",
        event_date: "2026-12-27",
        start_time: "10:00",
        cup_size: "7oz",
        estimated_cups: "150",
      },
      NOW,
    );
    expect(mid.details.cups).toBe(150);
    expect(mid.plan?.quote.perCupRm).toBe(7.9);
    expect(cartFlowSummary(mid.details, mid.plan)).not.toContain("Minimum package is 100 cups.");
    expect(cartFlowSummary({ ...mid.details, eventTypeId: "wedding" }, mid.plan)).toContain("Wedding");
    expect(
      cartFlowSummary(
        { ...mid.details, location: "Shah Alam Convention Centre\nSeksyen 14, Shah Alam" },
        mid.plan,
      ),
    ).toContain("Shah Alam Convention Centre");
    expect(cartFlowSummary({ ...mid.details, location: "Venue to be confirmed" }, mid.plan)).not.toContain(
      "Venue to be confirmed",
    );
  });
});

describe("optional drinks menu", () => {
  const form = {
    customer_name: "Aina",
    event_date: "2026-12-27",
    start_time: "10:00",
    cup_size: "7oz",
    estimated_cups: "100",
    event_types: "nikah",
  };

  it("quotes a booking that will choose drinks later", () => {
    const parsed = parseCartBookingFlowResponse({ ...form, drinks: [] }, NOW);
    expect(parsed.details.packageNotes).toBe("Event: Nikah. Drinks: to be confirmed.");
    expect(parsed.drinks).toEqual([]);
    expect(parsed.oatMilkCups).toBeNull();
    expect(parsed.plan?.totalRm).toBe(1090);
  });

  it("does not mention the menu for a form that never asked", () => {
    expect(parseCartBookingFlowResponse(form, NOW).details.packageNotes).toBe("Event: Nikah.");
  });

  it("charges every cup for All cups, and never more oat milk cups than cups", () => {
    expect(parseCartBookingFlowResponse({ ...form, oat_milk_cups: "all" }, NOW).plan?.totalRm).toBe(1190);
    expect(parseCartBookingFlowResponse({ ...form, oat_milk_cups: "200" }, NOW).plan?.totalRm).toBe(1190);
    expect(parseCartBookingFlowResponse({ ...form, oat_milk_cups: "0" }, NOW).plan?.totalRm).toBe(1090);
  });
});

describe("venue pin formatting", () => {
  it("builds a Google Maps link and readable address from a WhatsApp location pin", () => {
    const formatted = formatCartVenueLocation({
      latitude: 3.0738,
      longitude: 101.5183,
      name: "Shah Alam Convention Centre",
      address: "Seksyen 14, Shah Alam",
    });
    expect(formatted?.mapsUrl).toBe("https://maps.google.com/?q=3.0738,101.5183");
    expect(formatted?.location).toContain("Shah Alam Convention Centre");
    expect(formatted?.location).toContain("Seksyen 14, Shah Alam");
    expect(formatted?.location).toContain("https://maps.google.com/?q=3.0738,101.5183");
    expect(formatted?.location.length).toBeGreaterThanOrEqual(8);
  });

  it("treats a missing venue as pending so checkout can still be created", () => {
    expect(cartVenueIsPending(null)).toBe(true);
    expect(cartVenueIsPending(CART_VENUE_PENDING)).toBe(true);
    expect(cartVenueIsPending("Setia Eco Glades")).toBe(false);
  });

  it("builds Flow prefill data from saved answers", () => {
    expect(
      buildCartFlowPrefillData({
        customerName: "Aina Rahman",
        eventDate: "2026-12-27",
        eventTime: "2:00 PM, 3 hours",
        location: "Setia Eco Glades, Cyberjaya",
        cupSize: "7oz",
        cups: 200,
        packageNotes: "Event: Wedding.",
      }),
    ).toEqual({
      intro: "Name, event date, start time, and venue.",
      customer_name: "Aina Rahman",
      event_date: "2026-12-27",
      start_time: "14:00",
      venue_address: "Setia Eco Glades, Cyberjaya",
      event_types: "wedding",
      cup_size: "7oz",
      estimated_cups: "200",
    });
  });

  it("builds a first-enquiry Flow payload Meta will accept", () => {
    const data = cartFlowNavigateData(
      buildCartFlowPrefillData({}),
      CART_BOOKING_FLOW_SCREEN,
    );
    const payload = buildWhatsAppCloudFlowPayload({
      to: "60176683816",
      flowId: "123456789012345",
      body: CART_BOOKING_FLOW_MESSAGE_BODY,
      cta: CART_BOOKING_FLOW_CTA,
      screen: CART_BOOKING_FLOW_SCREEN,
      flowToken: "cart-60176683816-1797858834587",
      data,
    });
    expect(validateCartFlowCloudPayload(payload)).toEqual([]);
    const parameters = (payload.interactive as { action: { parameters: Record<string, unknown> } }).action.parameters;
    expect(parameters.flow_message_version).toBe("3");
    expect(parameters.flow_action).toBe("navigate");
    expect(parameters.mode).toBe("published");
    expect(parameters.flow_cta).toBe("Get quotation");
    expect((parameters.flow_action_payload as { screen: string; data: Record<string, string> }).screen).toBe("DETAILS");
    expect((parameters.flow_action_payload as { data: Record<string, string> }).data).toEqual({
      customer_name: "",
      venue_address: "",
    });
    const invalid = buildWhatsAppCloudFlowPayload({
      to: "60176683816",
      flowId: "123456789012345",
      body: CART_BOOKING_FLOW_MESSAGE_BODY,
      cta: CART_BOOKING_FLOW_CTA,
      screen: "DETAILS",
      flowToken: "cart-token",
      data: { start_time: "", cup_size: "", estimated_cups: "" },
    });
    expect(validateCartFlowCloudPayload(invalid).join(" ")).toMatch(/not declared|not a valid option/);
  });

  it("parses a natural cup-count edit", () => {
    expect(parseCartQuoteEdit("change to 150 cups")).toEqual({ cups: 150, requestedCups: 150 });
    expect(parseCartQuoteEdit("change to 400 cups")).toEqual({ cups: 400, requestedCups: 400 });
    expect(parseCartQuoteEdit("change to 50 cups")).toEqual({ cups: 100, requestedCups: 50 });
    expect(parseCartQuoteEdit("make it 13 oz")).toEqual({ cupSize: "13oz" });
  });
});
