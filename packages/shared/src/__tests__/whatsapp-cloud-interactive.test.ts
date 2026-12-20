import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildWhatsAppCloudFlowPayload,
  buildWhatsAppCloudImagePayload,
  buildWhatsAppCloudLocationRequestPayload,
  sendWhatsAppCloudFlow,
  sendWhatsAppCloudImage,
  sendWhatsAppCloudLocationRequest,
} from "../whatsapp-cloud";

describe("WhatsApp interactive Flow and location request payloads", () => {
  it("builds a published navigate Flow message with a zero-emoji CTA", () => {
    const payload = buildWhatsAppCloudFlowPayload({
      to: "+60 12-345 6789",
      flowId: "1234567890",
      body: "Tap Book Coffee Cart to pick the date.",
      cta: "Book Coffee Cart",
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
            flow_cta: "Book Coffee Cart",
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
      cta: "Book Coffee Cart",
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
});
