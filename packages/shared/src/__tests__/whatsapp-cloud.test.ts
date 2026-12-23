import { describe, expect, it } from "vitest";
import { describeWhatsAppSendError } from "../whatsapp-cloud";

describe("describeWhatsAppSendError", () => {
  it("explains a missing token or permission", () => {
    const msg = describeWhatsAppSendError({
      ok: false,
      status: 401,
      error: "Invalid OAuth access token",
    });
    expect(msg).toMatch(/token or permission missing/i);
  });

  it("explains the 24-hour window", () => {
    const msg = describeWhatsAppSendError({
      ok: false,
      status: 400,
      error: "Message failed to send because more than 24 hours have passed",
      errorCode: 131047,
    });
    expect(msg).toMatch(/24-hour WhatsApp reply window/);
  });
});
