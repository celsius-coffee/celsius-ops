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

    const details = docsJson.screens.find((s: { id: string }) => s.id === "DETAILS");
    const cupsScreen = docsJson.screens.find((s: { id: string }) => s.id === "CUPS");
    expect(docsJson.screens.map((s: { id: string }) => s.id)).toEqual(["DETAILS", "CUPS"]);
    expect(details.layout.children.map((c: { name?: string }) => c.name).filter(Boolean)).toEqual([
      "customer_name",
      "event_date",
      "start_time",
    ]);
    expect(details.layout.children.map((c: { type: string }) => c.type)).toEqual(
      expect.arrayContaining(["TextInput", "DatePicker", "Dropdown"]),
    );
    const cupsFields = cupsScreen.layout.children.map((c: { name?: string }) => c.name).filter(Boolean);
    expect(cupsFields).toEqual(["event_types", "cup_size", "estimated_cups"]);
    expect(cupsScreen.layout.children.find((c: { name?: string }) => c.name === "cup_size").type).toBe(
      "RadioButtonsGroup",
    );
    expect(cupsScreen.layout.children.find((c: { name?: string }) => c.name === "estimated_cups").type).toBe(
      "Dropdown",
    );
    expect(cupsScreen.terminal).toBe(true);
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
    expect(CART_BOOKING_FLOW_CTA).toBe("Book Coffee Cart");
    expect(containsCartEmoji(CART_BOOKING_FLOW_MESSAGE_BODY)).toBe(false);
    expect(CART_BOOKING_FLOW_MESSAGE_BODY).toBe("Tap Book Coffee Cart to share the date and cup count.");
    expect(CART_BOOKING_FLOW_JSON.screens[0].id).toBe("DETAILS");
    expect(CART_BOOKING_FLOW_JSON.screens[0].layout.children[1]).toMatchObject({
      type: "TextBody",
      text: "Name, event date, and start time.",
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
    expect(parsed.details.packageNotes).toContain("Event: Wedding");
    expect(parsed.details.packageNotes).toContain("Drinks: Black, Latte, Caramel Latte, Oat Milk");
    expect(parsed.venueKnown).toBe(false);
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
