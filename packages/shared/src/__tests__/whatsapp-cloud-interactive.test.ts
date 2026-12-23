import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildWhatsAppCloudCtaUrlPayload,
  buildWhatsAppCloudFlowPayload,
  buildWhatsAppCloudImagePayload,
  buildWhatsAppCloudLocationRequestPayload,
  buildWhatsAppCloudReplyButtonsPayload,
  sendWhatsAppCloudCtaUrl,
  sendWhatsAppCloudFlow,
  sendWhatsAppCloudImage,
  sendWhatsAppCloudLocationRequest,
  sendWhatsAppCloudReplyButtons,
} from "../whatsapp-cloud";

describe("WhatsApp interactive Flow and location request payloads", () => {
  it("builds a published navigate Flow message with a zero-emoji CTA", () => {
    const payload = buildWhatsAppCloudFlowPayload({
      to: "+60 12-345 6789",
      flowId: "1234567890",
      body: "Tap Get quotation to pick the date.",
      cta: "Get quotation",
      screen: "BOOKING",
      flowToken: "cart-token",
    });
    expect(payload).toMatchObject({
      messaging_product: "whatsapp",
      type: "interactive",
      to: "60123456789",
      interactive: {
        type: "flow",
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_id: "1234567890",
            flow_cta: "Get quotation",
            flow_action: "navigate",
            mode: "published",
            flow_action_payload: { screen: "BOOKING" },
          },
        },
      },
    });
  });

  it("builds a WhatsApp image message for the events hero photo", () => {
    const payload = buildWhatsAppCloudImagePayload({
      to: "60123456789",
      link: "https://celsiuscoffee.com/img/events-hero.jpg",
      caption: "Celsius mobile espresso bar",
    });
    expect(payload).toMatchObject({
      type: "image",
      image: {
        link: "https://celsiuscoffee.com/img/events-hero.jpg",
        caption: "Celsius mobile espresso bar",
      },
    });
  });

  it("passes prefill data on the Flow navigate payload", () => {
    const payload = buildWhatsAppCloudFlowPayload({
      to: "60123456789",
      flowId: "1234567890",
      body: "Tap Get quotation to update any detail.",
      cta: "Get quotation",
      screen: "DETAILS",
      data: {
        customer_name: "Aina Rahman",
        event_date: "2026-12-27",
        start_time: "14:00",
        event_types: "wedding",
        cup_size: "7oz",
        estimated_cups: "200",
      },
    });
    expect(payload).toMatchObject({
      interactive: {
        action: {
          parameters: {
            flow_action_payload: {
              screen: "DETAILS",
              data: {
                customer_name: "Aina Rahman",
                estimated_cups: "200",
              },
            },
          },
        },
      },
    });
  });

  it("builds a Proceed Booking cta_url button that opens Stripe Checkout", () => {
    const payload = buildWhatsAppCloudCtaUrlPayload({
      to: "60123456789",
      body: "Quotation\n\nTap Proceed Booking to pay and lock the date.",
      displayText: "Proceed Booking",
      url: "https://checkout.stripe.com/c/pay/cs_test_123",
    });
    expect(payload).toMatchObject({
      type: "interactive",
      interactive: {
        type: "cta_url",
        action: {
          name: "cta_url",
          parameters: {
            display_text: "Proceed Booking",
            url: "https://checkout.stripe.com/c/pay/cs_test_123",
          },
        },
      },
    });
    expect(String((payload.interactive as { action: { parameters: { display_text: string } } }).action.parameters.display_text).length).toBeLessThanOrEqual(20);
  });

  it("builds Adjust and Proceed reply buttons with an optional PDF header", () => {
    const payload = buildWhatsAppCloudReplyButtonsPayload({
      to: "60123456789",
      body: "Please review the quotation.",
      buttons: [
        { id: "cart_adjust", title: "Adjust" },
        { id: "cart_proceed", title: "Proceed" },
      ],
      headerDocument: { mediaId: "media-pdf", filename: "Quotation.pdf" },
    });
    expect(payload).toMatchObject({
      interactive: {
        type: "button",
        header: {
          type: "document",
          document: { id: "media-pdf", filename: "Quotation.pdf" },
        },
        action: {
          buttons: [
            { type: "reply", reply: { id: "cart_adjust", title: "Adjust" } },
            { type: "reply", reply: { id: "cart_proceed", title: "Proceed" } },
          ],
        },
      },
    });
  });

  it("builds Meta's native location_request_message with a Send location action", () => {
    const payload = buildWhatsAppCloudLocationRequestPayload({
      to: "60123456789",
      body: "Tap Send location to drop a pin, or type the full venue address here.",
    });
    expect(payload).toMatchObject({
      type: "interactive",
      interactive: {
        type: "location_request_message",
        action: { name: "send_location" },
      },
    });
  });
});

describe("WhatsApp interactive send helpers", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = "phone-id";
    process.env.WHATSAPP_ACCESS_TOKEN = "token";
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: "wamid.interactive" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("POSTs the Flow payload to the Cloud API", async () => {
    const result = await sendWhatsAppCloudFlow("60123456789", {
      flowId: "flow-1",
      body: "Book the cart",
      cta: "Get quotation",
    });
    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(init.body);
    expect(body.interactive.type).toBe("flow");
    expect(body.interactive.action.parameters.mode).toBe("published");
    expect(body.interactive.action.parameters.flow_action).toBe("navigate");
  });

  it("POSTs the events hero image payload to the Cloud API", async () => {
    const result = await sendWhatsAppCloudImage("60123456789", {
      link: "https://celsiuscoffee.com/img/events-hero.jpg",
      caption: "Celsius mobile espresso bar",
    });
    expect(result.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(init.body);
    expect(body.type).toBe("image");
    expect(body.image.link).toBe("https://celsiuscoffee.com/img/events-hero.jpg");
  });

  it("POSTs the location_request_message payload to the Cloud API", async () => {
    const result = await sendWhatsAppCloudLocationRequest(
      "60123456789",
      "Tap Send location to drop a pin, or type the address.",
    );
    expect(result.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(init.body);
    expect(body.interactive.type).toBe("location_request_message");
    expect(body.interactive.action.name).toBe("send_location");
  });

  it("POSTs the Proceed Booking cta_url payload to the Cloud API", async () => {
    const result = await sendWhatsAppCloudCtaUrl("60123456789", {
      body: "Quotation",
      displayText: "Proceed Booking",
      url: "https://checkout.stripe.com/test",
    });
    expect(result.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(init.body);
    expect(body.interactive.type).toBe("cta_url");
    expect(body.interactive.action.parameters.display_text).toBe("Proceed Booking");
    expect(body.interactive.action.parameters.url).toBe("https://checkout.stripe.com/test");
  });

  it("POSTs Adjust and Share Location reply buttons to the Cloud API", async () => {
    const result = await sendWhatsAppCloudReplyButtons("60123456789", {
      body: "Need to change anything?",
      buttons: [
        { id: "cart_adjust", title: "Adjust" },
        { id: "cart_share_location", title: "Share Location" },
      ],
    });
    expect(result.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(init.body);
    expect(body.interactive.type).toBe("button");
    expect(body.interactive.action.buttons).toHaveLength(2);
  });
});
