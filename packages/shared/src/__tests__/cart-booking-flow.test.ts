import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CART_BOOKING_FLOW_CTA,
  CART_BOOKING_FLOW_JSON,
  CART_BOOKING_FLOW_MESSAGE_BODY,
  CART_LOCATION_REQUEST_BODY,
  containsCartEmoji,
  formatCartVenueLocation,
  parseCartBookingFlowResponse,
  planCartPayment,
} from "../index";

const NOW = new Date("2026-12-20T02:00:00.000Z");

describe("cart booking WhatsApp Flow JSON", () => {
  it("matches the publishable docs JSON and uses native tap-to-pick inputs", () => {
    const docsPath = path.resolve(__dirname, "../../../../docs/whatsapp-flows/cart-booking-flow.json");
    const docsJson = JSON.parse(readFileSync(docsPath, "utf8"));
    expect(docsJson).toEqual(CART_BOOKING_FLOW_JSON);
    expect(docsJson.version).toBe("7.3");

    const booking = docsJson.screens.find((s: { id: string }) => s.id === "BOOKING");
    const venue = docsJson.screens.find((s: { id: string }) => s.id === "VENUE");
    const types = booking.layout.children.map((c: { type: string }) => c.type);
    expect(types).toContain("DatePicker");
    expect(types).toContain("RadioButtonsGroup");
    expect(types).toContain("Dropdown");
    expect(types).toContain("TextInput");
    expect(venue.layout.children.map((c: { type: string }) => c.type)).toEqual(
      expect.arrayContaining(["TextInput", "CheckboxGroup", "OptIn", "TextArea"]),
    );
    const drinks = venue.layout.children.find((c: { name?: string }) => c.name === "drinks");
    expect(drinks["data-source"].map((o: { title: string }) => o.title)).toEqual([
      "Black",
      "Latte",
      "Caramel Latte",
      "Hazelnut Latte",
      "Matcha",
      "Chocolate",
      "Oat Milk",
    ]);
    expect(JSON.stringify(docsJson)).not.toMatch(/Vanilla/i);

    const cupSize = booking.layout.children.find((c: { name?: string }) => c.name === "cup_size");
    expect(cupSize["data-source"].map((o: { title: string }) => o.title)).toEqual(["7 oz", "13 oz"]);
    const cups = booking.layout.children.find((c: { name?: string }) => c.name === "estimated_cups");
    expect(cups.type).toBe("TextInput");
    expect(cups.label).toBe("Cups or guests");
    expect(JSON.stringify(docsJson)).not.toMatch(/pick the event date, start time, cup size, and package/i);
  });

  it("keeps customer-facing Flow copy emoji-free and without em-dashes", () => {
    const blob = JSON.stringify(CART_BOOKING_FLOW_JSON);
    expect(containsCartEmoji(blob)).toBe(false);
    expect(blob).not.toContain("—");
    expect(containsCartEmoji(CART_BOOKING_FLOW_CTA)).toBe(false);
    expect(CART_BOOKING_FLOW_CTA).toBe("Book Coffee Cart");
    expect(containsCartEmoji(CART_BOOKING_FLOW_MESSAGE_BODY)).toBe(false);
    expect(CART_BOOKING_FLOW_MESSAGE_BODY).toBe("Tap Book Coffee Cart to share the date and cup count.");
    expect(CART_BOOKING_FLOW_JSON.screens[0].layout.children[1]).toMatchObject({
      type: "TextBody",
      text: "Pick the date, start time, cup size, and roughly how many cups or guests.",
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
        venue_address: "Dewan Serbaguna Shah Alam",
        drinks: ["black", "latte", "caramel_latte", "oat_milk"],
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
    expect(parsed.details.cups).toBe(200);
    expect(parsed.details.packageNotes).toContain("Drinks: Black, Latte, Caramel Latte, Oat Milk");
    expect(parsed.venueKnown).toBe(true);
    expect(parsed.ignoredClientTotals.totalRm).toBe(1);
    expect(parsed.plan?.mode).toBe("deposit");
    expect(parsed.plan?.amountDueNowRm).toBe(100);
    expect(parsed.details.branding).toBe(true);
    expect(parsed.details.packageNotes).toContain("Custom cart and cup branding");
    expect(parsed.plan?.totalRm).toBe(planCartPayment("7oz", 200, "2026-12-27", NOW, 0, true).totalRm);
    expect(parsed.plan?.totalRm).toBe(1980);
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
    expect(parsed.plan?.amountDueNowRm).toBe(1480);
    expect(parsed.ignoredClientTotals.total).toBe(50);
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
});
